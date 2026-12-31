# NTK (NetLab Toolkit) - notes for Claude

## Widget design principles

All of NTK's design principles - mission, widgets, interface, boards,
help pages - are gathered in `docs/design-principles.md`; keep it in
step with the list below.

- All widgets' main bodies are the same fixed size (94x110px, see the
  "Widget CSS layout" section below). Keep the most-used controls in the
  main body; put configuration/tuning controls in the "more" panel
  (`.widgetBottom .content`, toggled by the "more" tab) instead of trying
  to widen or grow the main body to fit everything.
- The interface should actively inform the user what's happening, not
  just accept input silently - e.g. Gesture's recognition meter/percent
  readout while capturing, IfThen's blink during a pending wait state,
  a record button's flashing while actively recording. If a state change
  isn't visible, users read it as broken even when it's working correctly.
- As much as possible, the user should be able to test a widget without
  any hardware connected. Where practical, let them simulate the hardware
  by interacting with the widget directly, not just by wiring another
  widget's output into it - e.g. Knob/AnalogOut's in-widget dial,
  Gesture's dial for recording/testing without physical hardware
  attached, SpeechOut's speak button. This lets someone build and verify
  a patch's logic entirely before any hardware is connected.

- Build expertise into the widgets, so they do what a novice
  wouldn't know they need (Phil, 2026-12-18). Good defaults and
  quiet corrections carry knowledge the user doesn't have to learn
  first - e.g. AnalogOut's gamma correction on by default (an LED
  looks evenly dimmed), Tween starting on an
  ease-in-out curve and returning in proportional time, new outputs
  defaulting to the board's own LED (D11). Keep the expert choice
  visible and changeable in the "more" panel, never hidden.

- In the "more" panel, left-align the controls in a column: give the
  labels on consecutive rows one shared width so every field, menu and
  checkbox starts at the same left edge (Phil, 2026-12-09 - e.g. the
  HTML widget's "in 1 class" / "property" rows). Don't let a longer
  label or an extra word push one row's field further right.

- **Adding a widget:** follow `docs/create-a-widget.md` (WidgetMap's
  three entries, category + matching header class, help link,
  trigger/next ports for anything that takes time, a `docs/` page).
  Start from the existing widget closest in shape, not only `Blank`.

## Build & run

- `npm run build` compiles SCSS and bundles/checks JS. It's normal for this
  to print many `toTransport skipping ... Unexpected token <` lines for
  every `*/template.js` file (they're HTML, not JS - a doc-comment scanner
  chokes on them) and Sass `@import` deprecation warnings. Neither is a
  real error; only treat it as broken if `SCSS files built` is missing or
  there's an actual JS syntax error in a file you touched.
- **`npm run build` overwrites `server/currentPatch.ntk` with the empty
  patch template every time it runs** (`cp ./server/emptyPatch.ntk
  ./server/currentPatch.ntk`, part of the `build` npm script), and
  `npm run electron` (dev mode) reads/writes that exact file - not the
  packaged app's `userData` path (see `getPatchPath()` in
  `nlMultiClientSync.js`, which branches on whether `__dirname` matches
  the raw source tree). If the user has a patch open and asks for a
  code change, rebuilding for that fix silently destroys their current
  patch on next launch. Back up `server/currentPatch.ntk` (or copy it
  from Electron's userData `currentPatch.ntk`, if a packaged run saved
  one more recently) before rebuilding if there's any real patch in it,
  and restore it after.
- Run the app with `npm run electron > /tmp/some.log 2>&1 & disown`, then
  grep the log for `error`/`exception`. The Express server logs every GET
  request (including 404s), so a widget's `.js`/`template.js` failing to
  load is visible directly in that log without opening DevTools.
- **Automated / test launches: set `NTK_SCRATCH_PATCH`** to a scratch
  file, e.g. `NTK_SCRATCH_PATCH=/tmp/x.ntk npm run electron --
  --remote-debugging-port=9333`. Add `NTK_PORT=9002` so it runs beside
  the user's NTK on its own port (2026-12-16). NTK then loads and saves that file
  instead of `server/currentPatch.ntk`, and quits without the "Save
  changes?" prompt - so a test run never touches the user's patch or
  pops a dialog on their screen. Its window is titled "NTK – TEST RUN
  (Claude)" with an orange border and bottom strip, so it isn't
  mistaken for the user's own NTK; still tell the user before
  launching one and when it's closed. **Check first that the user's
  NTK isn't running** (`pgrep -fl "electron ./server"`): a second NTK
  can't get port 9001, and its window then loads from the *running*
  NTK's server and edits the user's open patch (it happened
  2026-11-05). A test launch now quits when port 9001 is taken
  (`nlWebServer.js`), but don't rely on that alone. Drive it over the DevTools protocol
  (`Runtime.evaluate`; add widgets with
  `window.app.vent.trigger('ToolBar:addWidget', 'TypeID')`). After a
  rebuild, reload with the cache bypassed (`Network.clearBrowserCache`
  + `Page.reload {ignoreCache: true}`): Chromium has served stale
  `main.css` / widget JS from its cache after a rebuild and relaunch.
- **View > Toggle Developer Tools** (`Cmd+Option+I`) is wired up in the
  app menu (`server/electronApp.js`) - use it to read the real console/
  inspector instead of the `fetch('/DEBUG?...')`-to-server-log relay trick.
- **`npm run build` also bundles `app/scripts`/`app/styles` into
  `server/dist`, and `server/dist` is what actually gets served** (in
  both `npm run electron` and packaged builds). A live edit to a file
  under `app/` only reaches the running app via a browser
  reload/restart if `server/dist` has no matching file yet (e.g. a
  brand-new worktree, or a file `npm run build` hasn't touched since
  it was created); once a build has run, its `server/dist` snapshot
  shadows any further edits to the `app/` source until the *next*
  `npm run build`. Symptom: an edit that should be a plain JS/CSS
  change with no rebuild needed appears to silently not take effect
  even after a full reload - confirmed the fix really was live by
  diffing `server/dist/scripts/<file>.js` against the source, not by
  assuming a reload is enough. `server/dist` is gitignored, so this
  never shows up in `git diff` either.

## Rivets/Backbone widget gotchas

- Custom `rivets.binders.*`/`rivets.formatters.*` used by a widget's own
  template **must be registered before** calling
  `WidgetView.prototype.onRender.call(this)`. That base call is what
  performs rivets' actual bind pass, resolving each `rv-*` binder at that
  moment - registering after it means the binding is silently never wired
  up (plain `rv-text` bindings still work since those are framework
  builtins, but a custom binder's routine is just never invoked).
- Prefer declarative `rv-class-<name>="widget:someBooleanField"` bindings
  for state-driven UI (colors, active/pending states) over imperative
  `this.$(...).css(...)` calls driven from a manual `onModelChange`
  listener. The declarative form is far easier to verify and doesn't
  depend on getting listener/event ordering right.
- `<input>` values bound via `rv-value` are always strings. `+` on a
  string silently does concatenation, not addition (e.g.
  `Date.now() + model.get('someMsField')` produces a garbage timestamp if
  that field came from a text input). `parseInt`/`parseFloat` at the
  point of arithmetic use.
- **An `onModelChange` handler that sets the model runs again with the
  same `changedAttributes()`.** Backbone 1.1.2 doesn't clear `changed`
  during a nested `set()`, and re-fires `'change'` until nothing new is
  set - so an inlet listed as changed is seen once per nested set.
  Anything that *adds* (a step, a count) instead of setting a value
  repeats: DCC Throttle's `step` inlet took one +1 straight to the 126
  cap (2026-10-30). Act on an inlet only when its value differs from
  the last one handled (or on an edge), not merely because it appears
  in `changedAttributes()`.
- A widget's own `initialize()` calling `this.model.set(defaults)`
  fires `onModelChange` synchronously (bound by the base class's
  `initialize`, which already ran). Any internal instance state that
  `onModelChange`/its callees reference must be initialized *before* that
  `.set(defaults)` call, or it throws on construction.
- **A module's own `define(['application'], function(app) {...})`
  dependency on the app singleton can resolve to `undefined` forever**,
  silently, if that module sits anywhere in `application.js`'s own
  transitive dependency chain (it usually does - most controllers get
  pulled in by `modules/Patcher`, which `application.js` itself
  requires). RequireJS resolves a circular dependency by handing back
  whatever the target module has exported *so far*; if `application.js`
  hasn't reached its own `return App` yet, that's `undefined` - and
  since the factory function only runs once, the module's `app`
  parameter stays `undefined` for the module's entire lifetime even
  though `window.app` gets set correctly moments later (`application.js`
  does `window.app = App` right away, before its own dependencies even
  finish loading). Every other view already sidesteps this by reading
  `window.app.Patcher.Controller...` at call time instead of the
  AMD-injected reference - do the same in any new controller, don't
  rely on the `app`/`Backbone.Marionette.Application` value a
  `define(['application'], ...)` factory receives. Root-caused
  2026-09-21 via a socket.io "parser decode error": an exception thrown
  reading `.Patcher` off that `undefined` inside a socket event
  handler's synchronous emit chain got caught by
  `Transport.prototype.onData`'s try/catch (which wraps the *entire*
  packet-decode-and-dispatch chain, not just JSON parsing) and
  misreported as a transport-level decode failure, forcing a full
  reconnect/page-reload - nothing in that error pointed at the real
  cause without patching the vendored `socket.io-client` to log the
  actual exception.

- **A widget is rendered before a loaded patch's saved attributes reach its
  model.** `PatchLoader.loadJSON` calls the widget's `addFunction` (which
  renders it - Marionette's `addView` renders on add) and only afterward
  calls `newWidget.setFromModel(widgets[i])` to apply the saved JSON onto
  the model. Any imperative (non-Rivets) DOM sync that only runs off a
  `widgetEvents` DOM `'change'` handler - not a Backbone model `'change'`
  listener - will use the widget's `initialize()` hardcoded defaults at
  render time and never re-run when `setFromModel` sets the real saved
  value moments later, even though the model attribute itself ends up
  correct. Symptom: a setting that's plainly present in the exported/saved
  JSON still shows its default in the UI after reloading the patch - looks
  exactly like "this doesn't save." Root-caused 2026-09-30 in Text.js's
  on-canvas display box: `updateDisplay()`/`applyFontStyles()` (which push
  `displayWidth`/`displayHeight`/font fields onto the detached box) were
  only wired to their "more panel" inputs' own `change` events; fixed by
  also calling them from `onModelChange` (already bound to the model) when
  those fields change. Any widget with DOM state driven off `widgetEvents`
  rather than a declarative `rv-*` binding is a candidate for the same bug.

## Widget CSS layout

- **A per-widget `styles.scss` (e.g. `views/SomeWidget/styles.scss`) IS
  built** - `app/styles/main.scss` doesn't import it, but
  `buildScripts/buildSCSS.sh` (run by `npm run build`) compiles every
  `*.scss` under `app/scripts/` on its own and appends the result to
  `server/dist/styles/main.css`, after everything from `Widget.scss`.
  This note used to say the opposite ("never actually loaded");
  corrected 2026-10-05 after AnalogIn/DigitalIn's own `styles.scss`
  turned out to be the live source of a too-wide pin field. Two
  consequences: when a widget's styling doesn't match what `Widget.scss`
  says, check for a `styles.scss` next to it (29 widgets have one); and
  because each file is compiled standalone, it can't use variables or
  mixins from the shared files, and at equal specificity it wins over
  `Widget.scss` by coming later. New widget rules can go in either
  place - most recent widgets keep theirs in `Widget.scss` under a
  `.yourwidgetclassname { }` block.
- Every widget's `.widgetBody` gets a hardcoded 94x110px box by default
  (`app/styles/Widget.scss`), with `.widgetBodyLeft`/`.widgetBodyRight`
  floated left/right inside it.
- **Don't widen `.widgetBody`'s own declared width** to fit extra content
  - that pushes `.widgetRight` (the outlet nub column) further right,
    since sibling layout depends on the declared box width, not the
    visually-overflowed content. IfThen/Splitter's wider `.outletValue`
    (64px, see the global rule in `Widget.scss`) is allowed to overflow
    its narrower floated column instead; follow that pattern rather than
    growing `.widgetBody`.
- If a widget's content is taller than 110px, `.widgetBody { height:
  auto; min-height: 110px; }` needs its own clearfix
  (`&:after { content:''; display:table; clear:both; }`) - `height:auto`
  alone does not make a container account for floated children's height.

## Releasing

Do every step, in order (alpha.6 missed the master merge, 2026-12-30). Remote is `upstream`; versions are semantic (`plans/versioning.md`); alphas are published as the latest release.

1. Bump `package.json`'s version on dev and commit ("NTK X").
2. If the board side changed in a way older firmware can't handle, set `MIN_FIRMWARE` in `app/scripts/utils/FirmwareCheck.js` to X.
3. Back up `server/currentPatch.ntk` (packaging refuses anything but the empty patch), then `npm run package` (Mac dmg, signed and notarized) and `node buildScripts/packageElectron.js --platform=win32 --arch=x64`; restore the patch.
4. Verify: `spctl -a -t open --context context:primary-signature -v` on the dmg; the packaged `CircuitPython/` folders hold `.mpy` files (no `.py` beside them) and a `code.py` stamped "X (packaged DATE)".
5. **Stamp the repo firmware**: copy the packaged `code.py` files over `firmware/xiao-esp32-circuitpython-firmata/code.py` and `firmware/pico2w-circuitpython-firmata/code.py` (diff first: only the stamp lines differ) and commit on dev ("Firmware: stamp code.py with the X release").
6. **Merge dev into master**: `git checkout master && git merge --no-ff dev -m "Merge dev into master for vX" && git checkout dev`.
7. Annotated tag `git tag -a vX <bump commit> -m "NTK X"`; push dev, master and the tag to `upstream`.
8. `gh release create vX <dmg> <win zip> --title "NTK X" --notes-file <notes> --latest --verify-tag`. **To release at a set time:** add `--draft`, set `gh variable set PUBLISH_TAG --body vX` and the cron in `.github/workflows/publish-draft.yml` (UTC; on master), and the Action publishes it; drafts are invisible to the website and the update check until then (only the dmg and the Windows zip). Notes: link every widget named to `https://www.netlabtoolkit.org/documentation/widgets/<slug>/` (curl each link first), and one "Board firmware" line (unchanged since Y, or update the whole folder). Then check the website's `/download/?ntk_get=mac` and `?ntk_get=win` serve the new files.

## Packaged app specifics

- `getPatchPath()`-style save paths must resolve via
  `require('electron').app.getPath('userData')` when running packaged
  (detect via `process.versions.electron`) - a path relative to the app
  bundle resolves inside the read-only `app.asar` archive and silently
  fails to save.
- `npm run package` (`buildScripts/packageElectron.js`) signs and
  notarizes the macOS build with the "Developer ID Application: Commotion
  New Media, Inc (2E2K9GSX37)" identity, using
  `buildScripts/entitlements.mac.plist` (needed for hardened runtime plus
  loading `@serialport/bindings`' unsigned native `.node` binary) and
  notarization credentials stored under the `NTK-notarize` keychain
  profile (`xcrun notarytool store-credentials NTK-notarize ...` - see
  the comment block at the top of that script). Both steps degrade
  gracefully (warn + skip) if the identity/profile aren't present on the
  machine, so it's still safe to run on a machine that only needs an
  unsigned dev build; `--no-sign`/`--no-notarize` force that.
- **Cross-platform / serial-free builds.** `packageElectron.js` takes
  `--platform` / `--arch` (default `darwin` / `arm64`) and `--no-serial`.
  `--no-serial` (also forced automatically for any non-`darwin` target,
  since `@serialport/bindings`' native binary can't be cross-compiled
  here) runs an `afterCopy` hook that deletes the real serialport
  packages from the bundle, drops in an inert stub (johnny-five / firmata
  only `require("serialport")` lazily, and never on the WiFi path), and
  rewrites the bundled `dist/scripts/buildConfig.js` to `serial: false` -
  which makes the client hide the "Serial" device option and default new
  hardware widgets to Network (see `app/scripts/buildConfig.js`,
  `application.js`, `WidgetMulti.js`, `ToolBar.js`). Result is a pure-JS
  bundle with no `.node` files. `npm run package:win` builds
  `NTK-win32-x64.zip` from macOS (unsigned - no Windows Authenticode cert
  set up, so first-run SmartScreen prompt). `@electron/packager` v20 uses
  pure-JS `resedit` for the `.exe` icon/metadata, so no wine needed; it
  does require `win32metadata.CompanyName` in the packager opts since
  `server/package.json` has no `author`. **Built and tested** (Phil, 2026-12-08; Windows
  10 on VMware Fusion and Windows 11 on Parallels both ran it fine,
  2026-11-24). `NTK.exe` doesn't run from a
  network drive (which includes a Parallels shared Mac folder): unzip it
  to a local folder on the Windows side.
- **`@electron/osx-sign`'s top-level `osxSign.entitlements` and
  `osxSign.hardenedRuntime` options are silently ignored** - its per-file
  codesign pass (`sign.js`) only reads whatever `osxSign.optionsForFile()`
  returns, falling back to Electron's stock default entitlements
  otherwise. Verified by inspecting the signed app with `codesign -d
  --entitlements :-`: the plain top-level fields produced an app signed
  with the *default* entitlements plist, with the custom one silently
  dropped. Entitlements customization must go through
  `osxSign.optionsForFile: () => ({ entitlements: ..., hardenedRuntime:
  true })` instead.
