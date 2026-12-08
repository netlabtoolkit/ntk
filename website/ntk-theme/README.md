# Website theme files: help pages from docs/*.md

Files for the netlabtoolkit.org WordPress theme (`wp-content/themes/ntk/`) that show each widget's help page from this repo's `docs/<widget>.md`, so the website can't fall behind the repo. Background and options: `plans/website-docs.md` (option C').

## Files

| File | Goes in the theme at | What it does |
|---|---|---|
| `page-documentation-md.php` | `page-documentation-md.php` | A page template, **Documentation (md)**. A copy of the existing Documentation template (`page-documentation.php`) that shows `docs/<page slug>.md` when the repo has one, and renders exactly as Documentation when it doesn't |
| `inc/ntk-docs-md.php` | `inc/ntk-docs-md.php` | Fetches the `.md` from GitHub, caches it, and turns it into the page |
| `inc/Parsedown.php` | `inc/Parsedown.php` | [Parsedown](https://github.com/erusev/parsedown) 1.7.4 (MIT licence, (c) Emanuil Rusev), the Markdown converter, with one change for PHP 8.4 noted at its top |

## Install

1. Upload the three files to the theme folder at the paths above (FTP; WordPress's Theme File Editor can't create new files).
2. Open a widget page in WordPress, set **Page Attributes > Template** to **Documentation (md)**, and update. Try one page first.
3. The page now shows the `.md`. Its WordPress text is still there, unused, so switching the template back undoes it.

## Converting a widget page

Once the ACF documentation field group's location rule includes **Documentation (md)** (done 2026-11-30):

1. **Check there's a `.md`.** The page's slug (the end of its address) must match a file in `docs/` on **master**: `/documentation/widgets/encoder/` needs `docs/encoder.md`. A doc that's only on dev shows up after the next release merge; until then set **Docs branch** to `dev`, and clear it after the release.
2. **Check the `.md` is current** against the widget, and that its screenshots are in `docs/images/` and committed. Its first line should be the one-line description.
3. **Edit the page:** Page > Template > **Documentation (md)**. Leave **Docs file** blank (it uses the slug) and **Docs branch** blank (master).
4. **Short description (ACF excerpt):** keep it. If it's the same sentence as the `.md`'s first line, the page shows it once; if they differ, both show, so make them match (the widgets list page uses the excerpt).
5. **Related Pages / Related Tutorials:** keep as they are; they still show in the left column.
6. **Documentation image (ACF):** leave it. It's hidden automatically when the `.md` has its own screenshots, and still shows when it doesn't.
7. **Update**, then view the page with `?ntk_refresh=1` added to its address, and check: the text, both screenshots, On This Page in the left column (click a section), the tables, and links between sections.
8. **The page's old WordPress text** is no longer shown but is kept. Don't delete it until the page has been right for a while: switching the template back to **Documentation** restores the old page exactly.

Afterwards, changes to that page are made in `docs/<slug>.md` in the repo, not in WordPress. They appear on the site after the change reaches master (release merge) and the hour's cache runs out, or straight away with `?ntk_refresh=1`.

## How a page is put together

- **Text:** `docs/<slug>.md` from the `master` branch, where `<slug>` is the page's own slug (`/documentation/widgets/neopixel/` reads `docs/neopixel.md`). Change `NTK_DOCS_REF` in `inc/ntk-docs-md.php` to show `dev` instead.
- **Title:** the WordPress page title. The `.md`'s `# Title` line is left out.
- **Short description:** the page's ACF excerpt, as before, so the widgets list page doesn't change. If the `.md` opens with the same line, it's left out so it isn't shown twice.
- **On This Page:** built from the `.md`'s `##` headings. Its own `## Contents` list is left out on the website (it's still there on GitHub).
- **Anchors:** every heading gets one from its text, spaces to hyphens (`#How-it-works`), so the docs' own links between sections work.
- **Images:** load from `docs/images/` in the repo. When the `.md` has images, the page's ACF image is not shown.
- **Links to another doc** (`trigger-and-next.md`) go to that page on the site; links outside `docs/` go to GitHub.
- **Header image, sidebar, Related Pages and Related Tutorials:** unchanged, from WordPress.

## Trying a page out

A page can show a different `.md` or branch than its own: add custom fields **ntk_doc** (e.g. `neopixel`) and **ntk_doc_ref** (e.g. `dev`). Logged in, you can also add `?ntk_doc=neopixel&ntk_ref=dev` to any Documentation (md) page's address. So a private test page using this template can show any widget's latest docs without touching the real page.

## Updating and caching

Each `.md` is cached for an hour. To see a change straight away, open the page while logged in with `?ntk_refresh=1` added to its address. If GitHub can't be reached, the last copy that loaded is shown.

Since the site reads `master`, a docs change shows up there once `dev` is merged into `master` (normally at a release).

# Download page: release notes from GitHub releases

The Download page shows the release notes straight from [GitHub releases](https://github.com/netlabtoolkit/ntk/releases), which the release process already publishes (`gh release create`, with the notes). Nothing is copied into WordPress at a release.

## Files

| File | Goes in the theme at | What it does |
|---|---|---|
| `download-blocks.php` | `download-blocks.php` | The **Download (blocks)** page template: the page's block content, with the release shortcodes loaded |
| `inc/ntk-releases.php` | `inc/ntk-releases.php` | Fetches the releases from GitHub's API, caches them, and provides the shortcodes. Uses `inc/Parsedown.php` (above) |

## Shortcodes

Put these anywhere in the Download page's content in the block editor (a Shortcode block, or inside a paragraph or button):

| Shortcode | Shows |
|---|---|
| `[ntk_release_notes]` | The latest release's notes in full, then the 5 before it folded (click to open), and a link to all releases. `count="10"` shows more; `latest="1"` only the latest |
| `[ntk_version]` | The latest version, e.g. 2026.19.0 - works in button text: `DOWNLOAD NTK [ntk_version] - APPLE SILICON` |
| `[ntk_release_date]` | Its release date, e.g. 4 December 2026 |

The download buttons keep pointing at the fixed-name zips the release process uploads (`NTK-darwin-arm64.zip`, `NTK-win32-x64.zip`), so they never need changing either.

## Updating and caching

The releases are cached for an hour, so a new release appears on the page within the hour. To see it straight away, open the page while logged in with `?ntk_refresh=1` added to its address. If GitHub can't be reached, the last copy that loaded is shown. Drafts and pre-releases are left out.

To change a release's notes after it's out, edit them on GitHub (the release's Edit button, or `gh release edit vX --notes-file ...`); the page follows.
