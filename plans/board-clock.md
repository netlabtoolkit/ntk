# Board clock

Status: BUILT 2026-12-19 (`firmware/common/board_clock.py`, SET_TIME_REQUEST 0x0F). Hardware-tested on a XIAO S3 without a clock chip: NTK sets the time on connect, the UTC offset is kept in nvm, the internet sync runs (first try after boot can miss; the retry a minute later worked). Not yet tested: the PCF8563 read/write, the C6, the Pico 2 W, a standalone board starting from the internet.

## Contents

- [The idea](#The-idea)
- [Where it came from](#Where-it-came-from)
- [Today](#Today)
- [Design](#Design)
- [Where the time comes from](#Where-the-time-comes-from)
- [Wire protocol](#Wire-protocol)
- [GroveIn and other users](#GroveIn-and-other-users)
- [Docs](#Docs)
- [Testing](#Testing)
- [Order](#Order)
- [Open questions](#Open-questions)

## The idea

Every board knows the time, with no clock chip and no setup. The ESP32 (and the Pico 2 W's RP2350) keeps a clock of its own while powered; CircuitPython sets it with `rtc.RTC().datetime = time.struct_time(...)`, and `time.localtime()` then follows it. NTK sets that clock from the Mac's local time every time it connects, so the time zone and daylight saving are always right. When the board runs a standalone patch with no NTK, it takes the time from the expansion board's clock chip if there is one, or from an internet time server.

## Where it came from

Phil, 2026-12-13, after the Concat format field made clock readouts easy (`<1.0:2>:<2.0:2>`): "is there a way for the firmware to keep track of time without an RTC connected? NTK could set the current time when it connects."

## Today

- The only time source is the PCF8563 clock chip on the Seeed XIAO expansion board, read by GroveIn's **Clock** reading (catalog entry 5 in `pins_s3.py`; hour, minute, second). Without the expansion board there is no clock reading at all.
- It is read only. Setting it means running `firmware/test/test_rtc.py` by hand, which fetches the time from an internet time server, with the time zone typed into the script (`UTC_OFFSET_HOURS`). It has to be run again when daylight saving changes, and after the coin cell has been out.
- The board's own clock is never set, so `time.localtime()` on the board starts at 2000-01-01 after each power-on.
- The clock reading was hardware-verified on the S3 only (2026-10-09), not on a C6.

## Design

One clock on the board, the chip's own, that everything reads. Sources set it, best first:

1. **NTK, on connect** — the Mac's local time, set when NTK first connects after the board starts (a reconnect needn't set it again). Also writes the PCF8563 when one is fitted, but only if needed: its time is invalid ("voltage low" flag set) or more than a few seconds off. That replaces `test_rtc.py`. (Phil, 2026-12-19, asking for this again as a to-do.)
2. **The PCF8563 at boot** — when fitted and its time is valid (its "voltage low" flag clear).
3. **An internet time server at boot** — when WiFi has internet access (not SoftAP). Needs the time zone: see [Open questions](#Open-questions).
4. **Nothing** — the clock is "not set": readings are 0, 0, 0, as the PCF8563 reading is today when it has lost its time.

A source further down the list never overwrites a time set by one further up during the same power-on (an internet sync after NTK has set the time would only matter if the time zone is wrong).

The board remembers whether its clock is set and by what (`clock_source`: `none`, `ntk`, `chip`, `internet`), for the OLED status line and for debugging.

## Where the time comes from

**NTK (live connection).** The NTK server sends the time right after a hardware connection opens, the same moment it already asks for the device status. It's the Mac's local wall-clock time, broken down (year, month, day, hour, minute, second, weekday) so the board needs no time-zone logic. Sent again on every reconnect, so drift never builds up while NTK is around. Also sent with Push, so a pushed standalone patch starts with the right time even if the board then loses NTK.

**PCF8563.** Read once at boot to set the chip clock, instead of on every reading; GroveIn's Clock then reads the chip clock like everything else. When NTK sets the time, it's written to the PCF8563 too (7 BCD registers from 0x02, clearing the voltage-low flag).

**Internet time server.** CircuitPython's `adafruit_ntp` library (or a small NTP request over `socketpool`, as `test_rtc.py` does) once WiFi is up, retried a few times, never blocking the boot for more than a few seconds. Only when neither NTK nor the chip has set the time.

**Keeping it right: internet sync (Phil, 2026-12-19).** The chip clock keeps counting between settings, but it drifts (seconds a day), so a board with internet re-asks the time server every 2 hours (Phil, 2026-12-19), from the main loop without blocking it (a failed try waits for the next round). Each sync prints how far the board's clock had drifted since the last one, e.g. `Clock synced: was 1.8 s slow after 2.0 h`, so the drift can be read off the serial console (and the OLED's debug line, if fitted). This also covers a standalone board that never sees NTK: with internet and a time zone setting it keeps local time indefinitely, with no clock chip. When the PCF8563 is fitted and the synced time differs from it by more than a few seconds, the sync writes the chip too, so it's right after the next power cut. NTK's time still wins while NTK is connected (it's local time already, and needs no internet); the sync doesn't overwrite a time NTK set in the last few hours. No internet (SoftAP, a closed workshop network, a blocked time server): no sync, and the clock runs on from its last setting.

## Wire protocol

A new host → device sysex, `SET_TIME_REQUEST`, no reply. Payload: year (2 bytes, 7-bit each), month, day, hour, minute, second, weekday — all small enough for 7-bit bytes. The custom range 0x01-0x0E is used up (`NEOPIXEL_REQUEST` 0x0E is noted as the last free one), so this needs a decision: 0x0F if it is free in Firmata, or a general "settings" sysex with a sub-command byte that later settings can share. Old firmware ignores an unknown sysex, so a new NTK talking to an old board is harmless.

NTK side: `server/modules/nlHardware/NetworkModel.js` sends it after connecting (next to the device status request in `DeviceStatusCheck.js`); the board side handles it in `firmata_server.py` and sets the clock through a small shared `board_clock.py` module (S3, C6 and Pico 2 W alike).

## GroveIn and other users

- **GroveIn's Clock reading** reads the chip clock instead of the PCF8563, so it works on every board, with or without the expansion board. Its catalog entry is always registered (no probe), like DHT11.
- **More readings** while we're there: day, month, year and weekday (0-6), as extra outlets of the Clock reading or a second "Date" reading. To decide.
- **The OLED status line** could show the time when the board is idle (`12:05 waiting...`).
- **Standalone patches** get correct readings after a power cut when there's a chip or internet access.
- NTK itself could later get a plain on-canvas Clock widget from the Mac's time, for patches without a board. Not part of this plan.

## Docs

- `docs/grovein.md` "Using the clock": no more `test_rtc.py`; explain the sources, best first, and what happens after a power cut with each.
- Board readmes: the time zone setting, if the internet fallback needs one.
- Keep `test_rtc.py` working for a board that never meets NTK, or retire it.

## Testing

- Drift: set the time, leave a board running 24 hours, compare. On S3, C6 and Pico 2 W.
- Survival: soft reload (Ctrl-D), RESET button, power cycle, deep reload after Push — which of them keep the chip clock.
- Each source alone and in combination: NTK only; chip only; internet only; none; NTK writing the chip.
- Standalone: push a clock patch, power-cycle the board away from NTK, check each fallback.
- Daylight saving: set the Mac's time zone to one that has just changed, connect, check the board follows.
- Old firmware with new NTK, and new firmware with old NTK.

## Order

1. Measure first: set the chip clock by hand from the REPL on each board, and check drift and what survives each kind of reset. That decides whether the internet fallback and the chip write are worth it.
2. `board_clock.py` + `SET_TIME_REQUEST` + NTK sending it on connect; GroveIn Clock reads the chip clock.
3. PCF8563 read at boot and written by NTK.
4. Internet fallback, if step 1 shows it's needed.
5. Date readings, OLED time, docs.

## Open questions

- **Time zone for the internet fallback.** A `NTK_UTC_OFFSET` setting in settings.toml (still wrong after a daylight saving change), or NTK saving the Mac's offset and daylight-saving rule on the board when it sets the time (needs a write to flash; the C6 has no CIRCUITPY drive, but Push already stores patches there).
- **Sysex ID**: 0x0F, or a shared settings sysex.
- **Date outlets** on the Clock reading, or a separate reading.
- **Should NTK resend the time periodically** (e.g. hourly) during a long session, or is on-connect enough? With internet sync on the board, on-connect may be enough.
- **Sync interval**: 2 hours to start. The printed drift shows whether that's often enough on the S3, C6 and Pico 2 W; change it if a board drifts more than a second or two between syncs.
- **Pico 2 W**: confirm `rtc.RTC()` is settable there in CircuitPython 10.3.1 and 11.
