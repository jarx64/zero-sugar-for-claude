import * as vscode from 'vscode';
import { backupEntrypoint, exists, getBackupFile } from './backup';
import { findClaudeCode, offerInstallClaudeCode, promptReload, readText } from './claudeCode';
import { findSpinnerVerbList, isPatched, parseErrorMessage, PATCHED_LIST } from './spinnerVerbs';

/**
 * globalState key recording that the user wants Claude Code patched: set by Patch, cleared by
 * Restore. Compared with the file to notice a lost patch (e.g. Claude Code updated).
 */
const PATCH_STATE_KEY = 'zeroSugarForClaude.patch';

export interface PatchIntent {
	claudeVersion: string;
	patchedAt: string;
}

export function getPatchIntent(context: vscode.ExtensionContext): PatchIntent | undefined {
	return context.globalState.get<PatchIntent>(PATCH_STATE_KEY);
}

async function setPatchIntent(context: vscode.ExtensionContext, claudeVersion: string | undefined): Promise<void> {
	if (claudeVersion === undefined) {
		await context.globalState.update(PATCH_STATE_KEY, undefined);
	} else if (getPatchIntent(context)?.claudeVersion !== claudeVersion) {
		const intent: PatchIntent = { claudeVersion, patchedAt: new Date().toISOString() };
		await context.globalState.update(PATCH_STATE_KEY, intent);
	}
}

export interface PatchChange {
	action: 'patch' | 'restore';
	result: ActionResult;
}

/** Fires after Patch or Restore ran (from any UI), so open views can refresh. */
const patchChanged = new vscode.EventEmitter<PatchChange>();
export const onDidChangePatch = patchChanged.event;

export interface PatchStatus {
	claude: 'notInstalled' | 'entrypointMissing' | 'unreadable' | 'unsupported' | 'unpatched' | 'patched';
	version?: string;
	/** Why Patch is unavailable, for the states that are neither patched nor unpatched. */
	detail?: string;
	/** The user patched before, but the installed Claude Code is no longer patched. */
	lost?: { fromVersion: string; toVersion: string };
}

function errorText(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

/** Reads the current patch state from disk. No UI, no changes. */
export async function getPatchStatus(context: vscode.ExtensionContext): Promise<PatchStatus> {
	const claude = await findClaudeCode();
	if (claude.kind === 'notInstalled') {
		return { claude: 'notInstalled', detail: 'Claude Code is not installed. Install it from the Extensions view first.' };
	}
	const { version } = claude;
	if (claude.kind === 'entrypointMissing') {
		return {
			claude: 'entrypointMissing',
			version,
			detail: `Cannot find Claude Code v${version} entrypoint: ${claude.entrypoint.fsPath}`,
		};
	}

	let source: string;
	try {
		source = await readText(claude.entrypoint);
	} catch (err) {
		return { claude: 'unreadable', version, detail: `Cannot read Claude Code v${version} entrypoint: ${errorText(err)}` };
	}
	if (isPatched(source)) {
		return { claude: 'patched', version };
	}

	const intent = getPatchIntent(context);
	const lost = intent ? { fromVersion: intent.claudeVersion, toVersion: version } : undefined;
	const list = findSpinnerVerbList(source);
	if (!list.found) {
		return { claude: 'unsupported', version, detail: parseErrorMessage(version, list.count), lost };
	}
	return { claude: 'unpatched', version, lost };
}

export interface ActionResult {
	/** done: file changed (reload needed); noop: nothing to do; notInstalled / error: failed. */
	outcome: 'done' | 'noop' | 'notInstalled' | 'error';
	message: string;
}

/** Serializes Patch/Restore so two clicks or commands can't interleave file writes. */
let running = false;
async function exclusive(action: PatchChange['action'], run: () => Promise<ActionResult>): Promise<ActionResult> {
	if (running) {
		return { outcome: 'noop', message: 'Zero Sugar is already patching or restoring Claude Code.' };
	}
	running = true;
	let result: ActionResult;
	try {
		result = await run();
	} catch (err) {
		result = { outcome: 'error', message: `Unexpected error: ${errorText(err)}` };
	} finally {
		running = false;
	}
	patchChanged.fire({ action, result });
	return result;
}

/** Backs up the original entrypoint, then replaces the spinner verbs with ours. No UI. */
export function applyPatch(context: vscode.ExtensionContext): Promise<ActionResult> {
	return exclusive('patch', async () => {
		const claude = await findClaudeCode();
		if (claude.kind === 'notInstalled') {
			return { outcome: 'notInstalled', message: 'Claude Code is not installed.' };
		}
		const { version, entrypoint } = claude;
		if (claude.kind === 'entrypointMissing') {
			return { outcome: 'error', message: `Cannot find Claude Code v${version} entrypoint: ${entrypoint.fsPath}` };
		}

		let source: string;
		try {
			source = await readText(entrypoint);
		} catch (err) {
			return { outcome: 'error', message: `Failed to read Claude Code entrypoint: ${errorText(err)}` };
		}

		if (isPatched(source)) {
			await setPatchIntent(context, version);
			return { outcome: 'noop', message: `Claude Code v${version} is already patched. Nothing to do.` };
		}

		const list = findSpinnerVerbList(source);
		if (!list.found) {
			return { outcome: 'error', message: parseErrorMessage(version, list.count) };
		}

		// Never patch without a backup of the original to roll back to.
		try {
			await backupEntrypoint(context.globalStorageUri, version, entrypoint);
		} catch (err) {
			return {
				outcome: 'error',
				message: `Failed to back up Claude Code entrypoint; not patching: ${errorText(err)}`,
			};
		}

		const patched = source.slice(0, list.index) + PATCHED_LIST + source.slice(list.index + list.text.length);
		try {
			await vscode.workspace.fs.writeFile(entrypoint, new TextEncoder().encode(patched));
		} catch (err) {
			return { outcome: 'error', message: `Failed to patch Claude Code entrypoint: ${errorText(err)}` };
		}

		await setPatchIntent(context, version);
		return { outcome: 'done', message: `Claude Code v${version} patched. Reload the window to apply.` };
	});
}

/** Restores the original entrypoint from its backup. No UI. */
export function restoreOriginal(context: vscode.ExtensionContext): Promise<ActionResult> {
	return exclusive('restore', async () => {
		const claude = await findClaudeCode();
		if (claude.kind === 'notInstalled') {
			return { outcome: 'notInstalled', message: 'Claude Code is not installed.' };
		}
		const { version, entrypoint } = claude;
		if (claude.kind === 'entrypointMissing') {
			return { outcome: 'error', message: `Cannot find Claude Code v${version} entrypoint: ${entrypoint.fsPath}` };
		}

		let source: string;
		try {
			source = await readText(entrypoint);
		} catch (err) {
			return { outcome: 'error', message: `Failed to read Claude Code entrypoint: ${errorText(err)}` };
		}

		if (!isPatched(source)) {
			await setPatchIntent(context, undefined);
			return { outcome: 'noop', message: `Claude Code v${version} is not patched. Nothing to restore.` };
		}

		const backup = getBackupFile(context.globalStorageUri, version);
		try {
			if (!(await exists(backup))) {
				return {
					outcome: 'error',
					message: `No backup found at ${backup.fsPath}. Reinstall Claude Code v${version} to restore the original.`,
				};
			}
			// Only restore a backup that really is the original (exactly one spinner verb list).
			if (!findSpinnerVerbList(await readText(backup)).found) {
				return { outcome: 'error', message: `Backup at ${backup.fsPath} is not an original Claude Code entrypoint.` };
			}
			await vscode.workspace.fs.copy(backup, entrypoint, { overwrite: true });
		} catch (err) {
			return { outcome: 'error', message: `Failed to restore Claude Code entrypoint from backup: ${errorText(err)}` };
		}

		await setPatchIntent(context, undefined);
		return { outcome: 'done', message: `Claude Code v${version} restored. Reload the window to apply.` };
	});
}

/** Shows an action's result as a notification (Command Palette commands). */
async function showResult(result: ActionResult): Promise<void> {
	switch (result.outcome) {
		case 'done':
			await promptReload(result.message);
			return;
		case 'noop':
			vscode.window.showInformationMessage(result.message);
			return;
		case 'notInstalled':
			await offerInstallClaudeCode(result.message);
			return;
		case 'error':
			vscode.window.showErrorMessage(result.message);
			return;
	}
}

export async function patchClaudeCode(context: vscode.ExtensionContext): Promise<void> {
	await showResult(await applyPatch(context));
}

export async function unpatchClaudeCode(context: vscode.ExtensionContext): Promise<void> {
	await showResult(await restoreOriginal(context));
}
