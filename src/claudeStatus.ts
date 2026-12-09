import * as vscode from 'vscode';
import { backupEntrypoint } from './backup';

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
		vscode.window.showErrorMessage(
			`Failed to install Claude Code v${REQUIRED_CLAUDE_CODE_VERSION}: ${err instanceof Error ? err.message : String(err)}`,
		);
		return;
	}

	const reload = 'Reload Window';
	const choice = await vscode.window.showInformationMessage(
		`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} installed. Reload the window to finish.`,
		reload,
	);
	if (choice === reload) {
		await vscode.commands.executeCommand('workbench.action.reloadWindow');
	}
}

/**
 * Matches the contents of a JS array literal of plain double-quoted strings that
 * contains both "Clauding" and "Vibing" (the spinner verb list), without the brackets.
 */
const SPINNER_VERBS_REGEX =
	/(?<=\[)(?=(?:"[^"]*",)*"Clauding"[,\]])(?=(?:"[^"]*",)*"Vibing"[,\]])"[^"]*"(?:,"[^"]*")*(?=\])/g;

/** Reads the webview entrypoint and logs every match of {@link SPINNER_VERBS_REGEX}. */
async function logSpinnerVerbMatches(entrypoint: vscode.Uri): Promise<void> {
	const source = new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(entrypoint));
	const matches = source.match(SPINNER_VERBS_REGEX) ?? [];
	console.log(`[claude-lie-breaker] ${matches.length} match(es) in ${entrypoint.fsPath}`);
	if (matches.length !== 1) {
		vscode.window.showErrorMessage(
			`Claude Lie Breaker failed to parse Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} ` +
				`(expected exactly 1 spinner verb list, found ${matches.length}). ` +
				`Please wait for the maintainer to update the parsing logic.`,
		);
		return;
	}
	console.log(matches[0]);
}

export async function claudeStatusCheck(storageRoot: vscode.Uri): Promise<void> {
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
			return;
		}
		case 'versionMismatch':
			vscode.window.showErrorMessage(
				`Claude Code v${status.installedVersion || 'unknown'} is not supported. ` +
					`Claude Lie Breaker only supports v${REQUIRED_CLAUDE_CODE_VERSION}. ` +
					`Please upgrade Claude Lie Breaker, or wait for the developer to release a newer build.`,
			);
			return;
		case 'entrypointMissing':
			vscode.window.showErrorMessage(
				`Cannot find Claude Code entrypoint: ${status.entrypoint.fsPath} (Claude Code v${REQUIRED_CLAUDE_CODE_VERSION}).`,
			);
			return;
		case 'ok':
			vscode.window.showInformationMessage(
				`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} found. Entrypoint: ${status.entrypoint.fsPath}`,
			);
			try {
				const backup = await backupEntrypoint(storageRoot, REQUIRED_CLAUDE_CODE_VERSION, status.entrypoint);
				console.log(`[claude-lie-breaker] Entrypoint backup: ${backup.fsPath}`);
			} catch (err) {
				vscode.window.showErrorMessage(
					`Failed to back up Claude Code entrypoint: ${err instanceof Error ? err.message : String(err)}`,
				);
				return;
			}
			await logSpinnerVerbMatches(status.entrypoint);
			return;
	}
}
