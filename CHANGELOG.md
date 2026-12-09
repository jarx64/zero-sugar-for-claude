# Change Log

All notable changes to the "Zero Sugar for Claude" extension are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/).

## [0.0.1] - 2026-12-09

### Added

- Zero Sugar panel: opens on first start, with **Patch Claude Code** and **Restore Claude Code** buttons, a reload prompt, and a reminder of how to reopen it (`Zero Sugar: Panel`).
- `Zero Sugar: Patch Claude Code`: replaces Claude Code's spinner words with *Creating Magic*, *Doing Something* and *Making Changes*, after backing up the original file.
- `Zero Sugar: Restore Claude Code`: restores the original file from the backup.
- Backups per Claude Code version in the extension's global storage (5 most recent kept).
- Reopens the panel when a Claude Code update removes the patch.
