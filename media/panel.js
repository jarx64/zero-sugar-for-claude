// @ts-check
// Zero Sugar panel webview. Renders the state posted by src/panel.ts (ViewState) and sends
// button clicks back as { type: 'patch' | 'restore' | 'reload' | 'close' }.
(function () {
	// eslint-disable-next-line no-undef
	const vscode = acquireVsCodeApi();

	/** @param {string} id */
	const el = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
	const patchButton = /** @type {HTMLButtonElement} */ (el('patch'));
	const restoreButton = /** @type {HTMLButtonElement} */ (el('restore'));

	/** @param {string} type */
	const send = (type) => vscode.postMessage({ type });
	patchButton.addEventListener('click', () => send('patch'));
	restoreButton.addEventListener('click', () => send('restore'));
	el('reload-button').addEventListener('click', () => send('reload'));
	el('close').addEventListener('click', () => send('close'));

	// Loop the showcase videos, unless the user asked the OS for reduced motion. They are
	// streamed from a CDN: if one can't load (offline, blocked), show its fallback link instead.
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	for (const video of /** @type {NodeListOf<HTMLVideoElement>} */ (document.querySelectorAll('video.showcase'))) {
		video.addEventListener('error', () => {
			video.hidden = true;
			const fallback = /** @type {HTMLElement | null} */ (video.nextElementSibling);
			if (fallback) {
				fallback.hidden = false;
			}
		});
		if (!reducedMotion) {
			video.play().catch(() => {
				// Autoplay refused: the controls still let the user start it.
			});
		}
	}

	/** @param {HTMLElement} node @param {string | undefined} text */
	function showText(node, text) {
		node.hidden = !text;
		node.textContent = text ?? '';
	}

	function statusText(state) {
		const { status, busy, pendingReload } = state;
		const v = status.version ? ` v${status.version}` : '';
		if (busy) {
			return 'Working…';
		}
		// The success banner below carries the "reload" instruction.
		if (pendingReload === 'patched') {
			return `Claude Code${v} is patched, waiting for a window reload.`;
		}
		if (pendingReload === 'restored') {
			return `Claude Code${v} is restored, waiting for a window reload.`;
		}
		switch (status.claude) {
			case 'patched':
				return `Claude Code${v} is patched. Its spinner shows the Zero Sugar words.`;
			case 'unpatched':
				return `Claude Code${v} is not patched.`;
			default:
				return status.detail ?? 'Claude Code is not available.';
		}
	}

	function lostText(status) {
		if (!status.lost) {
			return undefined;
		}
		const { fromVersion, toVersion } = status.lost;
		return fromVersion !== toVersion
			? `Claude Code updated from v${fromVersion} to v${toVersion}, so the Zero Sugar patch was removed. Patch again to bring it back.`
			: `The Zero Sugar patch was removed from Claude Code v${toVersion} (it may have been reinstalled). Patch again to bring it back.`;
	}

	function render(state) {
		const { status, busy, pendingReload, message } = state;
		const locked = busy || Boolean(pendingReload);

		el('main').setAttribute('aria-busy', String(busy));
		showText(el('status'), statusText(state));
		showText(el('lost'), pendingReload ? undefined : lostText(status));

		patchButton.disabled = locked || status.claude !== 'unpatched';
		restoreButton.disabled = locked || status.claude !== 'patched';
		el('restore-hint').hidden = locked || status.claude === 'patched';

		const messageNode = el('message');
		showText(messageNode, message?.text);
		messageNode.className = `banner ${message?.kind ?? ''}`;
		messageNode.setAttribute('role', message?.kind === 'error' ? 'alert' : 'status');

		// Reloading only matters after Patch or Restore changed the file.
		/** @type {HTMLButtonElement} */ (el('reload-button')).disabled = busy || !pendingReload;
		el('reload-hint').hidden = Boolean(pendingReload);
	}

	window.addEventListener('message', (event) => {
		if (event.data?.type === 'state') {
			render(event.data.state);
		}
	});
	send('ready');
})();
