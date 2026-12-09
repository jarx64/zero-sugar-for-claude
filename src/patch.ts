import * as vscode from 'vscode';
import { backupEntrypoint, exists, getBackupFile } from './backup';
import { promptReload, readText, REQUIRED_CLAUDE_CODE_VERSION, requireClaudeCode, showError } from './claudeStatus';
import { findSpinnerVerbList, isPatched, PATCHED_LIST } from './spinnerVerbs';

/** globalState key remembering that we patched Claude Code. */
const PATCH_STATE_KEY = 'claudeLieBreaker.patch';

interface PatchState {
	claudeVersion: string;
	patchedAt: string;
}

/**
 * Keeps the remembered patch state in step with the file, which is the source of truth:
 * a Claude Code reinstall can restore the file without us knowing.
 */
async function syncPatchState(context: vscode.ExtensionContext, patched: boolean): Promise<void> {
	const current = context.globalState.get<PatchState>(PATCH_STATE_KEY);
	if (patched && current?.claudeVersion !== REQUIRED_CLAUDE_CODE_VERSION) {
		const state: PatchState = {
			claudeVersion: REQUIRED_CLAUDE_CODE_VERSION,
			patchedAt: new Date().toISOString(),
		};
		await context.globalState.update(PATCH_STATE_KEY, state);
	} else if (!patched && current) {
		await context.globalState.update(PATCH_STATE_KEY, undefined);
	}
}

export async function patchClaudeCode(context: vscode.ExtensionContext): Promise<void> {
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

	if (isPatched(source)) {
		await syncPatchState(context, true);
		vscode.window.showInformationMessage(
			`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} is already patched. Nothing to do.`,
		);
		return;
	}

	const list = findSpinnerVerbList(source, REQUIRED_CLAUDE_CODE_VERSION);
	if (!list) {
		return;
	}

	// Never patch without a backup of the original to roll back to.
	try {
		await backupEntrypoint(context.globalStorageUri, REQUIRED_CLAUDE_CODE_VERSION, entrypoint);
	} catch (err) {
		showError('Failed to back up Claude Code entrypoint; not patching', err);
		return;
	}

	const patched = source.slice(0, list.index) + PATCHED_LIST + source.slice(list.index + list.text.length);
	try {
		await vscode.workspace.fs.writeFile(entrypoint, new TextEncoder().encode(patched));
	} catch (err) {
		showError('Failed to patch Claude Code entrypoint', err);
		return;
	}

	await syncPatchState(context, true);
	await promptReload(`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} patched. Reload the window to apply.`);
}

export async function unpatchClaudeCode(context: vscode.ExtensionContext): Promise<void> {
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

	if (!isPatched(source)) {
		await syncPatchState(context, false);
		vscode.window.showInformationMessage(
			`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} is not patched. Nothing to restore.`,
		);
		return;
	}

	const backup = getBackupFile(context.globalStorageUri, REQUIRED_CLAUDE_CODE_VERSION);
	try {
		if (!(await exists(backup))) {
			vscode.window.showErrorMessage(
				`No backup found at ${backup.fsPath}. ` +
					`Reinstall Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} to restore the original.`,
			);
			return;
		}
		// Only restore a backup that really is the original (exactly one spinner verb list).
		if (!findSpinnerVerbList(await readText(backup), REQUIRED_CLAUDE_CODE_VERSION)) {
			return;
		}
		await vscode.workspace.fs.copy(backup, entrypoint, { overwrite: true });
	} catch (err) {
		showError('Failed to restore Claude Code entrypoint from backup', err);
		return;
	}

	await syncPatchState(context, false);
	await promptReload(`Claude Code v${REQUIRED_CLAUDE_CODE_VERSION} restored. Reload the window to apply.`);
}
