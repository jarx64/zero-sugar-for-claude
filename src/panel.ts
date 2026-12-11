import * as vscode from 'vscode';
import {
	ActionResult,
	applyPatch,
	getPatchStatus,
	onDidChangePatch,
	PatchStatus,
	restoreOriginal,
	restoreStalePatch,
} from './patch';
import { PATCH_WORDS } from './spinnerVerbs';

const VIEW_TYPE = 'zeroSugarForClaude.panel';
/** Legacy flag (up to 0.0.3) set once the panel had opened on first activation; now cleared. */
const LEGACY_WELCOME_SHOWN_KEY = 'zeroSugarForClaude.welcomeShown';
/** Extension version for which the panel last opened itself (on install or update). */
const VERSION_SHOWN_KEY = 'zeroSugarForClaude.versionShown';
/** Claude Code version for which the panel last opened itself because the patch was lost. */
const LOST_SHOWN_KEY = 'zeroSugarForClaude.lostShownFor';
/**
 * Showcase videos are streamed from the GitHub repo through jsDelivr rather than bundled, to keep
 * the VSIX small (media/*.mp4 is in .vscodeignore). With no version in the URL, jsDelivr serves
 * the file from the latest release tag, so a new video only shows up once a tag containing it
 * is pushed. jsDelivr serves video/mp4 with range requests, which <video> needs.
 */
const MEDIA_CDN = 'https://cdn.jsdelivr.net/gh/jarx64/zero-sugar-for-claude/media/';
const MEDIA_CDN_ORIGIN = new URL(MEDIA_CDN).origin;
const COMMAND_PALETTE_VIDEO = `${MEDIA_CDN}command-palette-showcase.mp4`;
const PATCHED_VIDEO = `${MEDIA_CDN}patching-showcase.mp4`;

type Action = 'patch' | 'restore';

/** What the webview renders. Kept in step with media/panel.js. */
interface ViewState {
	status: PatchStatus;
	busy: boolean;
	/** Set after Patch or Restore changed the file; cleared by the window reload itself. */
	pendingReload?: 'patched' | 'restored';
	message?: { kind: 'success' | 'info' | 'error'; text: string };
}

/**
 * In-memory on purpose: it lives exactly until the extension host restarts, which is
 * what "Reload Window" does. Shared by the panel and the Command Palette commands.
 */
let pendingReload: ViewState['pendingReload'];
let lastMessage: ViewState['message'];

function messageFor(result: ActionResult): ViewState['message'] {
	switch (result.outcome) {
		case 'done':
			return { kind: 'success', text: result.message };
		case 'noop':
			return { kind: 'info', text: result.message };
		default:
			return { kind: 'error', text: result.message };
	}
}

export class ZeroSugarPanel {
	private static current: ZeroSugarPanel | undefined;
	private busy = false;
	private readonly disposables: vscode.Disposable[] = [];

	/** Opens the panel, or brings the existing one to the front. */
	static async createOrShow(context: vscode.ExtensionContext): Promise<void> {
		if (ZeroSugarPanel.current) {
			ZeroSugarPanel.current.panel.reveal();
			await ZeroSugarPanel.current.refresh();
			return;
		}
		const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Zero Sugar', vscode.ViewColumn.One, webviewOptions(context));
		ZeroSugarPanel.current = new ZeroSugarPanel(panel, context);
		await ZeroSugarPanel.current.render();
	}

	/** Re-attaches to a panel VS Code restored after a reload. */
	static async revive(panel: vscode.WebviewPanel, context: vscode.ExtensionContext): Promise<void> {
		if (ZeroSugarPanel.current) {
			// The panel was already opened during activation; keep one.
			panel.dispose();
			return;
		}
		panel.webview.options = webviewOptions(context);
		ZeroSugarPanel.current = new ZeroSugarPanel(panel, context);
		await ZeroSugarPanel.current.render();
	}

	static async refreshIfOpen(): Promise<void> {
		await ZeroSugarPanel.current?.refresh();
	}

	private constructor(
		private readonly panel: vscode.WebviewPanel,
		private readonly context: vscode.ExtensionContext,
	) {
		this.disposables.push(
			panel.onDidDispose(() => this.dispose()),
			panel.onDidChangeViewState(() => {
				if (panel.visible) {
					void this.refresh();
				}
			}),
			panel.webview.onDidReceiveMessage((msg: { type?: string }) => void this.onMessage(msg.type)),
		);
	}

	private async onMessage(type: string | undefined): Promise<void> {
		switch (type) {
			case 'ready':
				await this.refresh();
				return;
			case 'patch':
			case 'restore':
				await this.run(type);
				return;
			case 'reload':
				await vscode.commands.executeCommand('workbench.action.reloadWindow');
				return;
			case 'close':
				this.panel.dispose();
				return;
		}
	}

	private async run(action: Action): Promise<void> {
		this.busy = true;
		await this.refresh();
		try {
			await (action === 'patch' ? applyPatch(this.context) : restoreOriginal(this.context));
		} finally {
			this.busy = false;
			await this.refresh();
		}
	}

	private async refresh(): Promise<void> {
		const state: ViewState = {
			status: await getPatchStatus(this.context),
			busy: this.busy,
			pendingReload,
			message: lastMessage,
		};
		await this.panel.webview.postMessage({ type: 'state', state });
	}

	private async render(): Promise<void> {
		const webview = this.panel.webview;
		const media = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', file));
		const nonce = makeNonce();
		const shortcut = process.platform === 'darwin' ? '⇧⌘P' : 'Ctrl+Shift+P';

		this.panel.webview.html = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy"
		content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource}; media-src ${webview.cspSource} ${MEDIA_CDN_ORIGIN}; script-src 'nonce-${nonce}';">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<link rel="stylesheet" href="${media('panel.css')}">
	<title>Zero Sugar</title>
</head>
<body>
	<main id="main" aria-busy="true">
		<h1>Zero Sugar for Claude</h1>
		<p class="lead">No sugarcoating. Makes Claude Code's spinner tell the truth: its whimsical words ("Clauding", "Vibing", …)
			become ${PATCH_WORDS.length} honest ones.
			Explicit language. Only the spinner text changes, not what Claude says or does.</p>

		<div id="lost" class="banner warning" role="alert" hidden></div>

		<p id="status" class="status" role="status" aria-live="polite">Checking Claude Code…</p>

		<div class="actions">
			<button id="patch" type="button" disabled>Patch Claude Code</button>
			<button id="restore" type="button" class="secondary" disabled aria-describedby="restore-hint">Restore Claude Code</button>
		</div>
		<p id="restore-hint" class="hint" hidden>Restore becomes available after you patch Claude Code.</p>

		<div id="message" class="banner" role="status" aria-live="polite" hidden></div>

		<div class="reload">
			<button id="reload-button" type="button" disabled aria-describedby="reload-hint">Reload Window</button>
		</div>
		<p id="reload-hint" class="hint">Reload is only needed after you patch or restore.</p>

		<section class="help" aria-labelledby="preview-title">
			<h2 id="preview-title">What it looks like once patched</h2>
			<p>Claude Code works as usual. Only the spinner word changes.</p>
			${showcaseVideo(PATCHED_VIDEO, 'Screen recording: asking Claude Code a question in a patched VS Code. While Claude answers, the spinner shows one of the honest words instead of a whimsical one.')}
		</section>

		<section class="help" aria-labelledby="help-title">
			<h2 id="help-title">Open this panel anytime</h2>
			<p>Press <kbd>${shortcut}</kbd> to open the Command Palette, type <strong>Zero Sugar: Panel</strong>, and press <kbd>Enter</kbd>.</p>
			${showcaseVideo(COMMAND_PALETTE_VIDEO, 'Screen recording: opening the Command Palette, running Zero Sugar: Panel, clicking Patch Claude Code, then Reload Window, after which the panel shows Claude Code as patched.')}
		</section>

		<div class="footer">
			<button id="close" type="button" class="secondary">Close</button>
		</div>
	</main>
	<script nonce="${nonce}" src="${media('panel.js')}"></script>
</body>
</html>`;
	}

	private dispose(): void {
		ZeroSugarPanel.current = undefined;
		for (const d of this.disposables) {
			d.dispose();
		}
	}
}

function webviewOptions(context: vscode.ExtensionContext): vscode.WebviewOptions & vscode.WebviewPanelOptions {
	return {
		enableScripts: true,
		localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
	};
}

/**
 * A looping showcase video plus the fallback media/panel.js shows if it can't load (offline,
 * CDN blocked). No autoplay attribute: panel.js starts it unless the user prefers reduced motion.
 */
function showcaseVideo(url: string, label: string): string {
	return `<div class="showcase-wrap">
				<video class="showcase" src="${url}" muted loop playsinline controls preload="metadata"
					aria-label="${escapeHtml(label)}"></video>
				<div class="showcase-placeholder" hidden>
					<span>Couldn't load the video. <a href="${url}">Open it in your browser</a>.</span>
				</div>
			</div>`;
}

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function makeNonce(): string {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

/**
 * Opens the panel by itself on first activation and after each update of this extension
 * (once per extension version, after removing a patch left by the previous version), and when the user had patched Claude Code but it is no longer
 * patched (at most once per installed Claude Code version).
 */
async function autoOpenIfNeeded(context: vscode.ExtensionContext): Promise<void> {
	const version = String(context.extension.packageJSON.version);
	if (context.globalState.get<string>(VERSION_SHOWN_KEY) !== version) {
		await context.globalState.update(VERSION_SHOWN_KEY, version);
		await context.globalState.update(LEGACY_WELCOME_SHOWN_KEY, undefined);
		// A patch from our previous version has words this version doesn't recognize, so the
		// panel couldn't parse Claude Code: put the original back first.
		const restored = await restoreStalePatch(context);
		if (restored) {
			lastMessage = restored.outcome === 'error' ? messageFor(restored) : { kind: 'info', text: restored.message };
		}
		await ZeroSugarPanel.createOrShow(context);
		return;
	}
	const status = await getPatchStatus(context);
	if (status.lost && context.globalState.get<string>(LOST_SHOWN_KEY) !== status.lost.toVersion) {
		await context.globalState.update(LOST_SHOWN_KEY, status.lost.toVersion);
		await ZeroSugarPanel.createOrShow(context);
	}
}

/** Registers the panel command, its restore-after-reload serializer, and auto-open checks. */
export function registerPanel(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.commands.registerCommand('zero-sugar-for-claude.openPanel', () => ZeroSugarPanel.createOrShow(context)),
		vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
			deserializeWebviewPanel: (panel) => ZeroSugarPanel.revive(panel, context),
		}),
		onDidChangePatch(async ({ action, result }) => {
			lastMessage = messageFor(result);
			if (result.outcome === 'done') {
				pendingReload = action === 'patch' ? 'patched' : 'restored';
				if (action === 'patch') {
					// A fresh patch: if it gets lost again, the panel may reopen for that version.
					await context.globalState.update(LOST_SHOWN_KEY, undefined);
				}
			}
			await ZeroSugarPanel.refreshIfOpen();
		}),
		// Claude Code installed, updated or removed while VS Code is running.
		vscode.extensions.onDidChange(async () => {
			await autoOpenIfNeeded(context);
			await ZeroSugarPanel.refreshIfOpen();
		}),
	);
	void autoOpenIfNeeded(context);
}
