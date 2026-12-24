# XIAO Robot Kit, and ROS

**Status:** idea, researched 2026-12-18. Nothing bought or built. Part of the [NTK plans](README.md).

Two related threads that came out of asking how NTK could support ROS: a cheap robot NTK can drive directly (Seeed's XIAO Robot Kit), and how NTK could talk to ROS robots. The robot kit is the quicker win and needs no ROS at all.

## Why

- **The mission, extended to robots.** A designer should be able to make a robot move, react and express itself by wiring widgets - Knob or FaceTrack into motors and servos, Scene for choreography, PoseRecog for gestures, SpeechIn and LLM for talk - and then run the patch on the robot by itself.
- **Testable without hardware**, as everywhere in NTK: a Motor widget gets its own dial, and the patch can be built before the robot arrives.
- **Same board family.** The kit's controller is a XIAO ESP32-S3, like the boards NTK already supports, so the firmware, Push/Pull, Monitor and standalone patches carry over.

## The XIAO Robot Kit

Seeed, launched December 2026. Kit $59.90, board alone $29.90 on the Seeed store (SKU 100058302); a reseller (openelab) lists $95.78 and $47.85. Product page: https://www.seeedstudio.com/XIAO-Robot-Kit-p-7054.html

Robot board, from the product page's spec table:

| Part | Spec |
|---|---|
| Controller | XIAO ESP32-S3 Plus: ESP32-S3R8, 240 MHz dual core, 8 MB PSRAM, 16 MB flash, WiFi, BLE 5.0 |
| Motor drivers | 2 × GC9112 H-bridge; 2 independent 5 V DC motor channels; 2 × 2-pin plain motor ports, 2 × 6-pin encoder motor ports |
| Encoders | 2 × quadrature (A/B, 3.3 V logic) |
| Servos | 4 × PWM servo ports (5 V power, 3.3 V signal) |
| IMU | LSM6DS3TR-C, 6-axis (accelerometer + gyroscope) |
| Grove | 2 × I²C, 1 × UART, 1 × RGB |
| Power | 5 V USB-C or 7.4 V (2S) LiPo on JST-PH 2.0; charges over the main USB-C; DC-DC power management; on/off switch |
| Other | user button, reset button, power and charging LEDs, two USB-C ports (board and XIAO); 65 × 72 × 10 mm |
| Programming (per Seeed) | Arduino, ESP-IDF |

Kit parts:

- **2 × N20 encoder motors:** 2.5-5.5 V, 101:1 gearing, 170 RPM no load, stall 0.4 kgf·cm and 1.3 A.
- **2 × Feetech FT1190M servos** (custom FT-1190-C016): metal gears, 3.3-7.4 V, 500-2500 µs pulses (1500 neutral), 2.8 kgf·cm stall at 4.8 V.
- Wheels (Ø34 mm) and ball casters.

Not on the product page: the pin map, how the GC9112s take their signals, the IMU's I²C address, encoder counts per revolution, battery capacity. The wiki has an "On-board Peripheral Pin Mapping" table (motor, servo, IMU, Grove UART/RGB, button, ADC on D0-D19; note "D11 maps to GPIO38" - a `Dxx` name isn't a GPIO number) and these resources:

- Schematic: https://files.seeedstudio.com/wiki/xiao_gadgets_xiao_robot_kit/Getting_Started/Resources/XIAO_Robot_Board_V1_0_SCH_261111.pdf
- KiCad project: https://files.seeedstudio.com/wiki/xiao_gadgets_xiao_robot_kit/Getting_Started/Resources/XIAO_Robot_Board_V1_0_KICAD_261111.zip
- N20 motor spec: https://files.seeedstudio.com/wiki/xiao_gadgets_xiao_robot_kit/Getting_Started/Resources/HR-N20-1218-5V-170-101_Encoder_Motor_with_Cable_Spec_261111.pdf
- Servo spec: https://files.seeedstudio.com/wiki/xiao_gadgets_xiao_robot_kit/Getting_Started/Resources/FT-1190-C016_Servo_6V_1.8kgcm_Spec_261111.pdf
- Wiki: https://wiki.seeedstudio.com/xiao_robot_kit_getting_started/ (also hardware experiments and application pages)

**D11 clash to check:** NTK uses `D11` as the name for the board's own LED (`led_pin_release_idea`). On the Plus, D11 is a real pin that the robot board may use for a motor, servo or sensor - check the pin map before the firmware maps D11 to the LED on this board, and pick the default output pin for it accordingly.

### Camera

Seeed says nothing about a camera for the kit: the board is built around the XIAO ESP32-S3 Plus (no camera), not the Sense, and no camera connector, module or compatible board is listed. Their AI example uses a phone as the "brain", over Bluetooth. Options:

- **A second board as the camera:** a XIAO ESP32-S3 Sense mounted on the robot, running NTK's firmware with the [device camera widget](device-camera-widget.md) plan's CameraIn. Frames go to NTK (ObjectRecog, FaceTrack, LLM); NTK drives the robot. Works only while NTK is connected.
- **A vision sensor on Grove I²C:** e.g. Seeed's Grove Vision AI module runs detection on the module itself and sends results (a person, where, how big), not pictures. A GroveIn driver would make "follow the person" run standalone on the robot. Check which module and its protocol.
- **The Sense's camera on the robot board:** two blockers. The robot board uses the Plus's extra pins (up to D19), which the Sense doesn't have, so a Sense can't replace the Plus. And the camera board can't go on the Plus instead: Seeed's wiki says the Plus's B2B connector takes the Wio-SX1262 LoRa board but is not compatible with the plug-in camera board (a forum thread guessed otherwise; the wiki is later and official). Worth one test if a kit arrives, but don't plan on it.
- **The computer's or a phone's camera,** as today: FaceTrack or PoseRecog in NTK on the webcam, sending motor values to the robot over WiFi.

### CircuitPython

Seeed lists Arduino and ESP-IDF only, but CircuitPython covers the S3 Plus: [PR #10701](https://github.com/adafruit/circuitpython/pull/10701), merged 2025-11-04, added the Plus's extra pins to the `seeed_xiao_esp32_s3_sense` build - the same build NTK's S3 boards run (ntk-08 reports that board id on CircuitPython 10.3.1). So NTK's firmware should boot on it unchanged.

### What NTK needs

| Board part | NTK |
|---|---|
| Servos | **Servo, as is.** Its pulse range setting already covers 500-2500 µs. |
| Encoders | **Encoder, as is** - wheel position, speed, distance. |
| DC motors | **New Motor widget.** One value from full reverse through stop to full forward, plus firmware to turn it into the H-bridge's inputs (two PWM pins per motor, if the GC9112 works like most small H-bridges - check the schematic). |
| IMU | **New driver**, GroveIn-style: Adafruit's `adafruit_lsm6ds` library supports the LSM6DS3TR-C. Tilt and rotation readings as outlets. |
| Grove ports | Existing Grove sensors, as is. |
| Pins | Add the Plus's extra pins to `pins_s3.py`. |

### Motor widget sketch

- **Body:** one dial from -1023 (full reverse) through 0 (stop) to 1023 (full forward), the value, and the motor's channel (A or B).
- **Show what's happening:** the dial's color or an arrow shows direction; the value shows speed.
- **Testable without hardware:** turning the dial is the input.
- **Expert by default** (more panel, visible and changeable): a dead band around 0 (the N20s don't start below about 2 V), a ramp so a change of direction doesn't jerk the robot or brown out the board, brake or coast when stopped, and reverse direction for a motor mounted the other way.
- **Inputs:** speed (-1023 to 1023, or 0-1023 with a separate direction), and perhaps stop as a trigger.
- **Board:** runs standalone like Servo, so the robot drives without NTK.
- Useful beyond this kit: any H-bridge board (DRV8833, TB6612, L298) works the same way.

### Steps

1. Order a kit. Find the pin map in the wiki or schematic.
2. Boot NTK's firmware on it unchanged; check the servos and Grove ports with the existing widgets.
3. Plus pins in `pins_s3.py`; Encoder on the motor encoders.
4. Motor widget and its firmware (NTK and the standalone interpreter).
5. IMU driver.
6. Example patches: drive with two Knobs; follow a face (FaceTrack → Motor); a Scene choreography. Docs page `docs/motor.md`.

## ROS

ROS (Robot Operating System, version 2) is how most research and lab robots are built: arms, mobile bases like TurtleBot, drones. Support would let a designer shape a ROS robot's behavior with NTK while an engineer keeps the robot's own software running.

### What it would give users

- **Real robots without robot code:** `Knob → RosOut (Twist)` drives a mobile base; `RosIn (bumper) → SpeechOut` makes it apologize.
- **Sensors and skills NTK can't easily do itself:** lidar distances, the robot's position on a map, battery, detected people, "go to the kitchen" through its navigation - as values on cables.
- **Simulation:** simulators such as Gazebo publish the same topics as the real robot, so a patch can be tested without the robot.
- **AI widgets on robots:** FaceTrack turns the robot toward a person, PoseRecog commands it with a gesture, LLM and SpeechIn let it talk.

Limits: someone still has to install ROS and run its bridge on the robot - NTK makes ROS easy to use, not to set up. The audience is narrower: university robotics and human-robot interaction groups, design-and-engineering teams. No one has asked for it yet.

### Options

1. **Existing OSC or MQTT widgets plus a bridge node on the ROS side** (`mqtt_client`, ros2-OSC bridges). No NTK work; works from a standalone board too (CloudIn/CloudOut speak MQTT). Someone configures the bridge. Good for testing interest now.
2. **RosIn and RosOut widgets over rosbridge** - the recommended real support. `rosbridge_suite` gives a ROS system a WebSocket interface; NTK talks to it with `roslibjs`, pure JavaScript, no native code. RosIn subscribes to a topic and puts a chosen field on its outlet; RosOut publishes numbers (`Float32`), text (`String`) or fields of a `Twist`. Expert by default: a topic menu from the live system, the common message types built in. About the size of the Cloud widgets; services and actions later. The protocol is simple enough that a board could speak it in a standalone patch, later.
3. **NTK as a ROS node** (`rclnodejs` in the main process): needs ROS 2 on the Mac (a lowest-tier platform for ROS) and a native module - against the no-native-code direction. Zenoh, ROS 2's newer transport, reachable from JavaScript through a WebSocket bridge, is a younger alternative.

Not a fit: micro-ROS on the boards - it's C on ESP-IDF or Arduino, with no CircuitPython version.

The [Raspberry Pi port](raspberry-pi-port.md) fits well: ROS 2 runs natively on a Pi with Ubuntu, so the standalone interpreter there could join ROS through `rclpy` with no bridge.

### Seeed's ROS products, for a showcase

- **reBot Arm B601 / B601-RS:** open-source robot arm (April 2026) with a ROS 2 guide; shown with NVIDIA Isaac ROS and MoveIt 2. A natural rosbridge demo.
- **Jetson mobile robot course** on a reComputer J501: ROS 2 Humble, Nav2, SLAM.
- **reComputer Robotics** Jetson boards.

## Open questions

- Is the robot kit worth buying now, ahead of the other widget backlog?
- Motor widget: one signed value, or 0-1023 plus a direction inlet? Signed is simpler to wire; NTK's values are otherwise 0-1023.
- Encoders: counts per revolution, and whether CircuitPython's `rotaryio` keeps up with them at full motor speed on the S3.
- ROS: wait for someone with a ROS robot to ask, or build RosIn/RosOut as an invitation to robotics groups?
