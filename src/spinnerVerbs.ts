import patchWords from './patchWords.json';
import { SPINNER_VERBS_REGEX } from './spinnerRegex';

/** Our replacement spinner verbs, in order. Edit src/patchWords.json to change them. */
export const PATCH_WORDS: readonly string[] = patchWords;

if (PATCH_WORDS.length === 0 || PATCH_WORDS.some((word) => word.trim() === '')) {
	throw new Error('src/patchWords.json must be a non-empty array of non-empty strings.');
}

/** {@link PATCH_WORDS} as the contents of a JS array literal (no brackets). */
export const PATCHED_LIST = PATCH_WORDS.map((word) => JSON.stringify(word)).join(',');

/** Whether the entrypoint source already has our spinner list in place of Claude's. */
export function isPatched(source: string): boolean {
	return source.includes(`[${PATCHED_LIST}]`);
}

export type SpinnerVerbListMatch = { found: true; index: number; text: string } | { found: false; count: number };

/**
 * Finds Claude Code's spinner verb list in the entrypoint source. `found` only when there
 * is exactly one match; otherwise reports how many there were. No UI.
 */
export function findSpinnerVerbList(source: string): SpinnerVerbListMatch {
	const matches = [...source.matchAll(SPINNER_VERBS_REGEX)];
	console.log(`[zero-sugar-for-claude] ${matches.length} spinner verb list match(es)`);
	if (matches.length !== 1) {
		return { found: false, count: matches.length };
	}
	const [match] = matches;
	return { found: true, index: match.index, text: match[0] };
}

/** User-facing message for a spinner verb list that could not be found exactly once. */
export function parseErrorMessage(claudeVersion: string, count: number): string {
	return (
		`Zero Sugar for Claude failed to parse Claude Code v${claudeVersion} ` +
		`(expected exactly 1 spinner verb list, found ${count}). ` +
		`Please wait for the maintainer to update the parsing logic.`
	);
}
