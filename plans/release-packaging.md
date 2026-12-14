# Release packaging changes (after the 2026-12-11 workshop)

**Status (2026-12-14):** items 1, 2, 5, 6 and 7 built (not yet used for a release); 3, 4 and 8 happen at the next release. The website buttons now come straight from GitHub releases, so the FTPS zip upload is no longer needed (Phil, 2026-12-14).

## Contents

- [Background](#Background)
- [To do](#To-do)

## Background

Since 2026-12-08 the Download page's release notes come from GitHub releases (`website/ntk-theme/inc/ntk-releases.php`, shortcodes `[ntk_release_notes]`, `[ntk_version]`, `[ntk_release_date]`). The notes are written once, in `gh release create`, and the page follows.

The zips still have fixed names (`NTK-darwin-arm64.zip`, `NTK-win32-x64.zip`), so the buttons (Simple Download Monitor, `download_id=2072` / `2074`) never change. Decided with Phil: at the first release after the workshop, put the version in the names, e.g. `NTK-2026.20.0-mac-arm64.zip` and `NTK-2026.20.0-win-x64.zip`. A user's Downloads folder then shows which version they have, and old versions sit side by side on the website.

## To do

Done 2026-12-14:
- **1** `packageElectron.js` names zips `NTK-<version>-mac-arm64.zip` / `NTK-<version>-win-x64.zip` (`releaseName()`).
- **2** Buttons: link them to the Download page with `?ntk_get=mac` / `?ntk_get=win` - `download-blocks.php` redirects to the latest release's zip on GitHub (a block-editor link field can't hold a shortcode). Also `[ntk_download platform=...]` (the URL) and `[ntk_downloads platform=...]` (GitHub's download count). Matches old and new names (`-win`, not `win`: "darwin" contains it). The cache key moved to `ntk_releases_2` so a copy without the zips isn't used. **To do on the site:** upload the two theme files, point both buttons at `/download/?ntk_get=mac` and `/download/?ntk_get=win`, check with `?ntk_refresh=1`.
- **5** Zips unpack to `NTK-<version>/`; `writeVersionMarker()` removed. The Windows zip no longer carries macOS `._` files (it had 201).
- **6** `setCreationDateNow()` via SetFile.
- **7** `checkNoPatchBundled()` stops packaging if `server/currentPatch.ntk` isn't the empty patch (tested).
- **4** NTK's update check finds the zip by platform from the releases API (`utils/UpdateCheck.js`); README names updated.

The original list:

1. **Packager:** `buildScripts/packageElectron.js` (and `package:win`) name the zips with the version from `server/package.json`.
2. **Buttons:** a shortcode, e.g. `[ntk_download platform="mac"]`, in `ntk-releases.php` that gives the latest release's zip URL for that platform, found among the release's assets from the API already fetched (match `mac` / `darwin` and `win`, so it works for old and new names). Point both buttons at it. Simple Download Monitor's counts stop; GitHub keeps a download count per asset (`download_count` in the API), which the page could show.
3. **Release steps:** `gh release create` and the FTPS upload to `/netlabtoolkit.org/downloads/` use the new names (update the release workflow memory and any release checklist).
4. **Links that assume a fixed name:** `github.com/netlabtoolkit/ntk/releases/latest/download/NTK-darwin-arm64.zip` stops working (nothing uses it as of 2026-12-08). The top-level `README.md` names the zips; the in-app board setup or an update check must find the zip through the API, not by name.
5. **Drop the version marker file.** Each zip now unpacks to a folder `NTK/` holding an empty file named for the version (`NTK-2026.19.0`, from `writeVersionMarker()` in `packageElectron.js`), so `ls` shows the version. Instead, name that top-level folder with the version (`NTK-2026.20.0/`, holding `NTK.app` and `CircuitPython/`), matching the zip, and remove `writeVersionMarker()` and its two calls. The unzipped folder then shows the version even after the zip is deleted, with no extra file. Check the Windows zip's folder the same way.
6. **NTK.app's creation date** in the local `packaged/NTK-darwin-arm64/` shows 1 January 1980: Electron's prebuilt app ships with every file at the zip epoch (for reproducible builds) and the packager copies it. The released zip is unaffected (an unzipped NTK.app shows the zip date). Fix: in `packageElectron.js`, after packaging, `SetFile -d "<now, MM/DD/YYYY HH:MM:SS>" NTK.app` (creation date isn't part of the code signature). Skip quietly if `/usr/bin/SetFile` is missing.
7. **Guard: no patch in a release.** `npm run build` copies `server/emptyPatch.ntk` over `server/currentPatch.ntk`, so the app.asar's `currentPatch.ntk` is empty (checked for 2026.19.0, 2026-12-08). Make `packageElectron.js` stop with an error if the staged `currentPatch.ntk` differs from `emptyPatch.ntk`, in case the build step ever changes. (A packaged NTK opens the user's own `~/Library/Application Support/netlab-server/currentPatch.ntk`, which carries across versions on one Mac; that's expected, not a bundled patch.)
8. **Check** the page after the release with `?ntk_refresh=1`, both buttons downloading the new zips.
