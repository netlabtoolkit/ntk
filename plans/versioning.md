# Versioning for the NTK 2 launch

Proposed 2026-12-15. **Decided (Phil, 2026-12-15): starts now with `2.0.0-alpha.1`.** Alphas are published as the latest release (not GitHub pre-releases), so the website's Download buttons and the update check offer them to everyone - as CircuitPython makes its alphas generally available, so people try the new features. The big internal changes (socket.io removal and the new wiring, macros, patch-format and firmware version numbers) come in later alphas; beta.1 is the feature freeze. Replace the year-based version numbers (`2026.21.0`) with semantic versioning at the full public launch, starting from **NTK 2.0.0**, with public betas before it.

## Contents

- [Why change](#Why-change)
- [The scheme](#The-scheme)
- [Three version numbers not one](#Three-version-numbers-not-one)
- [Betas](#Betas)
- [What has to change](#What-has-to-change)
- [What should land before the launch](#What-should-land-before-the-launch)
- [Open questions](#Open-questions)

## Why change

`2026.N.M` counts releases: by the end of 2026 it reached 2026.21. The number tells a user nothing about what changed - whether an update is a big change or a fix, and above all whether their patches and board firmware still work with it. NTK has two things that must match the app (patch files and the firmware on the board), so compatibility is the thing a version number should carry.

## The scheme

Semantic versioning, `MAJOR.MINOR.PATCH`:

- **Major** (2 → 3): old patches or old board firmware stop working without a conversion or an update. Rare, and announced.
- **Minor** (2.1, 2.2): new widgets and features. Most releases.
- **Patch** (2.1.1): fixes only.
- **Pre-releases**: `2.0.0-beta.1`, `2.0.0-beta.2`, `2.0.0-rc.1`. They sort before `2.0.0`, and GitHub marks them as pre-releases.

Why start at 2: the old app is NTK 1.1.9 (2017), and that download stays up as the Arduino-over-USB option (see "Old downloads" in the Releases section of [README.md](README.md)). "NTK 1" is the old Arduino version, "NTK 2" the new WiFi / CircuitPython one. The website and the app can say "NTK 2" in big type; the full number is for the About box, the update check and bug reports.

Considered and not chosen: date versions such as `2027.3` (year.month, as Ubuntu and JetBrains do). They say how current a release is, but nothing about compatibility.

## Three version numbers not one

1. **The app**: `2.1.0`, in `package.json`, as above.
2. **The patch-file format**: a plain integer stored in every saved `.ntk` (`"format": 1`). Today a patch has no version at all (`{"widgets":[],"mappings":[]}`). It goes up only when an older NTK can't read the patch correctly. Opening a newer-format patch says "This patch was made with a newer NTK - update to open it" instead of failing in odd ways; an older format is converted on load where that's possible. A patch with no `format` field is format 1.
3. **The board firmware**: its own number in `code.py` and the interpreter (today the board only shows the app version on the optional OLED, stamped at packaging time in `packageElectron.js`). The board reports it when NTK connects - Firmata already has a report-firmware message with a name and version, which the CircuitPython firmware can fill in - and each NTK release states the minimum firmware it needs. Too old: NTK says "Update your board" and points at Device > Set Up Board (see [installer and firmware update](installer-and-firmware-update.md)).

A major app version is due exactly when 2 or 3 changes incompatibly.

## Betas

Yes, before a major launch. Proposed:

- **Who**: a small group who will really use it - workshop participants, colleagues, students - not a public announcement. A "Beta" page on netlabtoolkit.org linked from nowhere else, or just the GitHub release link sent by email.
- **What a beta is**: a GitHub pre-release (`v2.0.0-beta.N`, `gh release create --prerelease`), signed and notarized like a full release, with release notes saying what to test.
- **Rhythm**: a beta every one to two weeks; then a release candidate (`2.0.0-rc.1`) with nothing new in it, only fixes; then `2.0.0`.
- **Feature freeze at beta 1**: anything that changes the patch format or the firmware protocol goes in before beta 1 (see [What should land before the launch](#What-should-land-before-the-launch)). After that, betas only fix and polish, so beta testers' patches keep working into 2.0.
- **Feedback**: GitHub issues, plus an easy way for non-technical testers to report (a "Report a problem" menu item that opens a pre-filled email or issue with the NTK version, macOS version and board firmware version).
- **Update check**: testers on a beta should be told about the next beta; everyone else only about full releases (see below).

## What has to change

- **`package.json` version** → `2.0.0-beta.1` for the first beta.
- **Update check** (`app/scripts/utils/UpdateCheck.js`):
  - `compare()` splits on dots and `parseInt`s each part, so `2.0.0-beta.1` reads as `2.0.0.1` - newer than `2.0.0`. Compare semver properly: a pre-release is older than its release.
  - The jump down: every `2026.x` tag compares as newer than `2.0.0`. Treat a tag starting with a four-digit year as older than any `2.x` (or delete the old releases from the comparison). Only Phil is on 2026.x, but a 2026.x copy should still be told about 2.0.
  - It ignores pre-releases (`!r.prerelease`). Keep that for full releases; a beta install (its own version has a `-`) also counts pre-releases newer than itself.
- **Packaging** (`buildScripts/packageElectron.js`): zip and DMG names already carry the version (`NTK-2.0.0-beta.1-mac-arm64.zip`). Check what `CFBundleShortVersionString` gets for a pre-release version - Apple expects three integers there - and pass `appVersion: 2.0.0` with the full `2.0.0-beta.1` as `buildVersion` if a suffix causes trouble.
- **Firmware stamp**: `packageElectron.js` writes the app version into `code.py` for the OLED; add the firmware's own version beside it.
- **Patch format**: BUILT 2026-12-21 - `utils/PatchFormat.js` (FORMAT 1) stamps `format` and `ntkVersion` on Save, Export (and its `ntkPatch`), Push, Import and macro files; `Patcher.loadPatch` and Import Macro refuse a higher format, and Save stays off while such a patch is open; the board's `standalone_interpreter.py` (`PATCH_FORMAT`) refuses one too.
- **Release workflow**: tags `v2.0.0-beta.1`, `--prerelease` for betas; release notes per version as now (`plans/release-notes-*.md`).
- **Website**: the Download page and `[ntk_release_notes]` show the latest full release only; betas only on the beta page.
- **About / version line**: show "NTK 2.0.0" (and the board firmware version when connected).

## What should land before the launch

The point of a major version is that it's a promise: 2.x patches and boards keep working until 3.0. So anything that would break that should land before beta 1, or be designed so it doesn't break it:

- **socket.io / loopback removal and the new wiring** (plans/README.md build order 1-2): mostly internal, but check that the saved `mappings` don't change shape. If they do, before beta 1.
- **Macros**: add a new kind of thing to the patch file - fine as long as format-1 patches still open (a new widget type is not a break).
- **Firmata replacement / serial removal** ([drop serial](drop-serial.md)): changes the board protocol. **Decided (Phil, 2026-12-19): serial stays through 2.x and is removed in 3.0.** After 2.0.0 ships, serial is declared deprecated: the release notes and docs say so, and NTK warns when a widget is set to Serial that USB serial will be removed in NTK 3 (connect boards over WiFi instead). Branch `serial-2.x` from the `v2.0.0` tag for fixes to the serial line; the release without serial is 3.0.0 (with the Firmata replacement, if it's ready).
- **CircuitPython 11**: wait for 11.0.1 (decision 2026-12-14). Moving firmware to CP 11 is a minimum-firmware change; it can be a 2.x minor if NTK still works with the older firmware, otherwise put it before 2.0.

## Open questions

- Launch date, and how many weeks of beta before it (suggested: four to six).
- Which of the items above are in 2.0 and which wait.
- Who the beta testers are.
- Keep the old `2026.x` GitHub releases as they are, or mark them as "NTK 2 previews" in their titles.
