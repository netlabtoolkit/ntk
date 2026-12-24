# Create an NTK Widget

NTK is built to be extended. If there's something it doesn't do that you wish it did, you can make your own widget - a new box for the canvas, with its own inlets, outlets and controls, that works alongside all the others.

There are two ways to do it: describe the widget to [Claude Code](https://claude.com/claude-code) and let it do the work, or build it by hand. Either way you start from a copy of NTK's source code on your own computer.

## Contents

- [Before you start](#Before-you-start)
- [With Claude Code](#With-Claude-Code)
- [By hand](#By-hand)
- [Testing your widget](#Testing-your-widget)
- [Sharing your widget](#Sharing-your-widget)

## Before you start

You need NTK's source code and its build tools. **At the moment this works on Apple Silicon Macs only** - the build includes some macOS-only steps.

1. Install [Node.js](https://nodejs.org/) (a current LTS version) and the Xcode command line tools (`xcode-select --install`).
2. Get the code and set it up:
   ```
   git clone https://github.com/netlabtoolkit/ntk.git
   cd ntk
   npm run setup
   ```
3. Run it:
   ```
   npm run build
   npm run electron
   ```

`npm run build` is needed after **every** change - NTK runs the built copy of the code, not your edited files. It also resets the patch NTK opens with to an empty one, so save anything you want to keep first.

## With Claude Code

The repository is set up for Claude Code: its `CLAUDE.md` file, which Claude reads automatically, describes how widgets are built, NTK's design principles, and the mistakes that are easy to make. Open Claude Code in the `ntk` folder and describe the widget you want.

**Name a similar widget to start from.** NTK has over 40, and copying one with the same shape carries all the current conventions with it:

> Make a new widget called Hold, like IfThen: when its input goes past a threshold it holds 1023 on its outlet for a set time, then drops back to 0. Put the hold time in the more panel, and give it a dial so I can try it without hardware.

> Make a widget like Pulse that plays a rhythm: a list of on and off times typed into the more panel. It should have trigger and next ports.

**Say what goes in and out**, what belongs in the widget's body and what in its "more" panel, whether it takes time (then it should have trigger and next ports), and whether it uses hardware.

**Ask for the finishing touches too**: a help page for it in `docs/`, and a test run. Claude can start a test copy of NTK, add your widget to the canvas and check it works, without touching the patch you have open.

Then try it yourself, and ask for changes the same way.

## By hand

### 1. Copy a widget

Every widget is a folder in `app/scripts/views/`, holding a `.js` file (what it does) and a `template.js` (what it looks like - HTML, despite the name). Copy the folder of the widget closest to yours, or `Blank`, a minimal working example: an inlet feeding a function that produces an outlet, with a dial for testing and a "more" panel.

In the copy, rename the folder and the `.js` file, and change these in the `.js` file:

- **`typeID`** - the widget's name in saved patches. It must be unique.
- **`className`** - the CSS class on the widget, lowercase.
- **`title`** - the name shown on the widget.

### 2. Register it

Add it to `app/scripts/views/WidgetMap.js` in **three** places: its path in the list at the top (`'views/MyWidget/MyWidget'`), a parameter of the same name in the `function(...)` line, in the same position, and an entry in the list it returns (`'MyWidget': MyWidget`).

### 3. Choose its category and colour

`categories` in the `.js` file decides where it appears in the Add Widgets panel; a widget with no category doesn't appear at all. The header colour is a class on `.widgetTop` in `template.js`. Keep the two matching:

| Category | Header class |
|---|---|
| `'I/O'` | `typeIO` |
| `'network'` | `typeNetwork` |
| `'media'` | `typeMedia` |
| `'animation'` | `typeAnimation` |
| `'logic'` | `typeLogic` |
| `'UI'` | `typeUI` |
| `'AI'` | `typeAI` |

`description`, just below it, is what someone sees when they rest the pointer on your widget in the panel. Say what it's for in one short sentence, in everyday words: "Move smoothly from one value to another over a set time: fade an LED up, swing a servo over."

### 4. Inlets, outlets and what happens in between

- **`ins`** lists the inlets: `{title: 'in', to: 'in'}` sets the model field `in` when a value arrives.
- **`outs`** lists the outlets: `{title: 'out', from: 'result', to: 'out'}` sends whatever is in the field `result`.
- To work out the output, either add a function to `signalChainFunctions` (as Blank does), or set fields in `onModelChange`, which runs whenever the model changes.

### 5. The body and the more panel

Every widget's body is the same size, 94 by 110 pixels. Put the controls people use every time in the body, and settings in the **more** panel (`.widgetBottom .content` in `template.js`) - don't make the body bigger. End the more panel with a help link:

```html
<a class="widgetHelpLink" href="https://www.netlabtoolkit.org/documentation/widgets/mywidget/" target="_blank">Widget help</a>
```

### 6. Styles

Add your CSS either in a `styles.scss` file in the widget's folder (it's built automatically), or in `app/styles/Widget.scss` under a `.mywidget { }` block named after your `className`.

### 7. Trigger and next, if it takes time

If your widget does something that takes time - plays, moves, waits, speaks - give it [trigger and next](https://www.netlabtoolkit.org/chaining-widgets/) ports, so it can be chained with others. `Pulse` is a good one to copy from.

- Add `header: true` to one inlet and one outlet: `{title: 'trigger', to: 'inTrigger', header: true}` and `{title: 'next', from: 'done', to: 'out2', header: true}`.
- In `template.js`, the body lists `widget:bodyIns` and `widget:bodyOuts` instead of `widget:ins` and `widget:outs`, and the two header ports are written out above `.widgetTop` (see Pulse's template).
- **trigger** acts when the value rises past the threshold (512 by default) - on the rise only, not while it stays high.
- **next** goes to 1023 for 200 ms, then back to 0, when the widget has finished.
- Light the header while it runs: `rv-class-ctlrunning="widget:yourRunningField"` on `.widgetTop`, and flash next with `rv-class-ctlflash="widget:done"`.

### 8. Make it show what's happening, testable without hardware, and expert by default

Three principles every NTK widget follows (all of them are in [Design Principles](design-principles.md)):

- **Show what's happening.** If something changes inside the widget - it's waiting, recording, running - make it visible. A change people can't see looks like a widget that's broken.
- **Let people try it without hardware.** Where it makes sense, give the widget a control to simulate its input - a dial, a button - so a whole patch can be built and tested before anything is plugged in.
- **Build in the expertise.** Let the widget do what a novice wouldn't know they need: good defaults and quiet corrections, such as AnalogOut's gamma correction so an LED dims evenly, or Tween's ease-in-out curve. Keep each of these visible and changeable in the more panel.

### 9. Avoid the common mistakes

The "Rivets/Backbone widget gotchas" section of [`CLAUDE.md`](../CLAUDE.md) lists the ones that have caught us, with what happened. The ones that matter most:

- Values from text fields are **strings** - `parseFloat` them before doing arithmetic.
- When `onModelChange` sets the model, it runs again with the **same** changes. Act on a value that differs from the last one you handled, or on a rise, not just on "this field changed".
- Register your own `rivets.binders` **before** calling the base `onRender`.
- A loaded patch's settings arrive **after** the widget is drawn, so anything you update by hand must also update when the model changes.

### 10. Write its help page

Add `docs/mywidget.md` - what the widget is for, its body and more panel, and an example or two. The pages already in `docs/` show the format; screenshots go in `docs/images/`.

### 11. Running on the board (optional)

Patches can run on a board by themselves, without NTK connected. A widget only works there if it's also written in CircuitPython, in `firmware/common/standalone_interpreter.py`, and listed in `app/scripts/utils/StandaloneCompatibility.js`. This is a bigger job - see [`plans/standalone-patch-export.md`](../plans/standalone-patch-export.md) - and most widgets don't need it.

## Testing your widget

1. `npm run build`, then `npm run electron` (or quit NTK and start it again).
2. Add your widget from the Add Widgets panel, wire it up, and try it - including with its own test controls, before connecting any hardware.
3. Save a patch with it, reopen the patch, and check its settings came back.
4. If something doesn't work, **View > Toggle Developer Tools** shows NTK's console and any errors.

## Sharing your widget

Fork [netlabtoolkit/ntk](https://github.com/netlabtoolkit/ntk) on GitHub, add your widget there, and open a pull request - with its help page, so others can use it.
