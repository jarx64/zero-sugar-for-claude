import * as vscode from 'vscode';
import { backupEntrypoint } from './backup';
import { findSpinnerVerbList, isPatched } from './spinnerVerbs';

/** Marketplace identifier of the Claude Code extension (case-insensitive). */
export const CLAUDE_CODE_EXTENSION_ID = 'anthropic.claude-code';

/**
 * The only Claude Code version this extension supports. Matched exactly:
 * no lower, no higher. The entrypoint layout is only verified for this release.
 */
export const REQUIRED_CLAUDE_CODE_VERSION = '2.1.337';

/** Entrypoint path, relative to the Claude Code extension's install folder. */
const ENTRYPOINT_SEGMENTS = ['webview', 'index.js'];

export type ClaudeStatus =
	| { kind: 'notInstalled' }
	| { kind: 'versionMismatch'; extension: vscode.Extension<unknown>; installedVersion: string }
	| { kind: 'entrypointMissing'; extension: vscode.Extension<unknown>; entrypoint: vscode.Uri }
	| { kind: 'ok'; extension: vscode.Extension<unknown>; entrypoint: vscode.Uri };

/**
 * Locates the Claude Code extension, enforces the exact required version, and
 * checks for its webview entrypoint. Only `kind: 'ok'` means it is safe to proceed.
 *
 * Uses `extensionUri` rather than guessing the install folder: VS Code resolves
 * the versioned, platform-specific folder (e.g. `anthropic.claude-code-2.1.337-linux-x64`)
 * for any OS, and the URI also works in remote extension hosts (SSH, WSL, containers).
 */
export async function getClaudeStatus(): Promise<ClaudeStatus> {
	const extension = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
	if (!extension) {
		return { kind: 'notInstalled' };
	}

	const installedVersion = String(extension.packageJSON?.version ?? '');
	if (installedVersion !== REQUIRED_CLAUDE_CODE_VERSION) {
		return { kind: 'versionMismatch', extension, installedVersion };
	}

	const entrypoint = vscode.Uri.joinPath(extension.extensionUri, ...ENTRYPOINT_SEGMENTS);
	try {
		const stat = await vscode.workspace.fs.stat(entrypoint);
		if (stat.type & vscode.FileType.File) {
			return { kind: 'ok', extension, entrypoint };
		}
	} catch {
		// stat throws FileSystemError.FileNotFound when the path does not exist.
	}
	return { kind: 'entrypointMissing', extension, entrypoint };
}

/**
 * Installs exactly the required Claude Code version from the Marketplace. Installing a
 * specific version (`id@version`) also pins it, so VS Code won't auto-update it afterwards.
 */
async function installRequiredClaudeCode(): Promise<void> {
	try {
		await vscode.commands.executeCommand(
			'workbench.extensions.installExtension',
			`${CLAUDE_CODE_EXTENSION_ID}@${REQUIRED_CLAUDE_CODE_VERSION}`,
		);
	} catch (err) {
		showError(`Failed to install Claude Code v${REQUIRED_CLAUDE_CODE_VERSION}`, err);
		return;
	}

	await promptReload(`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} installed. Reload the window to finish.`);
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

/**
 * Checks Claude Code is installed at the required version with its entrypoint present.
 * Returns the entrypoint, or shows the matching error (with an install action when
 * Claude Code is missing) and returns `undefined`.
 */
export async function requireClaudeCode(): Promise<vscode.Uri | undefined> {
	const status = await getClaudeStatus();
	const installAction = `Install Claude Code v${REQUIRED_CLAUDE_CODE_VERSION}`;

	switch (status.kind) {
		case 'notInstalled': {
			const choice = await vscode.window.showErrorMessage(
				`Claude Code extension (${CLAUDE_CODE_EXTENSION_ID}) is not installed. ` +
					`Claude Lie Breaker requires exactly v${REQUIRED_CLAUDE_CODE_VERSION}.`,
				installAction,
			);
			if (choice === installAction) {
				await installRequiredClaudeCode();
			}
			return undefined;
		}
		case 'versionMismatch':
			vscode.window.showErrorMessage(
				`Claude Code v${status.installedVersion || 'unknown'} is not supported. ` +
					`Claude Lie Breaker only supports v${REQUIRED_CLAUDE_CODE_VERSION}. ` +
					`Please upgrade Claude Lie Breaker, or wait for the developer to release a newer build.`,
			);
			return undefined;
		case 'entrypointMissing':
			vscode.window.showErrorMessage(
				`Cannot find Claude Code entrypoint: ${status.entrypoint.fsPath} (Claude Code v${REQUIRED_CLAUDE_CODE_VERSION}).`,
			);
			return undefined;
		case 'ok':
			return status.entrypoint;
	}
}

/** Reads a file as UTF-8 text. */
export async function readText(uri: vscode.Uri): Promise<string> {
	return new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(uri));
}

export async function claudeStatusCheck(storageRoot: vscode.Uri): Promise<void> {
	const entrypoint = await requireClaudeCode();
	if (!entrypoint) {
		return;
	}

	let source: string;
	try {
		source = await readText(entrypoint);
	} catch (err) {
		showError('Failed to read Claude Code entrypoint', err);
		return;
	}

	// A patched file must never be backed up as the "original", and no longer matches the regex.
	if (isPatched(source)) {
		vscode.window.showInformationMessage(
			`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} found and patched. Entrypoint: ${entrypoint.fsPath}`,
		);
		return;
	}

	vscode.window.showInformationMessage(
		`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} found. Entrypoint: ${entrypoint.fsPath}`,
	);
	try {
		const backup = await backupEntrypoint(storageRoot, REQUIRED_CLAUDE_CODE_VERSION, entrypoint);
		console.log(`[claude-lie-breaker] Entrypoint backup: ${backup.fsPath}`);
	} catch (err) {
		showError('Failed to back up Claude Code entrypoint', err);
		return;
	}
	findSpinnerVerbList(source, REQUIRED_CLAUDE_CODE_VERSION);
}
