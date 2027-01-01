/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import path from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { chromium } from 'playwright';

const extensionDir = fileURLToPath(new URL('..', import.meta.url));

async function bundle(entry: string): Promise<string> {
	const result = await esbuild.build({
		entryPoints: [path.join(extensionDir, 'preview-src', entry)],
		bundle: true,
		format: 'iife',
		write: false,
		logLevel: 'silent',
	});
	return result.outputFiles[0].text;
}

function escapeAttribute(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

function escapeScript(value: string): string {
	return value.replaceAll('</script', '<\\/script');
}

const nonce = 'a1b2c3d4-0000-4000-8000-000000000000';
const source = 'file:///workspace/README.md';

/** A preview page like the one `MdDocumentRenderer` renders, showing `initialContent`. */
async function previewHtml(initialContent: string): Promise<string> {
	const settings = { source, scrollEditorWithPreview: false, disableSecurityWarnings: true, runCodeBlockToken: 'token', doubleClickToSwitchToEditor: true, webviewResourceRoot: 'https://example.invalid/' };
	const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline';`;
	return `<!DOCTYPE html>
		<html>
		<head>
			<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">
			<meta id="vscode-markdown-preview-data"
				data-settings="${escapeAttribute(JSON.stringify(settings))}"
				data-strings="${escapeAttribute(JSON.stringify({ runCodeBlock: 'Run in Terminal' }))}"
				data-state="{}"
				data-initial-md-content="${escapeAttribute(initialContent)}">
			<script nonce="${nonce}">
				window.postedMessages = [];
				window.acquireVsCodeApi = () => ({ getState: () => undefined, setState: () => { }, postMessage: message => window.postedMessages.push(message) });
			</script>
			<script nonce="${nonce}">${escapeScript(await bundle('pre.ts'))}</script>
		</head>
		<body>
			<script async nonce="${nonce}">${escapeScript(await bundle('index.ts'))}</script>
		</body>
		</html>`;
}

it('does not run content scripts that carry the preview script nonce', async () => {
	const injected = (marker: string) => `<p>${marker}</p><script nonce="${nonce}">window.injected = (window.injected || []).concat(${JSON.stringify(marker)});</script>`;
	const html = await previewHtml(`<div class="markdown-body">${injected('initial')}</div>`);

	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(html);
		await page.waitForFunction(() => document.body.textContent?.includes('initial'));

		// Same document: content is reconciled into the existing page.
		await page.evaluate(([source, content]) => window.postMessage({ type: 'updateContent', source, content }, '*'), [source, `<div class="markdown-body">${injected('same document')}</div>`]);
		await page.waitForFunction(() => document.body.textContent?.includes('same document'));
		// Another document: the body is replaced.
		await page.evaluate(([content]) => window.postMessage({ type: 'updateContent', source: 'file:///workspace/other.md', content }, '*'), [`<div class="markdown-body">${injected('other document')}</div>`]);
		await page.waitForFunction(() => document.body.textContent?.includes('other document'));

		assert.deepStrictEqual(await page.evaluate(() => (window as unknown as { injected?: string[] }).injected ?? []), []);
	} finally {
		await browser.close();
	}
});

it('takes the direction of the preview root from its content', async () => {
	// allow-any-unicode-next-line
	const rightToLeft = (marker: string) => `<div class="markdown-body"><p>שלום ${marker}</p></div>`;

	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(await previewHtml(rightToLeft('initial')));
		await page.waitForFunction(() => document.body.textContent?.includes('initial'));
		const rootDirection = () => page.evaluate(() => document.querySelector('.markdown-body')!.matches(':dir(rtl)') ? 'rtl' : 'ltr');
		const directions = [await rootDirection()];

		// Same document: content is reconciled into the existing page.
		await page.evaluate(([source, content]) => window.postMessage({ type: 'updateContent', source, content }, '*'), [source, rightToLeft('same document')]);
		await page.waitForFunction(() => document.body.textContent?.includes('same document'));
		directions.push(await rootDirection());
		// Another document: the body is replaced.
		await page.evaluate(([content]) => window.postMessage({ type: 'updateContent', source: 'file:///workspace/other.md', content }, '*'), [rightToLeft('other document')]);
		await page.waitForFunction(() => document.body.textContent?.includes('other document'));
		directions.push(await rootDirection());

		assert.deepStrictEqual(directions, ['rtl', 'rtl', 'rtl']);
	} finally {
		await browser.close();
	}
});

it('does not switch to the editor when a button is double-clicked', async () => {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(await previewHtml('<div class="markdown-body"><p class="code-line">text</p><pre><code class="code-line">code</code></pre></div>'));
		await page.waitForSelector('.code-block-copy-button');

		/** Double-clicks an element and returns whether the preview asked to show the source. */
		const switchesToEditor = async (selector: string) => {
			await page.dblclick(selector, { force: true });
			return page.evaluate(() => (window as unknown as { postedMessages: { type: string }[] }).postedMessages.splice(0).some(message => message.type === 'didClick'));
		};
		assert.deepStrictEqual({
			button: await switchesToEditor('.code-block-copy-button'),
			text: await switchesToEditor('p'),
		}, { button: false, text: true });
	} finally {
		await browser.close();
	}
});

it('offers to run shell code blocks', async () => {
	const block = (language: string, code: string) => `<pre><code class="${language && `language-${language} `}code-line">${code}</code></pre>`;

	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(await previewHtml(`<div class="markdown-body">${block('sh', '<span>echo</span> 1\n')}${block('PowerShell', 'echo 2\n')}${block('js', 'echo(3)\n')}${block('', 'echo 4\n')}</div>`));
		await page.waitForSelector('.code-block-run-button');

		/** Clicks every run button and returns the code the preview asked to run. */
		const runAll = () => page.evaluate(() => {
			const { postedMessages } = window as unknown as { postedMessages: { type: string; code?: string }[] };
			postedMessages.length = 0;
			for (const button of document.querySelectorAll<HTMLElement>('.code-block-run-button')) {
				button.click();
			}
			return postedMessages.filter(message => message.type === 'runCodeBlock').map(message => message.code);
		});
		const initial = await runAll();
		const buttons = await page.$$eval('pre:first-of-type > button', elements => elements.map(element => element.className));

		// Same document: the first block is no longer a shell block and the third one has become one.
		await page.evaluate(([source, content]) => window.postMessage({ type: 'updateContent', source, content }, '*'), [source, `<div class="markdown-body">${block('js', 'echo(1)\n')}${block('PowerShell', 'echo 2\n')}${block('bash', 'echo 3\n')}${block('', 'echo 5\n')}</div>`]);
		await page.waitForFunction(() => document.body.textContent?.includes('echo 5'));

		assert.deepStrictEqual({ initial, buttons, updated: await runAll() }, {
			initial: ['echo 1\n', 'echo 2\n'],
			buttons: ['code-block-run-button', 'code-block-copy-button'],
			updated: ['echo 2\n', 'echo 3\n'],
		});
	} finally {
		await browser.close();
	}
});

it('does not run a code block when something else in the document is used', async () => {
	const block = '<pre><code class="language-sh">echo 1</code></pre>';

	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(await previewHtml(`<div class="markdown-body"><label><b>text</b>${block}</label><form><input>${block}</form></div>`));
		await page.waitForSelector('.code-block-run-button', { state: 'attached' });
		await page.click('label > b');
		await page.press('input', 'Enter');

		assert.deepStrictEqual(await page.evaluate(() => (window as unknown as { postedMessages: { type: string }[] }).postedMessages.filter(message => message.type === 'runCodeBlock')), []);
	} finally {
		await browser.close();
	}
});

it('notices when a part of a code block is not on the screen', async () => {
	const blocks = {
		visible: '<pre><code class="language-sh"><span class="hljs-built_in">echo</span> <span class="hljs-string">"1"</span>\n  echo 2\n</code></pre>',
		underButtons: '<pre style="width: max-content"><code class="language-sh">echo 1</code></pre>',
		covered: '<div style="position: relative"><pre><code class="language-sh">echo 1</code></pre><div style="position: absolute; inset: 0 auto 0 40px; width: 10px; background: gray"></div></div>',
		cutOff: `<pre><code class="language-sh">echo ${'1'.repeat(1000)}</code></pre>`,
		tall: `<pre><code class="language-sh">${'echo 1\n'.repeat(100)}</code></pre>`,
	};

	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent(await previewHtml(`<div class="markdown-body">${Object.values(blocks).join('')}</div>`));
		await page.addStyleTag({ path: path.join(extensionDir, 'media', 'markdown.css') });
		await page.waitForSelector('.code-block-run-button');

		const isOnScreen = await page.evaluate(() => {
			const { postedMessages } = window as unknown as { postedMessages: { type: string; isOnScreen?: boolean }[] };
			for (const button of document.querySelectorAll<HTMLElement>('.code-block-run-button')) {
				button.parentElement!.scrollIntoView();
				button.click();
			}
			return postedMessages.filter(message => message.type === 'runCodeBlock').map(message => message.isOnScreen);
		});
		assert.deepStrictEqual(Object.fromEntries(Object.keys(blocks).map((name, i) => [name, isOnScreen[i]])), {
			visible: true, underButtons: false, covered: false, cutOff: false, tall: false,
		});
	} finally {
		await browser.close();
	}
});

it('notices when a document can change how its code blocks look', async () => {
	const block = '<pre><code class="language-sh" dir="auto">echo 1</code></pre>';
	const documents = {
		plain: `<h1 align="center"><img src="logo.png"></h1><table><tr><td style="text-align:center">1</td></tr></table>${block}`,
		styles: `<style>pre::before { content: "echo 2"; }</style>${block}`,
		link: `<link rel="stylesheet" href="style.css">${block}`,
		attribute: `${block}<p style="margin-top: -3em; pointer-events: none">echo 2</p>`,
		attributeOfCell: `${block}<table><tr><td style="text-align:center; position: fixed">echo 2</td></tr></table>`,
		drawing: `${block}<svg overflow="visible"></svg>`,
		formula: `${block}<math><mpadded voffset="3em">#</mpadded></math>`,
		previewClass: `<div class="diff-change-indicator">#</div>${block}`,
		popover: `<button popovertarget="popover">Show</button><div id="popover" popover>echo 2</div>${block}`,
		dialog: `<table><tr><td>${block}</td><td><dialog open closedby="any">echo 2</dialog></td></tr></table>`,
		// allow-any-unicode-next-line
		rightToLeft: '<pre><code class="language-sh" dir="auto"># שלום\necho 1 #</code></pre>',
		htmlCodeBlock: `<div class="markdown-body" data-has-html-code-blocks>${block}</div>`,
	};

	const browser = await chromium.launch();
	try {
		const hasOwnStyles = await Promise.all(Object.entries(documents).map(async ([name, content]) => {
			const page = await browser.newPage();
			await page.setContent(await previewHtml(`<div class="markdown-body">${content}</div>`));
			await page.waitForSelector('.code-block-run-button', { state: 'attached' });
			return [name, await page.evaluate(() => {
				document.querySelector<HTMLElement>('.code-block-run-button')!.click();
				return (window as unknown as { postedMessages: { type: string; hasOwnStyles?: boolean }[] }).postedMessages.find(message => message.type === 'runCodeBlock')?.hasOwnStyles;
			})];
		}));
		assert.deepStrictEqual(Object.fromEntries(hasOwnStyles), {
			plain: false, styles: true, link: true, attribute: true, attributeOfCell: true, drawing: true, formula: true, previewClass: true, popover: true, dialog: true, rightToLeft: true, htmlCodeBlock: true,
		});
	} finally {
		await browser.close();
	}
});
