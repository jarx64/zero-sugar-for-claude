#!/usr/bin/env node
// Downloads the latest stable anthropic.claude-code VSIX from the VS Code Marketplace,
// unzips it, and checks that SPINNER_VERBS_REGEX finds exactly one spinner verb list in
// extension/webview/index.js. Exit 0 when it does, 1 otherwise (or on any error).
//
// Needs Node 22.18+ / 24+ (loads the .ts regex module via built-in type stripping) and `unzip`.
//
// Local testing: SPINNER_INDEX_JS=/path/to/index.js node scripts/check-spinner-regex.mjs
// skips the download and checks that file instead.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SPINNER_VERBS_REGEX } from '../src/spinnerRegex.ts';

const EXTENSION_ID = 'anthropic.claude-code';
const PLATFORM = 'linux-x64';
const GALLERY_URL = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';

/** Records a step output for later workflow steps (no-op outside GitHub Actions). */
function setOutput(name, value) {
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
	}
}

/** Appends Markdown to the job summary (no-op outside GitHub Actions). */
function summary(markdown) {
	if (process.env.GITHUB_STEP_SUMMARY) {
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
	}
}

/** Returns `{ version, url }` of the newest non-pre-release VSIX for PLATFORM. */
async function findLatestVsix() {
	const response = await fetch(GALLERY_URL, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json;api-version=3.0-preview.1',
		},
		body: JSON.stringify({
			filters: [{ criteria: [{ filterType: 7, value: EXTENSION_ID }] }],
			flags: 147, // versions + files + version properties, validated only
		}),
	});
	if (!response.ok) {
		throw new Error(`Marketplace query failed: HTTP ${response.status} ${response.statusText}`);
	}
	const data = await response.json();
	const versions = data?.results?.[0]?.extensions?.[0]?.versions ?? [];

	const latest = versions.find(
		(v) =>
			(v.targetPlatform == null || v.targetPlatform === PLATFORM) &&
			!(v.properties ?? []).some(
				(p) => p.key === 'Microsoft.VisualStudio.Code.PreRelease' && p.value === 'true',
			),
	);
	const url = latest?.files?.find(
		(f) => f.assetType === 'Microsoft.VisualStudio.Services.VSIXPackage',
	)?.source;
	if (!latest || !url) {
		throw new Error(`No stable ${PLATFORM} VSIX found for ${EXTENSION_ID}`);
	}
	return { version: latest.version, url };
}

/** Downloads and unzips the VSIX; returns the path of extension/webview/index.js. */
async function downloadEntrypoint({ version, url }) {
	const dir = await mkdtemp(join(tmpdir(), 'claude-code-'));
	const vsix = join(dir, `${EXTENSION_ID}-${version}.vsix`);

	const response = await fetch(url); // follows redirects and decompresses
	if (!response.ok) {
		throw new Error(`VSIX download failed: HTTP ${response.status} ${response.statusText}`);
	}
	await writeFile(vsix, Buffer.from(await response.arrayBuffer()));
	console.log(`Downloaded ${vsix}`);

	const unzipped = join(dir, 'unzipped');
	execFileSync('unzip', ['-q', vsix, '-d', unzipped], { stdio: 'inherit' });
	console.log(`Unzipped to ${unzipped}`);
	return join(unzipped, 'extension', 'webview', 'index.js');
}

async function main() {
	let version = 'local';
	let entrypoint = process.env.SPINNER_INDEX_JS;
	if (!entrypoint) {
		const latest = await findLatestVsix();
		version = latest.version;
		console.log(`Latest ${EXTENSION_ID} (${PLATFORM}): v${version}\n${latest.url}`);
		entrypoint = await downloadEntrypoint(latest);
	}
	setOutput('version', version);

	const source = await readFile(entrypoint, 'utf8');
	const matches = [...source.matchAll(SPINNER_VERBS_REGEX)];
	setOutput('matches', matches.length);
	console.log(`${matches.length} match(es) in ${entrypoint}`);

	if (matches.length !== 1) {
		console.error(`FAIL: expected exactly 1 spinner verb list match, found ${matches.length}.`);
		summary(`### ❌ Claude Code v${version}: ${matches.length} spinner verb list matches (expected 1)`);
		return 1;
	}

	console.log(matches[0][0]);
	summary(`### ✅ Claude Code v${version}: exactly 1 spinner verb list match\n\n\`\`\`\n${matches[0][0]}\n\`\`\``);
	return 0;
}

try {
	process.exitCode = await main();
} catch (err) {
	console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
	summary(`### ❌ Spinner regex check errored\n\n${err instanceof Error ? err.message : String(err)}`);
	process.exitCode = 1;
}
