// No imports on purpose: scripts/check-spinner-regex.mjs loads this file directly in plain Node.

/**
 * Matches the contents of a JS array literal of plain double-quoted strings that
 * contains both "Clauding" and "Vibing" (the spinner verb list), without the brackets.
 */
export const SPINNER_VERBS_REGEX =
	/(?<=\[)(?=(?:"[^"]*",)*"Clauding"[,\]])(?=(?:"[^"]*",)*"Vibing"[,\]])"[^"]*"(?:,"[^"]*")*(?=\])/g;
