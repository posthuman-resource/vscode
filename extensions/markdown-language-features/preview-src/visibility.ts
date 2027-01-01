/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Everything in a document that can make a code block look different from the code in it. */
const ownStyles = [
	'style', 'link', 'svg', 'math',
	// Columns of Markdown tables have a `text-align` style
	'[style]:not([style="text-align:left"], [style="text-align:center"], [style="text-align:right"])',
	// Content that can lie over the page until Run is pressed, in some cases because of the styles of the preview
	'[popover]', 'dialog', '[inert]', '#code-csp-warning', '.diff-change-indicator', '.diff-change-indicator-arrow', '.diff-change-indicator-tooltip', '.diff-modification-gutter',
	// The preview lays out such a block from right to left
	'pre code:dir(rtl)',
	// Set if the document has code blocks that are written in HTML
	'[data-has-html-code-blocks]',
].join();

/**
 * Whether a document has its own styles, or anything else that can change how its code blocks look.
 *
 * Expects the document as it was rendered, before the preview adds elements to it.
 */
export function hasOwnStyles(content: Document): boolean {
	return !!content.querySelector(ownStyles);
}

/**
 * Whether all text of an element is on the screen: not scrolled out of view, cut off, or covered by something else.
 */
export function isOnScreen(element: HTMLElement): boolean {
	const range = document.createRange();
	range.selectNodeContents(element);
	// Less than the size of a character, so that none can be covered without being noticed
	const step = 5;
	for (const { left, right, top, bottom } of range.getClientRects()) {
		for (let x = left + 1; x < right; x += step) {
			for (let y = top + 1; y < bottom; y += step) {
				if (!element.contains(document.elementFromPoint(x, y))) {
					return false;
				}
			}
		}
	}
	return true;
}
