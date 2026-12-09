import * as vscode from 'vscode';
import { patchClaudeCode, unpatchClaudeCode } from './patch';

export function activate(context: vscode.ExtensionContext) {
	console.log('Zero Sugar for Claude is now active.');

	context.subscriptions.push(
		vscode.commands.registerCommand('zero-sugar-for-claude.patchClaudeCode', () => patchClaudeCode(context)),
		vscode.commands.registerCommand('zero-sugar-for-claude.unpatchClaudeCode', () => unpatchClaudeCode(context)),
	);
}

export function deactivate() {}
