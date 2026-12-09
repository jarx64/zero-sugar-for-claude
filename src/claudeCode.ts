import * as vscode from 'vscode';

/** Marketplace identifier of the Claude Code extension (case-insensitive). */
export const CLAUDE_CODE_EXTENSION_ID = 'anthropic.claude-code';

/** Entrypoint path, relative to the Claude Code extension's install folder. */
const ENTRYPOINT_SEGMENTS = ['webview', 'index.js'];

/** The installed Claude Code extension, whatever its version. */
export interface ClaudeCode {
	version: string;
	entrypoint: vscode.Uri;
}

/** Shows an error message describing `err`. */
export function showError(prefix: string, err: unknown): void {
	vscode.window.showErrorMessage(`${prefix}: ${err instanceof Error ? err.message : String(err)}`);
}

/** Asks the user to reload the window so Claude Code picks up the changed entrypoint. */
export async function promptReload(message: string): Promise<void> {
	const reload = 'Reload Window';
	if ((await vscode.window.showInformationMessage(message, reload)) === reload) {
		await vscode.commands.executeCommand('workbench.action.reloadWindow');
	}
}

/** Reads a file as UTF-8 text. */
export async function readText(uri: vscode.Uri): Promise<string> {
	return new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(uri));
}

/** Installs the latest Claude Code from the Marketplace. */
async function installClaudeCode(): Promise<void> {
	try {
		await vscode.commands.executeCommand('workbench.extensions.installExtension', CLAUDE_CODE_EXTENSION_ID);
	} catch (err) {
		showError('Failed to install Claude Code', err);
		return;
	}
	await promptReload('Claude Code installed. Reload the window to finish.');
}

export type ClaudeCodeLookup =
	| { kind: 'notInstalled' }
	| ({ kind: 'entrypointMissing' } & ClaudeCode)
	| ({ kind: 'ok' } & ClaudeCode);

/**
 * Locates the installed Claude Code extension and its webview entrypoint. No UI.
 *
 * Uses `extensionUri` rather than guessing the install folder: VS Code resolves the
 * versioned, platform-specific folder (e.g. `anthropic.claude-code-<version>-linux-x64`)
 * for any OS, and the URI also works in remote extension hosts (SSH, WSL, containers).
 */
export async function findClaudeCode(): Promise<ClaudeCodeLookup> {
	const extension = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
	if (!extension) {
		return { kind: 'notInstalled' };
	}

	const version = String(extension.packageJSON?.version || 'unknown');
	const entrypoint = vscode.Uri.joinPath(extension.extensionUri, ...ENTRYPOINT_SEGMENTS);
	try {
		const stat = await vscode.workspace.fs.stat(entrypoint);
		if (stat.type & vscode.FileType.File) {
			return { kind: 'ok', version, entrypoint };
		}
	} catch {
		// stat throws FileSystemError.FileNotFound when the path does not exist.
	}
	return { kind: 'entrypointMissing', version, entrypoint };
}

/** Error notification for a missing Claude Code, with a button that installs it. */
export async function offerInstallClaudeCode(message: string): Promise<void> {
	const installAction = 'Install Claude Code';
	if ((await vscode.window.showErrorMessage(message, installAction)) === installAction) {
		await installClaudeCode();
	}
}
