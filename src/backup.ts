import * as vscode from 'vscode';

/** Folder, relative to this extension's global storage, that holds one sub-folder per Claude Code version. */
const BACKUP_DIR = 'backup';

/** How many version backups to keep; older ones are deleted. */
const MAX_BACKUPS = 5;

export async function exists(uri: vscode.Uri): Promise<boolean> {
	try {
		await vscode.workspace.fs.stat(uri);
		return true;
	} catch {
		return false;
	}
}

/** Where the original entrypoint of `claudeVersion` is (or would be) backed up. */
export function getBackupFile(storageRoot: vscode.Uri, claudeVersion: string): vscode.Uri {
	return vscode.Uri.joinPath(storageRoot, BACKUP_DIR, claudeVersion, 'index.js');
}

/**
 * Copies Claude Code's original `webview/index.js` to
 * `<globalStorageUri>/backup/<claudeVersion>/index.js`, then prunes old backups.
 *
 * An existing backup is never overwritten: if the entrypoint has already been modified,
 * overwriting would replace the pristine copy with the modified one.
 *
 * @returns the URI of the backup file.
 */
export async function backupEntrypoint(
	storageRoot: vscode.Uri,
	claudeVersion: string,
	entrypoint: vscode.Uri,
): Promise<vscode.Uri> {
	const backupRoot = vscode.Uri.joinPath(storageRoot, BACKUP_DIR);
	const backupFile = getBackupFile(storageRoot, claudeVersion);
	const versionDir = vscode.Uri.joinPath(backupRoot, claudeVersion);

	if (!(await exists(backupFile))) {
		await vscode.workspace.fs.createDirectory(versionDir);
		await vscode.workspace.fs.copy(entrypoint, backupFile, { overwrite: false });
	}

	await pruneBackups(backupRoot, claudeVersion);
	return backupFile;
}

/**
 * Keeps the {@link MAX_BACKUPS} most recent version folders (by the backup's modification
 * time) and deletes the rest. The current version's backup is always kept.
 */
async function pruneBackups(backupRoot: vscode.Uri, currentVersion: string): Promise<void> {
	const entries = await vscode.workspace.fs.readDirectory(backupRoot);

	const others: { dir: vscode.Uri; mtime: number }[] = [];
	for (const [name, type] of entries) {
		if (!(type & vscode.FileType.Directory) || name === currentVersion) {
			continue;
		}
		const dir = vscode.Uri.joinPath(backupRoot, name);
		let mtime: number;
		try {
			mtime = (await vscode.workspace.fs.stat(vscode.Uri.joinPath(dir, 'index.js'))).mtime;
		} catch {
			mtime = (await vscode.workspace.fs.stat(dir)).mtime;
		}
		others.push({ dir, mtime });
	}

	// Newest first; the current version occupies one of the MAX_BACKUPS slots.
	others.sort((a, b) => b.mtime - a.mtime);
	for (const { dir } of others.slice(MAX_BACKUPS - 1)) {
		await vscode.workspace.fs.delete(dir, { recursive: true, useTrash: false });
	}
}
