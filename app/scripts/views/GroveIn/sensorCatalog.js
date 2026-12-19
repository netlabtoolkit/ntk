define([], function() {
    'use strict';

    /**
     * Client-side catalog for the GroveIn widget - hand-kept in sync
     * with firmware/xiao-esp32-circuitpython-firmata/pins.py's
     * GROVE_SENSOR_CATALOG (same sensor ids, same reading order). Not
     * transmitted over the wire - see firmata_server.py's module
     * docstring for why a wire-transmitted catalog was skipped for v1.
     *
     * readings is in the exact order the firmware sends values, since
     * the source field wired up for each is "grove-<id>-<readingIndex>",
     * a plain numeric index - see StandardFirmataModel.js's
     * GROVE_SENSOR_REPLY handler.
     */
    return {
        0: {
            label: 'Accelerometer',
            // Shown below the sensor dropdown (see template.js) so the
            // exact chip is always visible regardless of how generic the
            // dropdown label is - useful once there's more than one
            // sensor of the same general kind (e.g. a future Time-of-
            // Flight entry would show "VL53L0X" here).
            deviceId: 'LIS3DHTR',
            tested: true,
            readings: [
                {key: 'x', label: 'X', unit: 'm/s²'},
                {key: 'y', label: 'Y', unit: 'm/s²'},
                {key: 'z', label: 'Z', unit: 'm/s²'},
            ],
            // Used to seed inputFloor/inputCeiling (see GroveIn.js's
            // remapSensor()) so the widget's existing scale-to-0-1023
            // mechanism (the same one AnalogIn uses) has a sensible
            // starting point instead of passing raw, sometimes-negative
            // m/s^2 values straight through to whatever's wired downstream.
            //
            // The LIS3DH's configured full-scale range is +/-2g (~19.6
            // m/s^2), but that's the sensor's electrical ceiling, not what
            // normal handling produces: with no shaking, gravity alone
            // (1g, ~9.8 m/s^2) is the only thing moving a given axis as the
            // board is tilted, so a +/-2g default range only ever gets
            // used through its middle half - the scaled output can't reach
            // near 0 or 1023 without literally shaking the board hard
            // enough to add a second g of linear acceleration on top of
            // gravity. +/-10 (roughly 1g, rounded up slightly for headroom)
            // matches what simply tilting the board through all
            // orientations actually produces, so a full tilt swings the
            // scaled output across close to the full 0-1023 range. A user
            // who genuinely wants to capture shake/impact forces beyond 1g
            // can still widen inputFloor/inputCeiling in the "more" panel.
            range: {floor: -10, ceiling: 10},
        },
        // Hardware-verified. Firmware side: pins.py's
        // GROVE_SENSOR_CATALOG entry 1 - note that pins.py applies a
        // fixed -50mm calibration offset to this specific module's raw
        // readings before they ever reach here (see its
        // _VL53L0X_OFFSET_MM comment), so values arriving at this widget
        // should already read close to true distance in the sensor's
        // normal operating range (readings well under ~50mm are
        // inherently unreliable on this sensor - a near-field optical
        // crosstalk limitation, not something either side can calibrate
        // away).
        1: {
            label: 'Distance',
            deviceId: 'VL53L0X',
            tested: true,
            readings: [
                {key: 'distance', label: 'Distance', unit: 'mm'},
            ],
            // The VL53L0X's rated range is up to ~1200mm under good
            // conditions (shorter in bright ambient IR light) - not yet
            // confirmed against real hardware at the extremes, only in
            // the ~150-250mm range actually tested so far; adjust here
            // (or in the widget's "more" panel) if real-world max/out-
            // of-range behavior turns out to differ.
            range: {floor: 0, ceiling: 1200},
        },
        // Firmware side: pins.py's GROVE_SENSOR_CATALOG entry 2.
        2: {
            label: 'Temp & Humidity',
            deviceId: 'DHT11',
            tested: true,
            // Single-wire digital, not I2C - unlike every sensor above,
            // this one needs to know which GPIO pin it's wired to, since
            // there's no shared bus to find it on. needsPin shows a pin
            // field in the widget's "more" panel (see GroveIn.js's
            // remapSensor()/template.js) and gets sent along with the
            // subscribe request (StandardFirmataModel.js's setIOMode).
            needsPin: true,
            readings: [
                {key: 'temperature', label: 'Temp', unit: '°C'},
                {key: 'humidity', label: 'Humidity', unit: '%'},
            ],
            // Temperature (DHT11 spec: 0-50°C) and humidity (20-90% RH)
            // are different units on very different scales, but this
            // widget only has one shared input range for every reading
            // (same constraint the accelerometer's X/Y/Z share above) -
            // 0-100 is a rough compromise covering both reasonably rather
            // than either being precisely calibrated. If you only care
            // about one of the two readings, narrow this range for that
            // one in the "more" panel (it'll then over/under-scale the
            // other).
            range: {floor: 0, ceiling: 100},
            // Matches `range` above (0-100) exactly, making the scale a
            // 1:1 passthrough - so the outlets read the actual
            // temperature/humidity numbers directly instead of NTK's
            // usual 0-1023 convention, which would otherwise need mental
            // math (divide by ~10.23) to get back to a real-world value.
            outputRange: {floor: 0, ceiling: 100},
        },
        // Hardware-verified (address/wiring, and the default Visible/lux
        // reading) 2026-09-02. Firmware side: pins.py's
        // GROVE_SENSOR_CATALOG entry 3.
        3: {
            label: 'Light',
            deviceId: 'TSL2561',
            tested: true,
            // The sensor has two separate photodiodes (full-spectrum and
            // infrared-only) - Seeed's own docs for this module describe
            // three ways to read it: infrared only, full-spectrum only,
            // or "human visible" (both combined, calibrated to
            // approximate the eye's response). needsMode shows a mode
            // dropdown in the "more" panel (see GroveIn.js/
            // template.js's modeField, mirroring needsPin's pinField)
            // instead of a fixed reading - changing it re-subscribes with
            // a different 4th sysex byte (see pins.py's needs_mode/
            // StandardFirmataModel.js's setIOMode).
            //
            // First entry is the default (same "first is default"
            // convention `sensor` itself uses) - Visible/lux, since
            // that's the one already confirmed working end-to-end, and
            // its numeric value (0) is also what firmata_server.py falls
            // back to if a subscribe request ever arrives with no mode
            // byte at all (see pins.py's _TSL2561_MODE_VISIBLE comment).
            needsMode: true,
            modes: [
                {value: 0, label: 'Visible (lux)'},
                {value: 1, label: 'Full Spectrum'},
                {value: 2, label: 'Infrared'},
            ],
            // Only one reading regardless of mode (the dropdown changes
            // WHAT it means, not how many outlets there are) - generic
            // label/no fixed unit, since Visible/lux is in calibrated lux
            // but Full Spectrum/Infrared are raw ADC channel counts (a
            // very different scale - see range's comment below).
            readings: [
                {key: 'light', label: 'Light', unit: ''},
            ],
            // 0-10000, NOT the TSL2561's own native spec range (lux can
            // reach ~40,000; raw broadband/infrared channel counts up to
            // 65535) - the shared Grove sensor wire protocol's fixed-
            // point encoding can only carry values up to ~10485.76 (see
            // pins.py's _TSL2561_WIRE_MAX comment), so pins.py clamps
            // every mode's reading to 10000 before it ever reaches this
            // widget. Typical indoor light is only ~100-1000 lux, so
            // Visible/lux mode comfortably fits well inside this; Full
            // Spectrum/Infrared readings under bright light may clip at
            // 10000 - a hard wire-format ceiling, not adjustable here.
            range: {floor: 0, ceiling: 10000},
            // 1:1 passthrough (matches `range` above exactly), same
            // reasoning as DHT11's outputRange - Visible/lux mode's
            // outlet reads the real lux value directly instead of NTK's
            // usual 0-1023 convention. Only accurate for that mode - see
            // range's comment above.
            outputRange: {floor: 0, ceiling: 10000},
        },
        // Firmware side: pins.py's GROVE_SENSOR_CATALOG entry 4. Single-
        // wire digital (one SIG pin does both trigger and echo), same
        // needsPin shape as DHT11 (entry 2) above - no shared bus to
        // find it on, so the widget must say which pin it's wired to.
        //
        // Hardware-verified 2026-09-05 (added same day) - the firmware
        // side bit-bangs the trigger/echo protocol directly (no
        // CircuitPython driver exists for this specific 1-pin Grove
        // module). Took several rounds to get the timing right - see
        // pins.py's GROVE_SENSOR_CATALOG[4] HARDWARE HISTORY comment for
        // the full debugging story - confirmed accurate to within
        // reasonable tolerance (~150mm measured for a real ~150-160mm
        // distance) once settled.
        4: {
            // "Distance" alone is already taken by the Time-of-Flight
            // sensor (entry 1) - distinguished here since both can be in
            // the dropdown at once.
            label: 'Distance (Ultrasonic)',
            deviceId: 'Ultrasonic Ranger',
            tested: true,
            needsPin: true,
            readings: [
                {key: 'distance', label: 'Distance', unit: 'mm'},
            ],
            // Seeed's rated range for this module is ~2cm-350cm; no
            // target in range reads as this ceiling (see pins.py's
            // _ULTRASONIC_MAX_RANGE_MM). Unlike VL53L0X's entry 1 (which
            // has no outputRange and so defaults to NTK's abstract
            // 0-1023 scale), this one matches `range` exactly - a 1:1
            // passthrough, same as DHT11/TSL2561 above - so the outlet
            // reads real millimeters directly rather than needing mental
            // math to convert back from 0-1023.
            range: {floor: 0, ceiling: 3500},
            outputRange: {floor: 0, ceiling: 3500},
        },
        // Firmware side: pins.py's GROVE_SENSOR_CATALOG entry 5. Not a
        // Grove module - the battery-backed clock chip on the Seeed XIAO
        // expansion board, on the same I2C bus, read the same way.
        // Read only: the clock is set by running firmware/test/
        // test_rtc.py on the board (see pins.py's comment), and reads
        // 0, 0, 0 until it has been. Hardware-verified end to end
        // 2026-10-09 (XIAO ESP32-S3 Sense).
        5: {
            label: 'Clock',
            // The board's own clock since 2026-12-19 (board_clock.py):
            // set by NTK on connect, the PCF8563 chip or the internet.
            // Always there, so no "not found" hint.
            deviceId: 'Board clock',
            tested: true,
            readings: [
                {key: 'hour', label: 'Hour', unit: ''},
                {key: 'minute', label: 'Minute', unit: ''},
                {key: 'second', label: 'Second', unit: ''},
            ],
            // One shared range for all three readings (same constraint
            // as the accelerometer's X/Y/Z) - 0-59 covers minutes and
            // seconds exactly and hours (0-23) with room to spare.
            range: {floor: 0, ceiling: 59},
            // 1:1 passthrough, same as DHT11/TSL2561 - the outlets read
            // the real hour, minute and second, not a 0-1023 scaling
            // of them.
            outputRange: {floor: 0, ceiling: 59},
        },
    };
});
