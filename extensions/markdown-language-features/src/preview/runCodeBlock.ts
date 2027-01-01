/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import type { FromWebviewMessage } from '../../types/previewMessaging';

export interface CodeBlockRunner {
	requestTrust(): Thenable<boolean | undefined>;
	confirm(reasons: readonly string[], visibleCode: string): Thenable<boolean>;
	run(code: string, resource: vscode.Uri): void;
}

const terminalRunner: CodeBlockRunner = {
	requestTrust: () => vscode.workspace.requestWorkspaceTrust({
		message: vscode.l10n.t("Running a code block requires trusting this workspace."),
	}),
	confirm: async (reasons, visibleCode) => {
		if (!vscode.workspace.getConfiguration('markdown').get<boolean>('preview.runCodeBlockWarning.enabled', true)) {
			return true;
		}

		const runAnyway = vscode.l10n.t("Run Anyway");
		const message = vscode.l10n.t("This code might not do what it looks like. Do you want to run it in a new terminal?");
		// The native dialog on Windows cuts off long words, so it could hide a part of the code
		const options: vscode.MessageOptions = { modal: true, useCustom: true, detail: `${reasons.join('\n')}\n\n${visibleCode}` };
		return await vscode.window.showWarningMessage(message, options, runAnyway) === runAnyway;
	},
	run: (code, resource) => {
		// By default, a terminal opens in the folder of the last active text editor, which can be another project
		const folder = vscode.workspace.getWorkspaceFolder(resource)?.uri;
		// Text sent to an existing terminal would be added to whatever is already typed there
		const terminal = vscode.window.createTerminal({ cwd: folder?.scheme === 'file' ? folder : undefined });
		terminal.show();
		terminal.sendText(code);
	},
};

/**
 * Whether code blocks can run in this window. VS Code for the Web only has terminals when connected to a remote.
 */
export function canRunCodeBlocks(): boolean {
	return vscode.env.uiKind !== vscode.UIKind.Web || vscode.env.remoteName !== undefined;
}

let isAsking = false;

/**
 * Replaces characters that can't be seen, in the way the editor renders control characters. Besides control characters,
 * these are about the same ones that the editor highlights as invisible. Emoji can contain some of them. Tabs count too:
 * they look like spaces, but get lost in the terminal, as shells take them as a request for completion.
 */
function showHiddenCharacters(code: string): string {
	return code.replace(/\p{RGI_Emoji}|(?<hidden>[[\p{Cc}\p{Z}\p{Default_Ignorable_Code_Point}\u2800\ufffc]--[ \n]])/gv, (match, hidden?: string) => {
		if (!hidden) {
			return match;
		}

		const codePoint = hidden.codePointAt(0)!;
		return codePoint < 0x20 ? String.fromCodePoint(0x2400 + codePoint) : `[U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}]`;
	});
}

/**
 * Whether the workspace, and not the user, has settings that can change how code looks in the preview. The font family is
 * added to the styles of the page as it is, so it can bring other styles with it.
 */
export function workspaceHasOwnStyles(resource: vscode.Uri): boolean {
	const config = vscode.workspace.getConfiguration('markdown', resource);
	return ['styles', 'preview.fontFamily'].some(name => {
		const values = config.inspect<string | string[]>(name);
		return !!(values?.workspaceFolderValue ?? values?.workspaceValue)?.length;
	});
}

/**
 * Runs a code block in a new terminal, once the workspace is trusted. If the user may not have seen the code as it is,
 * shows it and asks first.
 */
export async function runCodeBlock({ code, isOnScreen, hasOwnStyles }: Pick<FromWebviewMessage.RunCodeBlock, 'code' | 'isOnScreen' | 'hasOwnStyles'>, resource: vscode.Uri, runner = terminalRunner): Promise<void> {
	// Another request can be the second click of a double-click
	if (isAsking) {
		return;
	}

	const visibleCode = showHiddenCharacters(code);
	const reasons: string[] = [];
	if (!isOnScreen) {
		reasons.push(vscode.l10n.t("A part of it isn't on the screen."));
	}
	if (hasOwnStyles) {
		reasons.push(vscode.l10n.t("The document or the workspace has styles, drawings, formulas or other parts that can change how code looks."));
	}
	if (visibleCode !== code) {
		reasons.push(vscode.l10n.t("It has hidden characters. They are made visible below."));
	}

	isAsking = true;
	try {
		if (await runner.requestTrust() && (!reasons.length || await runner.confirm(reasons, visibleCode))) {
			runner.run(code, resource);
		}
	} finally {
		isAsking = false;
	}
}
