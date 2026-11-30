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
