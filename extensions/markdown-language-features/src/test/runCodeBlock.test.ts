/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as vscode from 'vscode';
import { runCodeBlock, workspaceHasOwnStyles } from '../preview/runCodeBlock';

suite('Run code block', () => {
	/** Runs code blocks at the same time and returns what the user was asked and what ran, in order. */
	async function run(codes: string[], { trust = true, isOnScreen = true, hasOwnStyles = false, confirm = true } = {}): Promise<string[]> {
		const log: string[] = [];
		await Promise.all(codes.map(code => runCodeBlock({ code, isOnScreen, hasOwnStyles }, vscode.Uri.file('/README.md'), {
			requestTrust: async () => { log.push('trust'); return trust; },
			confirm: async (reasons, visibleCode) => { log.push(`confirm ${reasons.length}: ${visibleCode}`); return confirm; },
			run: text => { log.push(`run ${text}`); },
		})));
		return log;
	}

	test('runs only in a trusted workspace', async () => {
		assert.deepStrictEqual({
			untrusted: await run(['echo 1\n'], { trust: false, isOnScreen: false }),
			trusted: await run(['echo 1\n']),
		}, {
			untrusted: ['trust'],
			trusted: ['trust', 'run echo 1\n'],
		});
	});

	test('shows the code first if it can look different from what it is', async () => {
		assert.deepStrictEqual({
			offScreen: await run(['echo 1'], { isOnScreen: false }),
			canceled: await run(['echo 1'], { isOnScreen: false, confirm: false }),
			ownStyles: await run(['echo 1'], { hasOwnStyles: true }),
			hidden: await run(['echo \x1b\x7f\u00a0\u200b\u{e0041}1']),
			tab: await run(['echo 1\t2']),
			all: await run(['\u202eecho 1'], { isOnScreen: false, hasOwnStyles: true }),
			// allow-any-unicode-next-line
			visible: await run(['if true; then\n  echo "✔️ é 漢"\nfi\n']),
		}, {
			offScreen: ['trust', 'confirm 1: echo 1', 'run echo 1'],
			canceled: ['trust', 'confirm 1: echo 1'],
			ownStyles: ['trust', 'confirm 1: echo 1', 'run echo 1'],
			hidden: ['trust', 'confirm 1: echo \u241b[U+007F][U+00A0][U+200B][U+E0041]1', 'run echo \x1b\x7f\u00a0\u200b\u{e0041}1'],
			tab: ['trust', 'confirm 1: echo 1\u24092', 'run echo 1\t2'],
			all: ['trust', 'confirm 3: [U+202E]echo 1', 'run \u202eecho 1'],
			// allow-any-unicode-next-line
			visible: ['trust', 'run if true; then\n  echo "✔️ é 漢"\nfi\n'],
		});
	});

	test('notices settings of the workspace that can change how code looks', async () => {
		const config = vscode.workspace.getConfiguration('markdown');
		const results: boolean[] = [];
		for (const [name, value] of [['styles', ['https://example.com/style.css']], ['preview.fontFamily', 'serif; opacity: 0']] as const) {
			for (const target of [vscode.ConfigurationTarget.Global, vscode.ConfigurationTarget.Workspace]) {
				await config.update(name, value, target);
				try {
					results.push(workspaceHasOwnStyles(vscode.Uri.file('/README.md')));
				} finally {
					await config.update(name, undefined, target);
				}
			}
		}
		assert.deepStrictEqual(results, [false, true, false, true]);
	});

	test('asks once when several requests arrive together', async () => {
		assert.deepStrictEqual(await run(['echo 1', 'echo 1']), ['trust', 'run echo 1']);
	});
});
