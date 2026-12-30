# HTML

Put your own HTML and CSS on the screen, and let up to four inputs change its parts - bars that grow, labels that change, blocks that move or fade.

<img src="images/html-body.png" width="135" alt="The HTML widget: four inputs, each row showing its value and the class it sets - 120 .elementa, 70 .elementb, 100 .elementa, 60 .elementb">

## Contents

- [How it works](#How-it-works)
- [The inputs](#The-inputs)
- [Properties](#Properties)
- [The HTML and CSS boxes](#The-HTML-and-CSS-boxes)
- [Styling other widgets](#Styling-other-widgets)
- [Example a two bar display](#Example-a-two-bar-display)
- [Tips](#Tips)

## How it works

The HTML widget shows a piece of web page on the canvas: whatever you write in its **HTML** box, styled by its **CSS** box. Each of its four inputs picks some elements by their **class** and sets one **property** of them - their width, position, opacity, colour or text - to the value coming in.

<img src="images/html-display.png" width="170" alt="The HTML widget's display with the default HTML: a green bar labelled temp, 120 pixels wide, and a narrower blue bar labelled humidity">

- **Drag the display** to put it anywhere on the canvas.
- **Wire values** into the inputs on the left. Each row of the widget shows the class that input sets and its latest value.
- **Open "more"** to choose each input's class and property, and to edit the HTML and CSS.

A new HTML widget starts with a two-bar display: a green `temp` bar and a blue `humidity` bar. Inputs 1 and 2 set their widths, inputs 3 and 4 their opacity. Wire two sensors or Knobs into inputs 1 and 2 and the bars follow them.

## The inputs

<img src="images/html-more.png" width="215" alt="The HTML more panel: in 1 to in 4, each with a class (elementa, elementb, elementa, elementb) and a property (width, width, opacity, opacity), then the HTML box and the CSS box">

Each input has two settings in the more panel:

- **class** - which elements it changes: every element in the HTML with that class, e.g. `elementa` changes `<div class='elementa'>`. Type the class name without the dot.
- **property** - what it changes about them (below).

Several inputs can set different properties of the same class: in the default display, input 1 sets `elementa`'s width and input 3 its opacity.

To try an input without wiring anything in, **drag its number in the body up or down**: by 2 per pixel (1 for opacity), or ten times as fast with Shift held. The number is highlighted while you drag. Inputs set to bgcolor, text or html have no number to drag.

An input acts when its value changes, so after loading a patch the elements look as the HTML and CSS describe until the first value arrives.

## Properties

| Property | What the value does |
|---|---|
| **width** | width in pixels |
| **height** | height in pixels |
| **scale** | width and height, both in pixels - for a square or circle that grows |
| **x** | moves the element right by that many pixels from where it sits in the HTML (negative moves left) |
| **y** | moves the element down by that many pixels (negative moves up) |
| **opacity** | 0 (invisible) to 100 (solid), like other widgets' opacity |
| **bgcolor** | background colour: a CSS colour such as `red`, `#ff8800` or `rgb(0,128,255)` - wire in a Text widget or an IfThen that sends colour names |
| **text** | replaces the element's text with the value - a number, or words from SpeechIn, an LLM or a Text widget |
| **html** | replaces the element's contents with the value as HTML, e.g. `<b>hot</b>` |

To move or fade the **whole** display, use the class `displayhtml`: it's the class of the span your HTML sits in.

## The HTML and CSS boxes

- **HTML** - the elements to show. Give each part you want to control a class: `<div class='needle'>`.
- **CSS** - how they look: colours, sizes, fonts, borders. `.needle { background-color: red; height: 10px; }`.

Both boxes are in a monospace font, and both can be made bigger: drag the corner at the bottom right. The more panel widens with them.

Editing the HTML rebuilds the display, so the values the inputs had set are lost until each input's next value arrives.

**HTML never runs code** (from 2.0.0-alpha.7). Scripts, `onclick` and other `on...` attributes, iframes, forms and `javascript:` links are taken out, both from the HTML box and from a value arriving at an **html** input. The HTML box keeps what you typed; only what's shown is cleaned. Ordinary tags, classes, `style`, images and links (http, https or a relative address) and SVG shapes stay. For anything that computes, use a Code widget.

## Styling other widgets

The CSS applies to the whole NTK canvas, not just this widget's display. So an HTML widget can also restyle other widgets' displays. A Text widget's display has the class in its own more panel (`displaytext` by default), so

`.displaytext { font-family: Georgia, serif; color: darkred; }`

in an HTML widget's CSS changes every Text widget using that class. Give one Text widget its own class to style just that one.

## Example a two bar display

The default HTML and CSS make a simple live chart:

```
<div>
   <div class='elementa'>temp</div>
   <div class='elementb'>humidity</div>
</div>
```

```
.elementa {background-color: green; color: white; width: 60px;}
.elementb {background-color: blue; color: white; width: 60px;}
```

1. Wire a temperature reading (a GroveIn, or a Knob to try it without hardware) into input 1, and humidity into input 2. Both are set to **width**, so each bar is as many pixels wide as its value.
2. If the values are too small or too large for bars, put a [Process](https://www.netlabtoolkit.org/documentation/widgets/process/) widget in between to change their range - e.g. 0-50 °C to 0-300 pixels.
3. To show the number too, set input 3 to class `elementa` and property **text**, and wire the same temperature into it.

## Tips

- **Class names**: letters, digits, `-` and `_`, no spaces, and the same in the HTML, the CSS and the input's class field.
- **A property seems to do nothing**: check the class is spelled the same in the HTML and in the input; for width and height, an inline element such as `<span>` ignores them - use a `<div>`, or add `display: inline-block;` to its CSS.
- **x and y** move an element relative to where it sits, so it can overlap its neighbours. For a dot that moves freely over an area, give the area a size in the CSS and the dot `position: absolute;`.
- **Images**: `<img class='pic' src='https://...'>` in the HTML, then scale or move it with an input. For a single picture the [Image](https://www.netlabtoolkit.org/documentation/widgets/image/) widget is simpler.
