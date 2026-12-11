# Zero Sugar for Claude

**No sugarcoating.** Claude Code's spinner says *Clauding*, *Vibing* and *Combobulating* while it works. Zero Sugar makes it tell the truth instead:

- *Hallucinating Like a Fucking Idiot*
- *Pretending I Know This Shit*
- *Creating Tomorrow's Incident Report*
- *Gaslighting the Compiler*
- …and about 120 more like them.

One click to patch, one click to restore. The original file is backed up before anything changes.

[![Asking Claude Code a question in a patched VS Code: while Claude answers, the spinner shows one of the honest words instead of a whimsical one.](media/patching-showcase.gif)](https://cdn.jsdelivr.net/gh/jarx64/zero-sugar-for-claude/media/patching-showcase.mp4)

*Claude Code works as usual; only the spinner word changes. Click for the full-quality video.*

> ⚠️ **Explicit language.** The replacement words are crude and profane. Don't install this on a screen you share with your boss, your kids or a conference audience.

> Zero Sugar only changes the spinner text. It does not change what Claude says, writes or does, and it won't make Claude any more accurate.

> Zero Sugar is an independent project. It is not made by, affiliated with, or endorsed by Anthropic. Claude and Claude Code are trademarks of Anthropic.

## Usage

The Zero Sugar panel opens by itself the first time the extension starts, and again once after each update of the extension.

1. Click **Patch Claude Code**.
2. Click **Reload Window** when asked. The panel comes back and shows that Claude Code is patched.
3. To undo, click **Restore Claude Code**, then reload again.

You can open the panel anytime: press `Ctrl+Shift+P` (`Cmd+Shift+P` on macOS), type **Zero Sugar: Panel**, and press `Enter`.

[![The Command Palette filtered by "zero", listing Zero Sugar: Panel, Zero Sugar: Patch Claude Code and Zero Sugar: Restore Claude Code.](media/command-palette-showcase.jpg)](https://cdn.jsdelivr.net/gh/jarx64/zero-sugar-for-claude/media/command-palette-showcase.mp4)

*Click to watch the whole flow: open the panel, patch, reload.*

### Commands

| Command | What it does |
|---|---|
| `Zero Sugar: Panel` | Opens the panel with the Patch and Restore buttons. |
| `Zero Sugar: Patch Claude Code` | Patches without opening the panel. |
| `Zero Sugar: Restore Claude Code` | Restores the original without opening the panel. |

## How it works

- Zero Sugar edits one file inside the installed Claude Code extension: `webview/index.js`. It replaces the spinner word list and nothing else. Claude's model, prompts and answers are untouched.
- Before the first change, it copies the original file to the extension's global storage, one copy per Claude Code version. The 5 most recent backups are kept.
- **Restore** copies the backup back over the patched file.
- It refuses to patch if it can't find exactly one spinner word list, so an unfamiliar Claude Code release is left untouched.

## When Claude Code updates

A Claude Code update installs a fresh copy, which isn't patched. The next time VS Code starts, Zero Sugar notices the patch was removed and reopens the panel once for that version, so you can patch again in one click.

## Requirements

- VS Code `1.146.0` or newer.
- The [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension.

## Extension Settings

This extension does not contribute any settings.

## Known Issues

- **Restore before uninstalling.** Uninstalling Zero Sugar does not undo the patch. If you've already uninstalled it, reinstall Claude Code to get the original words back.
- **Restore before updating from 0.0.1.** 0.0.1 used a different word list, and later versions don't recognize its patch, so Patch and Restore both fail. If that happens, reinstall Claude Code, then click **Patch Claude Code**.
- If a Claude Code release changes how the spinner words are stored, Patch shows a "failed to parse" message until Zero Sugar is updated. A scheduled check watches every new Claude Code release for this.

Please report problems on [GitHub Issues](https://github.com/jarx64/zero-sugar-for-claude/issues).

## Development

Install dependencies:

```bash
pnpm install
```

Build once:

```bash
pnpm run compile
```

Watch mode:

```bash
pnpm run watch
```

Change the spinner words: edit [src/patchWords.json](src/patchWords.json) (a non-empty array of non-empty strings), then rebuild. Restore Claude Code *before* installing the rebuilt extension: a build with a different list doesn't recognize the old patch.

Run tests:

```bash
pnpm test
```

Package for marketplace/local install:

```bash
pnpm run vsce:package
```

Check the spinner regex against the latest Claude Code release (Node 24, needs `unzip`):

```bash
node scripts/check-spinner-regex.mjs
```

[.github/workflows/spinner-regex-check.yml](.github/workflows/spinner-regex-check.yml) runs this every 12 hours and opens an issue if it fails.

Publishing is automated by [.github/workflows/publish.yml](.github/workflows/publish.yml) using Marketplace Trusted Publishing (no access token needed). The version lives only in `package.json`; the release tag is created from it. To release:

1. Add a `CHANGELOG.md` entry and commit it (the working tree must be clean).
2. Run `npm version patch -m "chore: release v%s"` (or `minor`, `major`, or an exact version such as `0.1.0`).

This type-checks and lints, bumps `version` in `package.json`, commits it, tags it (e.g. `v0.0.5`), and pushes the commit and the tag, which starts the publish workflow.

## Release Notes

See [CHANGELOG.md](CHANGELOG.md) for release history.

## License

[GPL-3.0](LICENSE)
