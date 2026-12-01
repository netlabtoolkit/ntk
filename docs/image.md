# Image

Show a picture on the screen and move, fade and scale it.

<img src="images/image-body.png" width="127" alt="The Image widget: four inlets on the left, and the values X 600, Y 420, Opacity 100 and Scale 300 in the body">

Image puts a picture on the NTK canvas: the NTK logo or a picture that comes with NTK, or any image file on your computer. Its four inlets set where the picture is, how solid it is and how big it is, so a sensor, a knob or an animation widget can move it around, fade it in and out, or make it grow.

## Contents

- [How it works](#How-it-works)
- [Inlets](#Inlets)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Notes](#Notes)
- [Example patches](#Example-patches)

## How it works

- **The picture appears on the canvas** as soon as the widget is added. Drag the picture itself to place it; the **X** and **Y** values in the body follow.
- **Wire values into the inlets** to move it, fade it or scale it. The body shows the current values.

There are no outlets: Image only shows things.

## Inlets

From top to bottom:

- **X** — the distance of the picture's left edge from the left of the window, in pixels.
- **Y** — the distance of the picture's top edge from the top of the window, in pixels.
- **Opacity** — 0 (invisible) to 100 (solid). Values from widgets that send 0-1023 should be scaled to 0-100 first, by setting that widget's output range.
- **Scale** — the picture's width in pixels. The height follows, keeping its proportions.

X and Y are pixels, so set the sending widget's output range to the part of the screen the picture should move across, e.g. `0` and `800`.

## Settings in the more panel

<img src="images/image-more.png" width="192" alt="The Image more panel: scale (px wide) 300, image file ntk_logo.jpg, and the Browse button">

- **scale (px wide)** — the picture's width, the same as the Scale inlet. 500 by default.
- **image file** — one of the pictures that come with NTK: `ntk_logo.jpg`, `ntk_logo.svg` or `earth_rise.jpg`.
- **Browse…** — pick an image on your computer instead (JPG, PNG, GIF, WebP, SVG or BMP). Its location is shown underneath. Typing a picture name in **image file** switches back to it.

## Notes

- **The picture has gone.** It may be off the edge of the window or under the left panel: check the X and Y values in the body, or set Opacity back to 100. Dragging the picture keeps it inside the window.
- **The picture covers the widgets.** Drag it to an empty part of the canvas, or make it smaller with Scale.
- **An animated GIF plays** on its own, over and over.
- A file picked with Browse is saved in the patch as a path on your computer, so a patch shared with someone else needs the file at the same place.

## Example patches

- **AnalogIn (knob) → Image** (X) — slide a picture across the screen. Set the AnalogIn's output range to the width you want it to travel.
- **AnalogIn (distance sensor) → Image** (Opacity) — a picture that appears as someone comes close: output range 0-100, with **inv** on so close reads high.
- **Tween → Image** (Scale) — a picture that grows and shrinks.
- **FaceTrack (x and y) → Image** (X and Y) — a picture that follows your face around the screen.
