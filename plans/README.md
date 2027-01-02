# NTK plans

Design docs for planned / exploratory work. Nothing here is started
unless a doc says otherwise. Most of these came out of architectural
exploration in September 2026 and are scoped via discussion, not code.

## Project context

NTK has active users besides Phil (Phil, 2026-12-24); until then these
plans assumed it had none, and some older ones still say so. It was built
2014–2017 with a
hired developer (Scott Cazan, the original architect), and development
stalled in 2017 when funding ran out. Nothing depends on backward
compatibility with the 2014–2017 architecture. `npm start` / headless server mode and
remote / multi-client access are not used by anyone as far as we know —
people use the Electron app.

**Protect people's patches** (Phil, 2026-12-24): a patch or macro someone
saved must still open and behave the same in a new version, or the release
notes must say what changed, under **Will this change my patches?** That
section comes first in the notes of every release, before what's new, even
when the answer is "No". It covers saved patches, patches pushed to a
board, firmware that has to be updated, and going back to an older NTK. (The
idea comes from CircuitPython's "Incompatibility warnings".)

**Inside NTK, stay free to simplify.** When
weighing an architecture simplification (cutting legacy protocol /
dependency weight, removing infrastructure built for use cases nobody
exercises) against preserving flexibility for hypothetical future users,
default toward simplification. This isn't a license to break things
carelessly, but backward compatibility with the 2014–2017 architecture is
not itself a reason to preserve anything.

**The mission:** give designers and other non-technical people a quick,
easy way to prototype tangible / IoT projects — drag-and-drop widgets, no
code for the common case, hardware optional (most widgets should be
testable by interacting with the widget itself before any hardware is
connected — see the Widget design principles in `CLAUDE.md`). The AI
widgets (Gesture, PoseRecog, FaceTrack, and the planned
[LLM widget](llm-widget.md)) extend that same mission to AI-assisted
interaction design.

## The architecture threads

Broad architectural exploration, not a single feature. These are all
connected; the loopback-server change (below) is the pivot point.

1. **[iPadOS port](ipados-port.md)** — port NTK to iPadOS as a WKWebView
   shell + a thin Swift / `Network.framework` bridge standing in for
   Node's `net`, reusing almost all existing JS unchanged. Dropping USB
   serial removes the one hard blocker.
2. **[Standalone patch export](standalone-patch-export.md)** — the remote
   device runs its own patch with no host, via a generic on-device
   interpreter reading the same JSON patch format NTK already saves.
   Includes an NTK-push deploy channel, reconnect-as-monitor feedback,
   and a folded-in Firmata → native-protocol replacement.
3. **[socket.io removal](socketio-removal.md)** — `server/`'s
   `socket.io: "~1.0.0"` is the root cause of most of the repo's
   Dependabot alerts. The plan is to remove it (and Express /
   `nlMultiClientSync.js` / `npm start`) outright, replaced by Electron
   IPC — not upgrade it to v4.
4. **[Macro widget](macro-widget.md)** — consolidate a group of
   connected widgets into one reusable widget (a subpatch / abstraction).
   The oldest of these ideas; hinges on the same wiring internals as the
   rest. Needs [multi-select](multi-select.md) as a prerequisite.
5. **[Multi-select](multi-select.md)** — rubber-band + shift-click
   selection on the canvas, group drag / delete, and **copy / paste** of
   a selection with the cables between it (asked 2026-11-27). No
   selection mechanism of any kind exists today. Prerequisite for Macro,
   independently useful. A single-widget Duplicate could come first.
6. **[Infinite canvas](infinite-canvas.md)** — scrollable (later
   zoomable) patch canvas. Panning is scoped in detail; zoom is noted
   separately as the harder half.
7. **[Device discovery](device-discovery.md)** — connect NTK to the WiFi
   CircuitPython board without reading the DHCP IP off a serial console.
   SoftAP mode is built and hardware-tested; mDNS is the planned default.
8. **[Raspberry Pi port](raspberry-pi-port.md)** — move the device
   firmware to a Pi (CPython + Blinka), and later run some AI widgets
   on it: as an AI server on the network, as the device, as a hub
   with XIAO boards for I/O, or as all of NTK. Per-widget assessment
   of what runs where. Direction only (2026-11-03).
9. **[Control flow](control-flow.md)** — from Phil's Delft AI Toolkit:
   `start`/`done` ports on widget headers (start = rising past the 512
   threshold, done = a 1023 pulse), so steps of unknown length - speech,
   LLM replies - chain and light up as they run; and row-based widgets,
   starting with a multi-condition Cases widget. Plain values, so it needs
   nothing from the wiring rebuild; feeds Macro and zoom. Idea, with a
   mockup (2026-11-05).

## The pivot point: the loopback-server change

The Electron app's own UI talks to its own hardware backend over an
HTTP + socket.io round-trip today — `SocketAdapter.js` hardcodes
`127.0.0.1:9001` — even fully local with nothing remote involved. The
server plays two separate roles that are easy to conflate:

- **Role A — internal loopback:** the renderer's own UI reaching its own
  hardware-driving backend over `127.0.0.1:9001`. Not about remote access
  at all; just how the app is built internally.
- **Role B — genuine remote / multi-client access:** `nlWebServer.js`'s
  `server.listen()` binds all interfaces (LAN-reachable), which is what
  served "view this patch from another device" / "run NTK from an iPad" /
  `npm start` headless-Pi deployments.

**Replacing Role A with real Electron IPC** — extending the
`contextBridge` pattern `server/preload.js` already uses for the Video /
Audio / Image file picker — is the single most leveraged change of
everything here:

- It makes Macro's socket.io wiring concern disappear *by elimination*
  rather than by upgrade-and-retest.
- It resolves the socket.io CVE question *by removing the dependency*
  rather than migrating it.
- It's independent of whether the iPad port or standalone-device work
  ever happens.

**Easy to get wrong:** the payoff comes from replacing Role A
specifically. Removing only Role B (e.g. binding the server to loopback)
leaves socket.io fully in place internally and gets neither payoff. Role
A and Role B are independent decisions.

**Resolved (2026-09-03):** with no current users and nobody exercising
Role B, this stops being a tradeoff to weigh. The plan is to replace Role
A with Electron IPC *and* drop Role B outright — Express, socket.io,
`nlMultiClientSync.js`, and `npm start` all removed, not kept as opt-in.

### Historical grounding — why the loopback pattern exists

It isn't an oversight. Git history: the first commit (2014-07-03, in a
repo then named `netlabtoolkit/widgets-html5`) is a pure browser-based
client/server web app — no Electron. Raspberry Pi was an explicit target
within a month (README commit 2014-08-09). Electron wasn't added until
2015-11-27, over a year later, as just one more client pointed at the
same existing server — not a redesign. A 2014 Pi (single-core ARM11
@700 MHz, 512 MB) genuinely could not run a Chromium GUI but could run a
headless Node server relaying serial data. "One universal client, works
local or remote" was a deliberate, well-suited design for the hardware of
the time. Replacing Role A trades away that one-client-works-everywhere
property — a real, conscious tradeoff, not a correction of an oversight.

## Proposed build order

Set by Phil on 2026-09-03.

1. **Remove the loopback server system** — drop Role A (and Role B).
   Express / socket.io / `nlMultiClientSync.js` / `npm start` all
   removed, not just socket.io in isolation.
2. **Implement new wiring infrastructure** — the Electron-IPC-based
   replacement for how widget model / mapping data crosses the
   main↔renderer boundary now that socket.io is gone. This is the
   necessary rebuild that step 1 creates a need for, not optional
   follow-up.
   **Done, 2026-12-30: no rebuild needed.** The socket.io removal (alpha.3) moved the link onto Electron IPC with the same messages ([socketio-removal.md](socketio-removal.md)), and everything that was waiting for a rebuild - macros, multi-select, zoom, cable drawing - was built on it and works. What's left is cleanup: the dead multi-client code (road-to-2.0, beta.1) and, optionally, replacing Express.
   - Design detail to resolve here: if Express's static-file-serving role
     goes too, the renderer needs another way to load its own HTML / JS /
     templates. NTK loads templates via RequireJS's `text!` plugin
     (`text!./template.js`), which uses XHR, and `file://`-protocol XHR
     has its own Chromium restrictions. Options: Electron's `loadFile()`,
     or a minimal static server kept just for assets.
3. **[Multi-select](multi-select.md)** — promoted to its own explicit
   step. Hard prerequisite for step 4: Macro needs a selection mechanism
   to know what to consolidate, and none exists today.
4. **[Macro system](macro-widget.md) + [infinite-canvas](infinite-canvas.md)
   scrolling** — combined into one step, built on step 3's selection.
5. **[Standalone patch export](standalone-patch-export.md)**, including
   its folded-in Firmata → native-protocol replacement and the
   reconnect-as-monitor feedback design. A scoped v1 (interpreter +
   compat check + manual file copy + monitor over existing Firmata,
   *deferring* the native-protocol fold-in) has no dependency on steps
   1–2 and could lead the build order instead — see that doc's
   [Sequencing](standalone-patch-export.md#sequencing-can-this-go-first)
   section.
6. **Possible elimination of serial and network Firmata support** —
   broader than the Firmata replacement folded into step 5 (which only
   scoped the WiFi CircuitPython firmware). This also covers dropping
   USB / Arduino serial support (`ArduinoModel.js`, `@serialport/bindings`)
   entirely. Marked "possible" — not yet a firm commitment. The serial
   half is assessed in [Dropping USB serial support](drop-serial.md)
   (2026-11-20: recommended, after making WiFi setup as easy as USB).
7. **[Build an iPadOS version](ipados-port.md)** — sequenced last. If step
   6 happens first, the iPadOS native bridge should target whatever new
   native protocol comes out of step 5/6 rather than Firmata. Also the
   natural fold-in point for the Bower migration (see below), since the
   iPadOS port needs a from-scratch build pipeline anyway.

### Pacing note

(Written before the work; steps 1 and 2 turned out to be one swap of the transport, done in alpha.3.) Steps 1+2 are a full rebuild of the core wiring mechanism everything else
depends on. Steps 1, 2, 3, and 6 are enabling / plumbing work with no
user-visible payoff on their own — there's a real stretch of
foundation-rebuilding before anything new is visible. The genuine
new user-facing capability is concentrated in Macro / infinite-canvas
(4), standalone export (5), and the iPadOS port (7). Don't rush 1→2→3→4
back to back without confidence the new foundation is solid.

### Benefits assessment (2026-09-03)

Reaction to four claimed benefits of the overall strategy:

1. **"Eliminate library security vulnerabilities"** — true for the
   app-level dependency tree (socket.io v1's transitive tree —
   ws / engine.io / xmlhttprequest / debug / parsejson / parseuri — was
   the source of most of the ~78 Dependabot alerts; step 6 removes
   `@serialport/bindings` / `firmata-io` / `johnny-five` too).
   **Overclaims for the whole app:** Electron bundles its own
   Chromium / V8 / Node, typically an Electron app's single largest CVE
   surface — untouched by steps 1–6. Only step 7 (WKWebView, using the
   OS's own auto-patched WebKit) escapes that. Bower is a second,
   separate library-vulnerability surface this plan doesn't touch.
2. **"Simplify architecture and maintenance"** — agreed, strongly (one
   hardware-model implementation instead of two, no cross-process sync).
   Caveat: steps 2, 5, and 7 each replace an old system with a real new
   one — this is "replace a tangled legacy design with a cleaner one,"
   not pure subtraction.
3. **"Smaller .app"** — real but lopsided. Desktop: Electron's ~150–250 MB
   Chromium / Node baseline dominates and isn't touched by steps 1–6.
   iPadOS (step 7): dramatic, since WKWebView bundles no browser engine.
   Separately, the MediaPipe WASM / model assets for PoseRecog / FaceTrack
   are a non-trivial size cost none of these steps address.
4. **"Real functional improvements"** — true, but concentrated in steps
   4, 5, and 7 (genuine new user-facing capability). Steps 1, 2, 3, 6 are
   plumbing.

## Overall order, revised 2026-12-01

Set with Phil ahead of the 2026-12-11 workshop. It reorders the
[build order](#proposed-build-order) above: the loopback-server removal
no longer comes first.

1. **NTK's internal server listens on 127.0.0.1 only** - done
   2026-12-01 (a31eef8). It listened on every network interface, so
   anyone on the same WiFi could reach port 9001 and socket.io 1.0. This
   removes the practical risk of the old socket.io without removing it.
2. **Dependency update pass** - Electron and the rest. Of the 76 open
   Dependabot alerts (2026-12-01) only 23 are the socket.io tree; Electron,
   undici, xmldom, qs and others make up most of the rest, so updating
   clears more than the socket.io removal would, for less work.
3. **Canvas features**, in the [canvas editing order](#canvas-editing-order)
   below - what people using NTK will actually notice. None of it up to
   zoom (including cable drawing) needs the wiring rebuild.
4. **socket.io / loopback removal** (build-order steps 1-2) - DONE in alpha.3, 2026-12-16; no further wiring rebuild needed. Originally: when it
   unlocks something: just before macros or the iPad port. With the
   server loopback-only it's no longer urgent, but still worth doing for
   simplicity - the two sync layers have caused several bugs - and as the
   base for macros and the iPad.

"socket.io is out of date" was the weakest of the reasons for the
rebuild; network exposure (fixed by 1) and complexity were the real ones.

## Canvas editing order

Set 2026-12-01: the order for the patch-editing features - pan, zoom,
multi-select, copy / paste, undo, cable drawing and macros. It refines steps 3-4 of the
build order above. Steps 1-6 here don't depend on the wiring rebuild
(build-order steps 1-2) and can come before it; only macros wait for it. (2026-12-30: all built; macros were built on the IPC transport, and no rebuild turned out to be needed.)

1. **Pan** ([infinite canvas](infinite-canvas.md), panning half). **Built 2026-12-14 (c2db9f6):** every direction, dot grid, overview button; display boxes stay put (they're the stage).
   Smallest, depends on nothing, and fixes the problem that started this:
   widgets ending up below or beside the window. It also settles canvas
   coordinates vs window coordinates, which selection rectangles, paste
   offsets and zoom all build on - get that right once, first.
2. **Duplicate, then undo.** **Undo/redo built 2026-12-14** (snapshots, noticed after each mouse-up; text fields keep their own undo); Duplicate (Cmd+D, last-clicked widget outlined) built 2026-12-14. A single-widget Duplicate (Cmd+D) builds the
   copy -> fresh ids -> paste path on the simplest case, with no selection
   needed (see [Copy and paste](multi-select.md#copy-and-paste)). Undo
   comes here, *before* multi-select, so group move, group delete and
   paste are built undoable rather than retrofitted.
   - **Approach: snapshots.** Before each *structural* edit (add, delete,
     move, paste, connect or remove a cable) keep the patch as Save writes
     it; undo reloads the previous snapshot, redo the next. Reuses the
     existing save / load path instead of an inverse for every operation.
   - **Not undoable:** value changes (turning a dial, typing a number) -
     normal for editors, and keeps the history meaningful.
   - **To check:** a reload re-opens hardware connections; acceptable,
     but test it with a board connected.
3. **[Multi-select](multi-select.md)** **Built 2026-12-14** (Shift-click, rubber band - plain drag since 2026-12-16, Space-drag pans - group drag, Delete, Cmd+D copies the group with inner cables, board copies switched off). Planned as: rubber band, shift-click, group
   move and delete. With pan's coordinates and undo in place, mostly the
   group-drag work in that plan.
4. **Copy / paste of a selection** **Built 2026-12-14:** Cmd+X/C/V/A via the system clipboard (JSON with an ntkSelection marker, done in electronApp.js); pastes beside the originals or at the view's top left if they're out of sight. - nearly free after 2 and 3:
   Duplicate's path applied to a set, plus the cables between them and the
   system clipboard.
5. **Cable drawing** - curved and styled cables. **5a built 2026-12-14:** utils/CableManager.js (moved out of untracked bower_components): Bezier through a points list, CSS classes (green .flowing while values pass, blue .related to the selection, .selected on click - Delete removes), 12px invisible hit path. 5b joints not started. Today
   `bower_components/cable-manager/CableManager.js` (114 lines) draws each
   cable as one straight SVG path (`M x,y l dx,dy`, grey, 2 px). Recommended:
   extend it rather than adopt a library - a cubic Bezier (leaving the
   outlet and reaching the inlet horizontally, as in Max / Pure Data /
   Node-RED) is a one-line change to the path, and styling becomes CSS
   classes per cable, all still in the one SVG layer that pan moves and
   zoom will scale. Ideas, in the spirit of showing what's happening:
   colour by what flows (numbers, text, trigger / next pulses), a brief
   glow or moving dashes when a value passes (makes **next** pulses
   visible), highlight on hover / selection, and a wider invisible hit
   area so a cable is easier to click and delete. Before zoom, so the new
   drawing is written zoom-aware once. Not part of the internal wiring
   rebuild - it's drawing only.
   - **5a curves and styling, then 5b joints.** Joints let a cable be
     routed around things, as Max's segmented patch cords do: click on a
     cable to add a joint, drag it to move, double-click to remove.
     Saved as an optional list of points on the cable's entry in the
     patch (`{modelWID, viewWID, map, offsets}` + `points`), so old patches
     draw as before; stored in canvas coordinates, so zoom scales them and
     copy / paste and undo carry them for free. Joints stay put when a
     widget moves; in a group drag, joints on cables inside the selection
     move with it. Build 5a's drawing around a list of points from day one
     so 5b slots in. Manual joints only - automatic routing around widgets
     is a much harder problem and not planned.
   - Alternatives looked at (2026-12-01): jsPlumb Community (MIT, Bezier /
     flowchart connectors) wants to own dragging and endpoints, clashing
     with NTK's jQuery UI dragging and ports; LeaderLine is unmaintained
     (~2020) and puts one SVG per line on the body, against pan / zoom;
     node-editor frameworks (Drawflow, Rete.js, LiteGraph) would replace
     the whole canvas.
6. **Zoom** ([canvas zoom](canvas-zoom.md), planned 2026-12-15: zoom out fits the whole patch (25%-50%), display boxes move to a separate stage layer that can be hidden; the stage layer and its toggle come first). Earlier note: ([infinite canvas](infinite-canvas.md), zoom half). The
   hardest interaction piece: cables, jQuery UI dragging and the on-canvas
   boxes (Text, Image, Knob, Button, Video) all do pixel maths a scale
   factor breaks. After selection and paste, so their maths is settled and
   converted to zoomed coordinates once. With pan in place it's less
   urgent.
6b. **[Tidy](canvas-tidy.md)** - Phil's idea 2026-12-15: Edit > Tidy Up lays the selected widgets out by signal flow on the grid. Built 2026-12-15: Tidy Up, slide animation, Edit > Align.
7. **[Macros](macro-widget.md)** - last. Needs selection (what goes in)
   and copy / paste's serialization (a macro is roughly a saved selection
   with outer ports), and leans hardest on the wiring internals, so it
   should follow the wiring rebuild rather than be built on socket.io and
   rebuilt. (Built 2026-12-17 after the socket.io removal; no further rebuild needed.)

This replaces the earlier rough priority "panning -> multi-select ->
macro"; the change is undo moving early, ahead of the group operations.

## Known technical debt (not started)

- **Bower needs replacing.** `buildScripts/setup.sh` runs `bower install`;
  Bower has been unmaintained for years. The RequireJS / AMD module
  system expects dependencies at fixed `bower_components/` paths (the
  `paths:` config in `app/scripts/main.js`), so replacing it means
  migrating those packages to npm and repointing `main.js`'s paths — a
  few Bower-only packages (e.g. the jQuery UI touch-punch fork) may need
  an npm equivalent or direct vendoring. Its own scoped project; the
  iPadOS port (step 7) is the natural fold-in point.
- **Dependabot alerts** on the GitHub repo — mostly the socket.io tree
  (resolved by step 1) plus Bower's pinned jQuery / jQuery UI versions
  (untouched by any step). `https://github.com/netlabtoolkit/ntk/security/dependabot`.
- Steps 3–4 (multi-select, Macro, infinite-canvas) likely *deepen*
  reliance on Bower-managed libraries (jQuery UI draggable,
  `bower_components/cable-manager/CableManager.js`), since that's exactly
  the code a canvas / selection feature extends.

## Done

The Apple Silicon modernization (2026-08, based on upstream `dev`, not
`master`; dropped Edison / Galileo / PhantomJS / Thingspeak) is complete
and shipped. Its historical step-by-step plan is at
`~/.claude/plans/glittery-drifting-plum.md` (outside the repo).

## Installing and board setup

- **[Mac installer and in-app board firmware update](installer-and-firmware-update.md)**
  (2026-12-01, plan only) - a signed, notarized DMG (drag NTK.app to
  Applications, CircuitPython folder beside it), and **Device > Update
  Board Firmware...**: finds the CIRCUITPY drive, identifies the board
  from `boot_out.txt`, compares versions, copies the right firmware
  without touching `settings.toml`, removes `.py` files that would shadow
  `.mpy` ones, verifies sizes. Extended 2026-12-04 into **Device > Set
  Up Board...**: also installs CircuitPython (from the board's UF2
  bootloader drive, plus TinyUF2 once on a XIAO), takes the WiFi details
  and board name, and checks the board joins WiFi and connects - from a
  new board to a working NTK device without a terminal. Builds on
  `firmware/tools/load_board.py`, ported to JavaScript (the loader itself
  dropped from support 2026-12-30, kept in `firmware/tools/reference/`). Boards with no
  USB drive (XIAO ESP32-C6) included: CircuitPython via an ESP flasher
  (esptool-js), files over the serial REPL - no Thonny. The bigger
  payoff; loading boards for a workshop is a natural first test.
  Independent of the canvas and wiring work. HIGH PRIORITY for Phil
  (2026-12-19). First piece BUILT 2026-12-19: the firmware version
  check (`utils/FirmwareCheck.js`; the board sends its build with its
  Firmata name, NTK says when it's older than `MIN_FIRMWARE` or than
  this NTK) - Set Up Board's "Update now" goes where its "How to
  update" link is.

- **[Who can use a board](board-access.md)** — a code per board, and
  **Let someone help** to let a teacher or another student in for a few
  minutes. After alpha.6 (Phil, 2026-12-28). Plan only.

## Releases

- **Next: 2.0.0-alpha.6** — the list is in [alpha-6.md](alpha-6.md)
  (Phil, 2026-12-24).
- **[Monday 2027-01-04 tests](monday-2027-01-04.md)** — what to test on
  Monday the 4th (Phil, 2026-12-31): the alpha.7 branch (pins, code pause,
  HTML cleaning, Import, Knob, one NTK at a time) and Webhook polling.
- **[Road to 2.0.0](road-to-2.0.md)** — everything left before the
  launch, phased by release (alpha.6 to rc.1), suggested 2026-12-28.
- **2.0.0-alpha.5** is mostly bugs and testing (Phil, 2026-12-24):
  what's left is at the top of
  [monday-2026-12-21.md](monday-2026-12-21.md). Grove sensors on the Pico,
  the Pico's WiFi bugs and the clock drift test moved to a later release.

- **Old downloads: preserve, then tidy the folder** — after the
  workshop (Phil, 2026-12-10). netlabtoolkit.org/downloads/ holds 17
  old zips (~900 MB) that exist nowhere else - GitHub releases start
  at v2026.2.2, no older tags: NETLabToolkit 5.3.2 / 5.3.4 mac+win
  (2015), NTK-mac-1-0, NTK-Mac-1-1 to 1-1-9 and NTK-Server-1-1 to
  1-1-8 (2015-2017). Website logs 15 Sep-10 Dec 2026: 71 downloads of
  these vs 50 of the current zips, 17 via the folder listing and 54
  with no referrer, spread across every old version (looks like
  scripts walking the listing, not people). Steps: (1) copy them all
  to GitHub releases - tag each on the matching old commit where
  package.json's history identifies it, or one "legacy" release
  holding them all - plus a local backup. (2) Keep NTK-Mac-1-1-9 on
  the site as the Arduino-over-USB option (it still works; see the
  serial-removal plans) and say so on the Download page. (3) Make the
  folder listing (index.php) show only the current zips and 1.1.9,
  linking to the GitHub releases for the rest. Phil: the NTK-Server
  zips can probably be deleted outright (no obvious use to anyone) -
  decide when doing this item, not before.

- **Anonymous launch counts** — after the workshop (Phil, 2026-12-10):
  Phil wants to know how much NTK is used, with no personal data.
  Shape agreed in chat: once per day (not per launch) NTK sends only
  its version and platform (mac/win) to a tiny PHP counter on
  netlabtoolkit.org that stores daily totals and never the IP
  address (GDPR: an IP is personal data - keep it out of the server's
  access log for that URL too). No per-install ID unless unique users
  are really needed. Opt-out, announced on first run ("NTK counts
  launches anonymously - version and Mac/Windows only. Turn it off in
  Settings."), with the setting in the toolbar's settings, and stated
  in the README and on the Download page. Scratch/test launches
  (NTK_SCRATCH_PATCH) and dev builds never send. Meanwhile GitHub's
  per-release download counts give a trend (`gh api
  repos/netlabtoolkit/ntk/releases`): 105 zips by 2026-12-10, most
  of them Phil's own.

- **DONE 2026-12-14 (#143, f15b65b)** ~~Show what's new in "UPDATE AVAILABLE"~~ — after the workshop (Phil,
  2026-12-10): the toolbar's update link (application.js compares the
  local package.json with master's on GitHub) only says an update
  exists. Clicking it should show the new version's release notes,
  from the GitHub releases API (same source as the website's
  `[ntk_release_notes]`), with a download button - and maybe every
  release between the installed one and the latest. Also worth
  comparing against the latest *release* rather than master's
  package.json, which runs ahead of the published zips between the
  version bump and the upload.

- **[Versioning for the NTK 2 launch](versioning.md)** — proposed
  2026-12-15: semantic versions from 2.0.0 at the public launch, with
  separate patch-format and board-firmware versions, and public betas
  (`2.0.0-beta.N` GitHub pre-releases) after a feature freeze.

- **[Release packaging changes](release-packaging.md)** — after the
  2026-12-11 workshop: versioned zip and folder names, Download buttons
  that follow the latest release, no version marker file, NTK.app's
  creation date, and a guard against a patch in a release.

## Website + docs

- **[Website + widget docs](website-docs.md)** — keeping the WordPress
  widget pages in sync with `docs/*.md` (docs site, push, or pull from
  GitHub), plus ideas for faster doc drafting. Parked until more docs
  are written.

## LLM help

- **[LLM help](llm-help.md)** — a Help panel where someone stuck on a
  patch asks a question and gets an answer that knows every widget
  (from `docs/*.md`) and sees their patch and its live state. Reuses
  `llmProxy.js`; Ollama needs an explicit `num_ctx` and the
  index + selected-pages route. Plan only (Phil, 2026-12-12).

## Growing NTK

- **[Features that would make NTK more popular](growing-ntk.md)** — ideas
  from a brainstorm (2026-12-24): trying it in a browser, a project
  gallery, finding the right widget, simulated outputs. Not decided.

## Blue-sky directions

- **[Grid observer](grid-observer.md)** — a live patch as a digital twin:
  code turns live values into events, an LLM reads them with the patch
  graph and says what's going on. Blue-sky version after Cities of
  Things' *The Grid 2033* and manifesto: things with perspectives that
  negotiate, people voting, an observer that makes it legible.
  Brainstorm only (2026-11-12).

- **[Touch screen UI](touch-screen-ui.md)** — a kit of widgets (button,
  slider, text, image...) to compose a touch screen interface on the
  canvas, later on a board's own screen. A long-term idea
  (Phil, 2027-01-02).

## Board firmware

- **Move to CircuitPython 11** — **deferred until 11.0.1 (the first
  point release) is out** (Phil, 2026-12-14). 11.0.0 is officially out (Phil,
  2026-12-10); issue #149. After the workshop: compile the `.mpy`
  files (standalone_interpreter, scene_script, withrottle) with
  CircuitPython 11's mpy-cross; test live and standalone on the XIAO
  S3, XIAO C6 and Pico 2 W; let the C6 use rotaryio again (drop the C6
  default in `_software_encoders_default()` - issue #11917 is fixed in
  11); make 11 the loader's default `--cp-version` and update the
  board readmes. The 10.3.1 `.mpy` files have worked on
  11.0.0-alpha.3 in limited testing.
  11.0.0's breaking changes, checked against our firmware:
  `displayio.release_displays()` is deprecated, and both
  `oled_display.py` files (XIAO and Pico 2 W) call it before setting
  up the OLED - check whether it still works or warns, switch to 11's
  replacement, and test the OLED on both boards (Pico in both I2C
  sockets). Espressif chip UIDs (`microcontroller.cpu.uid`) change
  byte order - NTK doesn't use them; the WiThrottle client id comes
  from `wifi.radio.mac_address`, but confirm a DCC-EX station still
  sees the same id. 10.x library bundles stay compatible; move `lib/`
  to the 11 bundle anyway.
  More from the 10.3.1..11.0.0 pull requests (2026-12-11), issue #156.
  To check: socket errors now report the real cause on Espressif
  (`ECONNRESET`/`EBADF` instead of `EAGAIN` or a hang), which is the
  case `send_all()`'s 5 s EAGAIN give-up works around; the Pico 2 W's
  `poll()` no longer reports a listening socket readable with no
  connection waiting; cleanup at the end of `code.py` now runs per
  object and releases board I2C; the XIAO C6 no longer drives D6/TX
  high at boot. To use: `.mpy` files run straight from flash (RAM back
  on the C6); native `foo.<arch>.mpy` with fallback; `hmac` for signing
  Push/Pull; Pico 2 W `board.I2C()`, `wifi.radio.ap_info` and an mDNS
  lock fix. The watchdog's new timeout check doesn't affect us (both
  `code.py` files set `timeout` before `mode`).

- **Arduino Nano ESP32** — support it as an NTK board (Phil,
  2026-12-20); issue #167. Same chip as the XIAO S3 (ESP32-S3, with
  16 MB flash and 8 MB PSRAM) in the classic Nano pinout, so most of the
  XIAO firmware carries over. Needs its own pin table (`pins_nano.py`),
  detected by `board.board_id` first: `pins.py`'s D3 analog probe would
  wrongly pick the XIAO S3 table on a Nano. NTK's status light is the
  **RGB LED** (Phil, 2026-12-20; active-low, and CircuitPython's own
  status LED), not the single D13 LED, which is shared with SPI SCK.
  Still to decide: which pin a new output widget defaults to (D11 is
  MOSI here, so the XIAO default can't carry over). Also to settle:
  CircuitPython has two builds (`arduino_nano_esp32s3` and
  `_inverted_statusled`), it ships with Arduino's bootloader rather than
  a UF2 drive (installing goes into Set Up Board),
  OLED and Grove move to A4/A5, and whether it shares the XIAO firmware
  folder or gets its own.

- **Board clock** — every board keeps the time with no clock chip:
  NTK sets the chip's own clock from the Mac on connect (and writes the
  PCF8563 when fitted, replacing `test_rtc.py`); standalone falls back
  to the PCF8563, then an internet time server. GroveIn's Clock reading
  then works on any board. BUILT 2026-12-19 (`board_clock.py`,
  SET_TIME_REQUEST 0x0F, internet sync every 2 hours printing the
  drift), hw-tested on the S3 and Pico 2 W without a clock chip; drift
  measurement and the PCF8563 path still to test:
  [board-clock.md](board-clock.md).

- **Give up on a WiFi network that isn't there** — after the workshop
  (Phil, 2026-12-09): when the board can't find the network named in
  settings.toml (`NTK_WIFI_SSID`), stop after 5 tries instead of
  retrying (and resetting) indefinitely. Then say so clearly: OLED
  "WiFi not found: <name>" and a distinct LED pattern, plus the console.
  Decide with Phil what happens next - just stay offline (a standalone
  patch still runs), or fall back to SoftAP so NTK can still reach the
  board. A RESET press or power-on tries again. Check the current
  behaviour first: commit 1a41c1b (2026-12-03) already stops the
  reset loop after 5 *drops* of a working connection; this is the
  never-connected case. Same for the Pico 2 W's firmware.

## Widget improvements

- **[Servo simulator](servo-simulator.md)** — a servo on screen that
  turns as the real one would, with the student's own attachment: drawn
  paper or wire, or a picture (Phil, 2026-12-24). Plan only.

- **Bigger displays** — the Display widget works with any screen a
  board can drive (128x128 OLED, color TFTs on the ESP32 family): the
  board says what screen it has, the preview draws it, lines fill what
  fits. Plan (Phil, 2026-12-19); first step BUILT - the preview is
  drawn from a screen profile, OLED only:
  [bigger-displays.md](bigger-displays.md).

- **DONE (#135, d778ee6)** ~~Saving shouldn't reload the patch~~ — after the workshop (found
  2026-12-10): a save (`saveCurrentPatch` -> nlMultiClientSync's
  `loadPatch` -> `setMaster`) sends the whole patch back to every
  window as `loadPatchFromServer`, and the window rebuilds every
  widget from it - a leftover from multi-window sync. CloudIn/CloudOut
  always load switched off (deliberate, 2026-09-24, to save broker
  quota), so every save disconnects them. Fix: on save, store the
  patch as the master and write the file, without broadcasting it
  back (keep the broadcast for Import/Clear Patch, which go through
  `loadPatchFile`). Check nothing else relies on the post-save reload
  (e.g. ids or mappings fixed up by the round trip). Server-only
  change, relaunch to test.

- **DONE (#136, 2ce5fe3)** ~~A blank min/max field shouldn't turn values into NaN~~ — after the
  workshop (found 2026-12-10): an AnalogIn's output max field was
  empty (cleared by hand somehow), `parseInt('')` in
  SignalChainFunctions' scaling made every value NaN, the AnalogIn
  showed "--" and the CloudOut it fed showed "NaN" (roundedOrText
  prints non-numbers as text). Treat a blank or non-numeric
  input/output floor or ceiling as its default (0 / 1023) in the
  shared scaling code, so it covers every widget. Maybe also put the
  default back into the field when it loses focus empty.

- **Grove sensors: firmware robustness** — after the workshop (found
  2026-12-09 on ntk-01, S3): (1) after hot-plugging a VL53L0X, the
  board's reporting loop raised errno 5 every pass and dropped every
  NTK connection a second after it opened (`update()`'s OSError is
  treated as a socket failure, and `_collect_reports` re-raises any
  OSError from an analog read too). Log where it comes from, and treat
  a failed sensor/pin read as a skipped reading, not a disconnect;
  re-init the I2C bus if it stays broken. Not reproducible on the
  second try - hot-plugging glitches the bus only sometimes. (2) A
  sensor found at boot and then unplugged keeps "reading" with no
  error (stale values, GroveIn shows ok); the board should notice
  failed reads and report the sensor gone, then find it again via the
  existing rescan. (2) DONE 2026-12-19 (0c1bb3e): a failed read drops an
  I2C sensor from the catalog so the next ask sets it up afresh, and the
  TSL2561 is switched back on after a replug (it powers up off). (3) Pico 2 W has no Grove sensors at all
  (`scan_grove_sensors` returns []): port them, and say so in its
  readme meanwhile. Look on both of the Grove shield's I2C sockets,
  I2C0 (GP9/GP8) then I2C1 (GP7/GP6), like the OLED does since
  914c20e (`_find_oled_bus` in the Pico's oled_display.py) - and
  share one bus object with the OLED when both are on the same socket
  (a second busio.I2C on pins already in use fails).
  (4) Recovery after a dropped connection is far too slow: on
  2026-12-09 a hot-plug dropped ntk-01's connection and a GroveIn took
  about 3 minutes to show readings again - NTK took 15 s to notice the
  silent connection, a second try to get the handshake, then the
  GroveIn's subscribes didn't reach the new connection for another
  minute or two (the board saw none) before recovering on its own.
  Make NTK re-subscribe every Grove widget as soon as a device's new
  connection is up, and check why the 6 s retry missed it.
  Workshop advice meanwhile: plug sensors in before powering the
  board, or press R after plugging one in.

- **More panel alignment audit** — after the workshop (Phil,
  2026-12-09): screenshot every widget's "more" panel (scratch NTK,
  light mode, 2x) and fix rows whose field, menu or checkbox doesn't
  start at the same left edge as the rows around it (shared label
  width; the rule is in CLAUDE.md's widget design principles). Report
  the list with before/after shots before fixing; retake any doc
  screenshot of a panel that changes.

- **Webhook in standalone patches** — in 2.0.0-alpha.7 (Phil,
  2027-01-01): let a board switch a smart plug (`http://`) or call
  IFTTT/Zapier (`https://`) itself; spike memory and timing on S3, C6
  and Pico 2 W first. In
  [standalone-patch-export.md](standalone-patch-export.md#Webhook-in-standalone-patches).

- **[Property inputs](property-inputs.md)** — after the workshop: each
  input gets a property menu (x, y, opacity, scale...) instead of a
  fixed job, as the HTML widget now has; Text, Image, Video and Audio
  next, through one shared module.

- **[Warn before running code from someone else's patch](patch-code-warning.md)**
  — a patch's Code and HTML widgets run as soon as it opens. Agreed that
  NTK should warn (Phil, 2026-12-23); three ways to do it, not decided.

## Other planned widgets

- **[Extract](extract-widget.md)** — takes text apart: rows like Cases',
  each picking one value (a JSON field, a number, a word) out of the
  text that arrives - one Webhook call, several weather readings (Phil,
  2026-12-31). In 2.1, after Replace Express.
- **[LLM widget](llm-widget.md)** — text prompt → LLM → text response,
  provider (Anthropic / OpenAI / Ollama / OpenAI-compatible) and model
  picked in the "more" panel.
- **[Sensor fusion](sensor-fusion.md)** — two options: a general
  "Fusion" widget (weighted sum/average/magnitude across up to 6
  inputs, for both accelerometer-axis and dissimilar-sensor fusion), and
  a separate, bigger multi-channel Gesture redesign for real
  gesture-recognition accuracy. Recommendation: build Fusion first.
- **[Cloud widgets](cloud-widgets.md)** — rewrite the existing
  Adafruit-IO-only CloudIn/CloudOut to generic, host-agnostic MQTT, and
  give them standalone on-device support like OSCIn/OSCOut — the
  feature that makes NTK a genuine IoT device authoring tool.
- **[XIAO Robot Kit, and ROS](xiao-robot-kit.md)** — drive Seeed's
  XIAO Robot Kit (S3 Plus, two H-bridge DC motors with encoders, four
  servos, IMU) from NTK: a new Motor widget, an IMU driver and the
  Plus's pins; Servo, Encoder and Grove work as is. Plus the ROS
  options (OSC/MQTT bridge now, RosIn/RosOut over rosbridge later).
  Idea only, researched 2026-12-18.
- **[Device camera widget](device-camera-widget.md)** — CameraIn: pull
  still frames from the XIAO ESP32-S3 Sense's camera over the existing
  device connection and feed them to ObjectRecog through a new `image`
  inlet. Plan only; starts with a hardware check of `espcamera`.
- **[DCC widgets](dcc-ex-widgets.md)** — control a model railway's
  command station from standalone XIAO boards (a handheld throttle
  with a rotary encoder, servo boards driving virtual turnouts,
  animation boards): DCC Station, DCC Throttle and DCC Turnout over
  WiThrottle (DCC-EX, JMRI, ...), run live in NTK while building and on
  the board once deployed; DCC Route; a new Encoder widget (built
  2026-10-27); a general Scene widget for story-like animations
  (crossing, workers - design to refine); then DCC Program
  (programming track, NTK only) over DCC-EX's native protocol.
  **Deferred until after 2.0 is fully released** (Phil, 2026-12-28);
  station spike done 2026-10-29.
- **[Scene widget](scene-widget.md)** — a short text script of cues
  (each started by play, a sensor or a time; lines inside timed from
  the cue's start) that plays a little story across four outlets, with
  an `idle:` section for how it looks when idle; same script runs in NTK
  and on the board, and a visual timeline can go on top later. Plan
  only.
- **[Decide widget](decision-widget.md)** — "System One" decision
  models through Ollama (default `tev1:4b`; Nimble for accuracy;
  TypeSafe's hosted Jev): text plus a short script of yes/no, choice
  and score questions in, a choice and confidence per question out on
  four positional outlets. An LLM can write the question script and
  test phrases from a plain request while building the patch. Spike
  done 2026-11-03: ~0.4 s per decision for 3 questions on an M4 Pro
  (not the advertised 0.1 s), better than small LLMs on judgements;
  commands with free values ("blink 12 times") suit LLM tool calling
  instead. Plan only.
- **Tone** — play a pitch on a passive buzzer or piezo on a board pin
  (Phil, 2026-12-13); issue #164. Unlike AnalogOut, which sets the duty
  cycle at a fixed 1000 Hz, Tone sets the frequency, with the duty at
  50% while playing: a pitch inlet (0-1023 mapped to a Hz range in the
  more panel), a play inlet, a beep length, and trigger / next so a
  Sequence can play a tune. Plays the same square wave through the
  computer's speakers with no board connected. Board side: a new NTK
  message (Network only) and `PWMOut(..., variable_frequency=True)`,
  in standalone patches too; each Tone takes a whole PWM timer on the
  ESP32, and on the Pico the paired pin can't do other PWM. Still to
  decide: melodies (note names / MIDI numbers) or feedback sounds,
  whether the computer stays silent once a board is connected, and
  volume (likely none: loudness is left to the hardware). Plan only.
