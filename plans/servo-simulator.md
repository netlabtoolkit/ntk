# Servo simulator

**Status:** plan only, nothing built (2026-12-24). The idea of showing a physical servo, and of using a photo, is Phil's; choices marked "suggested" are Claude's and not decided.

Show a servo on screen that turns as the real one would, with the student's own attachment on it: a drawn shape, a drawn wire, or a picture of something they made. A servo patch can then be tried before anything is cut, wired or bought.

Phil's students attach shaped paper or cardboard to the servo, or a stiff wire armature. Every one is different, so there's no set of ready-made arms and flags to choose from: they make their own here too. The one ready-made part is a plain wire.

**Try it:** [servo-simulator-prototype.html](servo-simulator-prototype.html) - download the file and open it in a browser. It has drawn paper and wire, and a picture at the center, the tip or a wire's end; not the ready-made wire.

## Contents

- [What exists today](#What-exists-today)
- [What it does](#What-it-does)
- [Attachments](#Attachments)
- [Using a picture](#Using-a-picture)
- [Moving like a real servo](#Moving-like-a-real-servo)
- [Where it's saved](#Where-its-saved)
- [Phases](#Phases)
- [To decide](#To-decide)
- [Testing](#Testing)

## What exists today

Servo is the only main output with no picture of the real thing. AnalogOut and DigitalOut have a simulated LED, NeoPixel draws its strip or ring, and Display draws the OLED. Servo has a half-circle dial and two numbers.

## What it does

1. **In the widget body:** a small servo seen from above replaces the dial. Its arm points to the angle being sent. Drag the arm to try an angle, as the dial does now. The two numbers stay.
2. **On the canvas:** a display box, as Image and Text have, with the servo larger. It can be moved and resized, and this is where an attachment is added. Off until it's asked for, in the more panel, so a patch with six servos doesn't fill the canvas.

Both work with no board connected, and keep working with one, so the two can be compared.

## Attachments

- **Paper:** draw a closed shape. It fills as a flat piece of card.
- **Wire:** a ready-made wire, added with one click, so nobody has to draw one to get started (Phil, 2026-12-24). Suggested: it starts straight from the tip of the horn, and dragging its end or its middle changes its length and bend. Drawing a line of your own stays possible, for armatures with more bends.
- **Picture:** browse to an image (below). It goes on the center of the horn, its tip, or the end of a wire (Phil, 2026-12-24).

A servo can hold several, such as a wire with a paper shape at its end. Each is stored relative to the servo's shaft, so it turns with the arm. Controls: add wire, picture, draw paper, draw wire, undo the last one, clear.

The [prototype](servo-simulator-prototype.html) was made on 2026-12-24: draw paper or wire with a finger or mouse at any angle, add a picture at the center, the tip or a wire's end, then turn the servo. Phil: the first version was "close"; the pictures and their connection points were added after.

## Using a picture

Phil's idea: take a picture of something - the piece they cut, a toy, a drawing - and put it on the servo.

- **Browse** picks a picture file, with the same dialog and types as Image (JPG, PNG, GIF, WebP, SVG, BMP). A phone picture has to reach the computer first (AirDrop, for example). iPhones may save HEIC, which isn't on that list; say so plainly if one is picked.
- **Place it:** choose where it connects: the **center** of the horn, over the shaft, so it spins in place; the **tip** of the horn; or the **end of a wire**. Draw a new wire and it moves to that wire's end. At the center it's held by its middle to start with, elsewhere by its bottom edge; drag the picture to choose another point, and set its size and turn. A pin shows the join, on top of the picture.
- **Transparency is kept** (Phil, 2026-12-24). A PNG, WebP, GIF or SVG with a transparent background shows only the piece itself, with the servo and canvas visible around it. The copy saved in the patch must keep it too: PNG or WebP, never JPEG, which would fill the background in.
- **Getting a transparent picture:** a photo starts as a rectangle. Macs and iPhones can cut out a subject themselves (in Finder, **Quick Actions > Remove Background**; on an iPhone, touch and hold the subject in Photos). Put this in the help page, and check the steps on current versions first.
- **For photos that aren't cut out:** **trace around it**, which reuses the paper drawing as a cutter and works on any computer. Clicking a background color to make it clear could come later.
- **Take a picture** with the computer's camera is a natural next step. FaceTrack, PoseRecog and ObjectRecog already use the camera.

## Moving like a real servo

- Follow the angle **sent to the servo**, after the angle limits and max speed (`servoSettings` in `Servo.js`), not the raw input.
- Turn at a small servo's real pace, about 0.1 second for 60 degrees, so a jump in the input doesn't look instant. Max speed, when set, is slower and already smooth.
- Not simulated: weight, stalling, jitter, a weak supply, bending paper. The help page should say so. A patch that looks right here can still fail on the desk.

## Where it's saved

- **Drawings** are saved in the patch as points, rounded and thinned. A few hundred bytes each.
- **Pictures:** Image saves only the file's path, so its picture is missing when the patch is opened on another computer. Students share patches and move between machines, so suggested: save a small copy in the patch, scaled to about 400 pixels, with its transparency. Tens of KB, more for a detailed photo saved as PNG; WebP is smaller.
- **Keep both off the board.** Push sends every field of every widget (`pushPatchToDevice` in `Patcher.js` uses `widgetModels.toJSON()`), and the board has little room. The simulator's fields must be left out of the patch that Push sends. A Pull then brings the patch back without its attachment, so warn, or keep the ones already on the canvas for the same servo.
- **Undo** keeps copies of the patch, so check that several pictures don't make it heavy.
- **Security:** a patch can come from someone else ([patch-code-warning.md](patch-code-warning.md)). Build the drawing from numbers, never from saved SVG text, and load a saved picture only as an `<img>` with an image data address.

## Phases

1. **The small servo in the body.** Useful alone, and settles the drawing of the servo and its motion.
2. **The canvas box, with the ready-made wire, and drawn paper and wire.** Includes leaving the fields out of Push.
3. **Pictures:** browse, with transparency kept; attach at the center or tip of the horn, or the end of a wire; move, size and turn. Then trace around, for photos that aren't cut out.
4. **Later, if wanted:**
   - take a picture with the camera
   - print the drawn shape at real size as a cutting template
   - a side view, for a servo mounted on its side so its arm lifts
   - one servo carrying another

## To decide

- **Top view, side view or both?** Depends on how students mount the servo.
- **Replace the dial, or show the servo beside it?** Suggested: replace; the body is one size and has no room for both.
- **Pictures in the patch, or by path like Image?** If in the patch, should Image do the same?
- **Would they use it?** Cardboard is quick to cut. Try phase 2 with a few students before building phase 3.

## Testing

- With no board: input jumps, angle limits, max speed, and an input above 180.
- With a board: the screen and the servo reach the same angle at about the same time.
- Save, quit, reopen; copy and paste the widget; undo; a servo inside a macro.
- Open a patch with a picture on another computer.
- A transparent PNG, WebP, GIF and SVG each stay transparent after saving and reopening, over a light and a dark canvas.
- Push a patch with a large picture: the patch the board gets is the same size as without it.
- Light and dark mode.
