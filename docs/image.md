# Image

Show a picture on the screen and move, fade, scale and rotate it.

<img src="images/image-body.png" width="127" alt="The Image widget: four property inputs on the left, set to x, y, opacity and scale, showing 300 x, 150 y, 50 opacity and 200 scale in the body">

Image puts a picture on the NTK canvas: the NTK logo or a picture that comes with NTK, or any image file on your computer. Its four inlets set where the picture is, how solid it is and how big it is, so a sensor, a knob or an animation widget can move it around, fade it in and out, or make it grow.

## Contents

- [How it works](#How-it-works)
- [Inputs](#Inputs)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **The picture appears on the canvas** as soon as the widget is added. Drag the picture itself to place it; the **X** and **Y** values in the body follow.
- **Wire values into the inputs** to move it, fade it, scale it or rotate it. Each input is a **property input**: its menu in the more panel says what it sets. The body shows each input's property and current value, e.g. `300 x`.

There are no outlets: Image only shows things.

## Inputs

The four inputs start as **x**, **y**, **opacity** and **scale**, from top to bottom. Pick another property in an input's menu at the top of the more panel (**input 1** to **input 4**) to drive something else with it, e.g. two inputs on x and rotation to make a picture roll across the screen.

| Property | What the value does |
|---|---|
| x | the distance of the picture's left edge from the left of the window, in pixels |
| y | the distance of the picture's top edge from the top of the window, in pixels |
| opacity | 0 (invisible) to 100 (solid) |
| scale | the picture's width in pixels; the height follows, keeping its proportions |
| rotation | degrees clockwise, e.g. 0-360 for a full turn |

To try a property without wiring anything in, **drag its number in the body up or down**: up raises it, down lowers it, by 2 per pixel (1 for opacity), or ten times as fast with Shift held. The number is highlighted while you drag.

Values are used as they are, so set the sending widget's output range to suit: e.g. `0` and `800` for x across the screen, `0` and `100` for opacity. Hovering over an input shows its property. You can still drag the picture or type in the more panel; the next value that arrives sets the property again. Changing a menu keeps the cable: from then on the value drives the new property, and the old one stays where it was.

A patch saved before property inputs existed loads with its X, Y, opacity and Scale cables on the same inputs, set to the same properties.

## Settings in the more panel

<img src="images/image-more.png" width="192" alt="The Image more panel: the property menus for inputs 1 to 4 (x, y, opacity, scale), scale 200, rotation 45, image file ntk_logo.jpg, and the Browse button">

- **input 1** to **input 4** — what each of the four inputs sets (see **Inputs**).
- **scale** — the picture's width in pixels. 500 by default.
- **rotation** — degrees clockwise. 0 by default.
- **image file** — one of the pictures that come with NTK: `ntk_logo.jpg`, `ntk_logo.svg` or `earth_rise.jpg`.
- **Browse…** — pick an image on your computer instead (JPG, PNG, GIF, WebP, SVG or BMP). Its location is shown underneath. Typing a picture name in **image file** switches back to it.

## Notes

- **The picture has gone.** It may be off the edge of the window or under the left panel: check the X and Y values in the body, or set opacity back to 100. Dragging the picture keeps it inside the window.
- **The picture covers the widgets.** Drag it to an empty part of the canvas, or make it smaller with scale.
- **An animated GIF plays** on its own, over and over.
- A file picked with Browse is saved in the patch as a path on your computer, so a patch shared with someone else needs the file at the same place.

## Example patches

- **AnalogIn (knob) → Image** (x) — slide a picture across the screen. Set the AnalogIn's output range to the width you want it to travel.
- **AnalogIn (distance sensor) → Image** (opacity) — a picture that appears as someone comes close: output range 0-100, with **inv** on so close reads high.
- **Tween → Image** (scale) — a picture that grows and shrinks.
- **FaceTrack (x and y) → Image** (x and y)
- **Knob → Image** (rotation) — turn the knob to turn the picture: Knob output range 0-360. — a picture that follows your face around the screen.
