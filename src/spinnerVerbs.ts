import * as vscode from 'vscode';

/**
 * Matches the contents of a JS array literal of plain double-quoted strings that
 * contains both "Clauding" and "Vibing" (the spinner verb list), without the brackets.
 */
const SPINNER_VERBS_REGEX =
	/(?<=\[)(?=(?:"[^"]*",)*"Clauding"[,\]])(?=(?:"[^"]*",)*"Vibing"[,\]])"[^"]*"(?:,"[^"]*")*(?=\])/g;

/** Our replacement spinner verbs, in order. */
export const PATCH_WORDS = ['Creating Magic', 'Doing Something', 'Making Changes'];

/** {@link PATCH_WORDS} as the contents of a JS array literal (no brackets). */
export const PATCHED_LIST = PATCH_WORDS.map((word) => JSON.stringify(word)).join(',');

/** Whether the entrypoint source already has our spinner list in place of Claude's. */
export function isPatched(source: string): boolean {
	return source.includes(`[${PATCHED_LIST}]`);
}

/**
 * Finds Claude Code's spinner verb list in the entrypoint source. Requires exactly one
 * match; otherwise shows a parse-failure error and returns `undefined`.
 */
export function findSpinnerVerbList(
	source: string,
	claudeVersion: string,
): { index: number; text: string } | undefined {
	const matches = [...source.matchAll(SPINNER_VERBS_REGEX)];
	console.log(`[claude-lie-breaker] ${matches.length} spinner verb list match(es)`);
	if (matches.length !== 1) {
		vscode.window.showErrorMessage(
			`Claude Lie Breaker failed to parse Claude Code v${claudeVersion} ` +
				`(expected exactly 1 spinner verb list, found ${matches.length}). ` +
				`Please wait for the maintainer to update the parsing logic.`,
		);
		return undefined;
	}
	const [match] = matches;
	console.log(match[0]);
	return { index: match.index, text: match[0] };
}
