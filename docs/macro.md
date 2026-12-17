# Macro

Put a group of widgets inside one widget, so a patch stays readable and a part you've built once can be used again.

<img src="images/macro-patch.png" width="762" alt="A patch with a macro: a Knob named Sensor wired into a macro named Light, whose dashed outline and blue title bar mark it as a macro. The macro has one inlet, light, and two outlets, level and dark, wired into two Watch widgets showing 300 and 0. Its body shows a small map of the five widgets inside and the words MACRO, 5 inside, double-click to open">

A macro looks and works like any other widget: cables go into its inlets and come out of its outlets. Inside, it holds ordinary widgets and the cables between them. A **Macro In** inside is one of its inlets, and a **Macro Out** is one of its outlets.

## Contents

- [Making a macro](#Making-a-macro)
- [The macro widget](#The-macro-widget)
- [Going inside](#Going-inside)
- [Macro In and Macro Out](#Macro-In-and-Macro-Out)
- [Trigger and next](#Trigger-and-next)
- [Unpacking a macro](#Unpacking-a-macro)
- [Copying and sharing macros](#Copying-and-sharing-macros)
- [Macros on the board](#Macros-on-the-board)
- [Shortcuts](#Shortcuts)
- [Notes](#Notes)

## Making a macro

1. Select the widgets to put inside - drag a box around them, or Shift-click each one.
2. Choose **Edit > Make Macro** (Shift+Cmd+M).

The widgets move inside a new macro, which takes their place on the canvas. The cables between them stay as they were. Each cable that crossed the edge of the selection still works: it now runs into or out of the macro, through a Macro In or Macro Out that Make Macro adds inside.

- A widget outside that feeds several widgets inside becomes one inlet.
- An outlet inside that feeds widgets outside becomes one outlet.
- Hardware widgets keep their pins.

Make Macro is one undo step, so Cmd+Z puts everything back.

Double-click the macro's title bar to name it, as with any widget.

## The macro widget

<img src="images/macro-body.png" width="216" alt="The macro widget named Light: a dashed outline, the inlet light on the left and the outlets level and dark on the right, a map of the widgets inside with the cables between them, and the words MACRO, 5 inside, double-click to open">

- **The dashed outline** and the word **MACRO** tell a macro apart from other widgets, whatever it's named.
- **Inlets and outlets** are named after the Macro Ins and Macro Outs inside.
- **The map** shows what's inside: a box for each widget and a line for each cable between them. Outlined boxes are the Macro Ins and Outs, and a dashed box is a macro inside this one.
- **The count** is the number of widgets inside, Macro Ins and Outs included.

## Going inside

Double-click a macro's body to go inside it. The canvas then shows only what's in that macro, and a bar at the top shows where you are.

<img src="images/macro-inside.png" width="720" alt="Inside the macro named Light: a bar at the top with Back to Patch, Unpack, and the path Patch › Light. Below, a Macro In named light (macro inlet 1) wired into a Process named Level, which is wired into a Macro Out named level (macro outlet 1) and into an IfThen named Dark, wired into a Macro Out named dark (macro outlet 2)">

- **‹ Back to Patch** (or Esc, with nothing selected) goes back out one level.
- **Unpack** takes everything out of this macro - see [Unpacking a macro](#Unpacking-a-macro).
- **The path** (Patch › Light) shows each macro you're inside. Click a name to go straight to that level.

Inside a macro, you edit as you do anywhere else: add widgets, wire them, select, copy, paste and undo. Values keep flowing while you're inside, and widgets outside keep running while you can't see them.

A macro can hold other macros. Select widgets inside a macro and choose Make Macro again to nest them.

## Macro In and Macro Out

<img src="images/macroin-more.png" width="294" alt="A Macro In named light, showing macro inlet 1 and a dial at 300, with its more panel open: the trigger checkbox and the hint One inlet of the macro this is in. Double-click the title to name the inlet; its place top to bottom sets the order">

Inside a macro, each **Macro In** is one of the macro's inlets, and each **Macro Out** is one of its outlets. Add more from the Logic group of the Add Widgets panel to give the macro more ports.

- **The name** - double-click a Macro In's or Macro Out's title to name it. The macro's port outside takes the same name.
- **The order** - the macro's ports go top to bottom in the same order as the Macro Ins and Macro Outs inside. Drag one higher or lower to move its port. The body shows the port's number: macro inlet 1, macro outlet 2.
- **The value** - a Macro In shows the value coming in, and a Macro Out the value going out.
- **The dial** - a Macro In has a dial, so you can test what's inside the macro with nothing wired into it from outside. Turn it and watch the values flow.

Removing a Macro In or Macro Out removes its port from the macro, and the cable to that port outside.

## Trigger and next

A macro can have **trigger** and **next** ports on its title bar, like Tween, Pulse and the other widgets that take time. See [Chaining Widgets - Trigger and Next](https://www.netlabtoolkit.org/chaining-widgets/).

- **trigger** - tick **trigger** in a Macro In's more panel. That Macro In becomes the small ▸ port on the left of the macro's title bar. Wire it inside to the trigger of the first step.
- **next** - tick **next** in a Macro Out's more panel. That Macro Out becomes the ▸ port on the right of the title bar. Wire the last step's next into it.

When Make Macro splits a cable going into a trigger, or coming out of a next, it ticks these for you.

## Unpacking a macro

**Edit > Unpack Macro** (Shift+Cmd+U), or **Unpack** in the bar inside a macro, is the reverse of Make Macro. Everything inside comes out where the macro was, each cable through a Macro In or Macro Out is joined back into one, and the macro, its Macro Ins and its Macro Outs are removed. Macros that were inside it stay macros.

Unpack is one undo step.

## Copying and sharing macros

- **Copy, paste and Duplicate** copy a macro with everything inside it, nested macros included. Each copy is separate: changing one doesn't change the others.
- **File > Export Macro…** saves the selected macro as a .ntkmacro file, to use in another patch or to share.
- **File > Import Macro…** adds a .ntkmacro file to the patch at the level you're on.
- **File > Open Example > Macros** has ready-made macros to start from: Smooth, Fade and Blink.

## Macros on the board

A patch with macros runs on the board by itself, like any other patch - see [Standalone Patch Export](https://www.netlabtoolkit.org/documentation/standalone-patch-export/). The board doesn't know about macros, so **Push** and **Export** first turn each macro back into its widgets:

- Each cable into a macro, through what's inside and out again, becomes one plain cable.
- The Macro, Macro In and Macro Out widgets are left out.

Your patch in NTK is not changed. Only the widgets inside a macro need to work on the board: the macro itself always does.

**Pull** brings back the patch as the board has it, so macros come back as their widgets, without the macros. A file saved with **Export** holds both: the board reads the plain version, and **Import** in NTK reads the patch with its macros.

## Shortcuts

| Shortcut | What it does |
|---|---|
| Shift+Cmd+M | Make Macro from the selected widgets |
| Shift+Cmd+U | Unpack the selected macro, or the one you're inside |
| Double-click a macro | Go inside |
| Esc | Go back out one level, with nothing selected |

## Notes

- A Macro In or Macro Out at the top level of a patch, not inside any macro, passes its value straight through.
- When a macro has no cable into one of its inlets, the dial on that Macro In stays where you left it in NTK. On the board, that inlet is left without a value: wire something into it, or use a widget inside that has the value you need.
- A cable's color shows what it carries: while values flow, it turns green for numbers and orange for text, and trigger and next cables are violet. Right-click a cable and choose **Show Value** to see the last value that went through it. This works for cables into and out of macros too.
