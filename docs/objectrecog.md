# ObjectRecog

Recognize objects in front of the camera: everyday things out of the box, or your own objects once trained.

<img src="images/objectrecog.png" width="258" alt="ObjectRecog seeing scissors: the camera checkbox ticked and the widget body saying sees: scissors, and the more panel shows the slot 1 meter and name field, the recording tip, ignore people and focus on detected object ticked, the test with an image file button, match threshold 65, wait times, and the camera preview of a person holding up scissors with a green box labelled scissors">

ObjectRecog uses the computer's camera to recognize objects. It works two ways at once:

- **Out of the box**, with no training, it names common objects: the **label** outlet sends `cup`, `laptop`, `bottle`, `scissors`, `keyboard` and so on (the 80 [COCO](https://cocodataset.org) classes).
- **Trained**, it recognizes *your* objects: your particular mug, a product box, a tool. Record a few seconds of each of up to 4 objects, and the **match** outlet sends the name of whichever one is in view.

Everything runs on your computer, like FaceTrack and PoseRecog, and the camera is on only while the widget's checkbox is ticked.

## Contents

- [How it works](#How-it-works)
- [Outlets](#Outlets)
- [Training an object](#Training-an-object)
- [Settings in the more panel](#Settings-in-the-more-panel)
- [Tips and limits](#Tips-and-limits)
- [Example patches](#Example-patches)

## How it works

- **Allow the camera.** The first time you add an ObjectRecog, your computer asks for permission to use the camera. If you say no, the widget shows "Camera permission needed"; allow NTK in System Settings > Privacy & Security > Camera, then restart NTK. The checkbox on the left edge turns the camera on and off; it's on when the widget is added.
- **The body shows sees: _label_**, the everyday object the camera thinks it sees, and once an object is trained and matched, that slot's name in green.
- **The four dots** on the right show each trained slot's live match level: grey for an untrained slot, then red, yellow and green as it gets closer to and past a match.
- **The camera preview** in the more panel draws a box around the object. When a trained slot matches, the box turns bright green and shows the slot's name; otherwise it shows the everyday label.

The first time the camera starts, the widget loads its two model files (about 18 MB), so there's a short pause.

## Outlets

Both outlets send text:

| Outlet | Sends |
|---|---|
| **match** | the name of the trained slot that's recognized ("My mug"), or empty text when none is |
| **label** | the everyday name of the object in view ("cup"), or empty text when there's nothing it recognizes. Works with no training |

Only one slot matches at a time: if an object resembles two slots, the closer one wins. To act on a particular object, wire **match** into an IfThen set to Text Input, equals, with the slot's name.

## Training an object

1. **Pick a slot** (1 to 4) in the menu beside the record button.
2. **Put the object clearly in view**, large and near the middle of the picture.
3. **Click the record button.** It blinks amber for a 3-second countdown, then pulses red for 5 seconds while it records. While it records, **slowly turn the object and move it closer and farther away**: a spread of views recognizes much better than one still shot.
4. **Name it** in the more panel ("My mug"). The name is what **match** sends.
5. Repeat for the other objects.

The more panel shows a thumbnail of the trained object and how many examples were recorded. Recording a slot again replaces what was in it. If the recording never got a clear look at the object, it's rejected and the slot keeps its previous training.

## Settings in the more panel

- **Match meter, examples and thumbnail** — for the slot selected in the body.
- **name** — the selected slot's name, sent by **match** and shown in the body.
- **ignore people** — on by default. The camera almost always sees *you*, holding the object up, as the biggest thing in the picture; with this on, people are skipped, so the label and the training lock onto the object. Turn it off only if you want people recognized as objects.
- **focus on detected object** — on by default. Recognizes the object inside its box rather than the whole picture, so the background and lighting matter far less. When no object is found (e.g. one that isn't among the everyday classes), it uses the whole picture.
- **test with an image file…** — runs the same recognition on a picture from your computer, so you can build and check a patch before pointing a camera at anything. The picture replaces the camera, with its box drawn in the preview, until you click the button again (now **back to camera**). It works with the camera switched off, and you can train a slot from the picture too.
- **match threshold %** — how close an object must be to a trained one to count as a match, 65 by default.
- **wait time true** — milliseconds a match must last before **match** changes, 0 by default.
- **wait time false** — milliseconds **match** keeps the name after the object goes, 1000 by default, so a moment of doubt doesn't clear it.

## Tips and limits

- **Backgrounds matter**, less with **focus on detected object** on, but still a little. Record each object in a couple of places and angles so it isn't recognizing the background.
- Keep the object **large and in the middle** of the picture, both when training and when using it.
- It recognizes *objects*, not *people*. Two people might be told apart on a given day, but by their clothes, not by who they are.
- **label** is empty for anything outside its 80 everyday classes, but a trained slot can still recognize it.

## Example patches

- **ObjectRecog (label) → Text** — a live caption of what the camera sees.
- **ObjectRecog (match) → SpeechOut** — say the name of the object being shown.
- **ObjectRecog (label) → Text (value) → LLM → SpeechOut** — with the Text set to "Tell me a fact about a {value}", a fact about whatever is held up.
- **ObjectRecog (match) → IfThen (Text Input, equals) → Servo or DigitalOut** — a physical response when a particular trained object appears.
