// NTK TTS Helper
//
// Drives Apple's AVSpeechSynthesizer for the SpeechOut widget - Electron's
// Chromium speechSynthesis on macOS only reaches the base-quality system
// voices (NSSpeechSynthesizer path); AVSpeechSynthesizer reaches the
// Enhanced / Premium / neural voices (the ones Siri and VoiceOver use).
// Output-only - no microphone, no TCC prompt, no embedded Info.plist.
//
// Protocol:
//   stdin  (one command per line):
//     speak {"text":"...","voice":"<id>","rate":0.5,"pitch":1.0,"volume":1.0}
//                        rate 0..1 (0.5 ~ natural), pitch 0.5..2, volume 0..1
//                        A pitch other than 1 is done by rendering the speech
//                        and pitch-shifting the audio (AVAudioUnitTimePitch):
//                        AVSpeechUtterance.pitchMultiplier barely lowers it
//                        (0.5 measured only ~10% down, 2026-12-12).
//     stop
//     voices             re-emit the voice list
//     quit
//   stdout (one JSON object per line):
//     {"type":"starting"}
//     {"type":"voices","voices":[{"id","name","lang","quality"}...]}
//     {"type":"started"}
//     {"type":"word","location":N,"length":M}
//     {"type":"done"[,"cancelled":true]}
//     {"type":"error","message":"..."}

import Foundation
import AVFoundation

func emit(_ obj: [String: Any]) {
    guard JSONSerialization.isValidJSONObject(obj),
          let data = try? JSONSerialization.data(withJSONObject: obj),
          let line = String(data: data, encoding: .utf8) else { return }
    FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!)
}

final class TTSHelper: NSObject, AVSpeechSynthesizerDelegate {
    private let synth = AVSpeechSynthesizer()

    // The pitch-shifted path: rendered buffers -> player -> time-pitch.
    // Rendering has its own synthesizer on its own queue: write() blocks
    // the thread it runs on until it has rendered, which held up the
    // start and stop commands on the main thread.
    private let writer = AVSpeechSynthesizer()
    private let writeQueue = DispatchQueue(label: "ntk.tts.render")
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let timePitch = AVAudioUnitTimePitch()
    private var playFormat: AVAudioFormat?
    // Each shifted utterance gets a new id, so callbacks from one that
    // was stopped or replaced are ignored.
    private var shiftId = 0
    private var pending = 0          // buffers scheduled but not yet played
    private var renderDone = false   // the synthesizer has sent its last buffer
    private var shiftStarted = false
    private var shiftedUtterance: AVSpeechUtterance?

    override init() {
        super.init()
        synth.delegate = self
        engine.attach(player)
        engine.attach(timePitch)
    }

    func reportVoices() {
        let voices = AVSpeechSynthesisVoice.speechVoices().map { v -> [String: Any] in
            let quality: String
            switch v.quality {
            case .premium: quality = "premium"
            case .enhanced: quality = "enhanced"
            default: quality = "default"
            }
            return ["id": v.identifier, "name": v.name, "lang": v.language, "quality": quality]
        }
        emit(["type": "voices", "voices": voices])
    }

    func speak(text: String, voiceId: String?, rate: Double?, pitch: Double?, volume: Double?) {
        synth.stopSpeaking(at: .immediate)
        guard !text.isEmpty else { return }
        let u = AVSpeechUtterance(string: text)
        if let vid = voiceId, !vid.isEmpty, let v = AVSpeechSynthesisVoice(identifier: vid) {
            u.voice = v
        }
        if let r = rate { u.rate = max(AVSpeechUtteranceMinimumSpeechRate, min(AVSpeechUtteranceMaximumSpeechRate, Float(r))) }
        let mult = max(0.5, min(2.0, Float(pitch ?? 1.0)))
        let vol = max(0.0, min(1.0, Float(volume ?? 1.0)))
        if abs(mult - 1.0) < 0.01 {
            u.volume = vol
            synth.speak(u)
        } else {
            speakShifted(u, cents: 1200 * log2(mult), volume: vol)
        }
    }

    private func speakShifted(_ u: AVSpeechUtterance, cents: Float, volume: Float) {
        stopShifted(report: true)
        writeQueue.async { [weak self] in self?.writer.stopSpeaking(at: .immediate) }
        shiftId += 1
        let id = shiftId
        pending = 0
        renderDone = false
        shiftStarted = false
        timePitch.pitch = cents
        player.volume = volume
        shiftedUtterance = u
        writeQueue.async { [weak self] in
            guard let self = self else { return }
            self.writer.write(u) { buf in
                DispatchQueue.main.async { self.received(buf, id: id) }
            }
        }
    }

    private func received(_ buf: AVAudioBuffer, id: Int) {
        guard id == shiftId else { return }
        guard let pcm = buf as? AVAudioPCMBuffer, pcm.frameLength > 0 else {
            renderDone = true
            finishIfPlayed()
            return
        }
        guard let floats = toFloat(pcm) else { return }
        if playFormat == nil || playFormat! != floats.format || !engine.isRunning {
            if engine.isRunning { engine.stop() }
            engine.connect(player, to: timePitch, format: floats.format)
            engine.connect(timePitch, to: engine.mainMixerNode, format: floats.format)
            playFormat = floats.format
            do { try engine.start() } catch {
                emit(["type": "error", "message": "audio: \(error.localizedDescription)"])
                return
            }
        }
        pending += 1
        player.scheduleBuffer(floats) { [weak self] in
            DispatchQueue.main.async {
                guard let self = self, id == self.shiftId else { return }
                self.pending -= 1
                self.finishIfPlayed()
            }
        }
        if !shiftStarted {
            shiftStarted = true
            player.play()
            emit(["type": "started"])
        }
    }

    private func finishIfPlayed() {
        if renderDone && pending <= 0 {
            shiftId += 1
            player.stop()
            if shiftStarted { emit(["type": "done"]) }
            shiftStarted = false
        }
    }

    // The synthesizer can hand back 16-bit buffers; the player wants floats.
    private func toFloat(_ pcm: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        if pcm.format.commonFormat == .pcmFormatFloat32 && !pcm.format.isInterleaved { return pcm }
        guard let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: pcm.format.sampleRate,
                                      channels: pcm.format.channelCount, interleaved: false),
              let conv = AVAudioConverter(from: pcm.format, to: fmt),
              let out = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: pcm.frameLength) else { return nil }
        do { try conv.convert(to: out, from: pcm) } catch { return nil }
        return out
    }

    // Stop a pitch-shifted utterance; report it as cancelled if it had begun.
    private func stopShifted(report: Bool) {
        let wasPlaying = shiftStarted
        shiftId += 1
        shiftStarted = false
        pending = 0
        player.stop()
        if report && wasPlaying { emit(["type": "done", "cancelled": true]) }
    }

    func stop() {
        // The audio first: stopping a render in progress can take a moment.
        stopShifted(report: true)
        synth.stopSpeaking(at: .immediate)
        writeQueue.async { [weak self] in self?.writer.stopSpeaking(at: .immediate) }
    }

    // Only for the plain path: write() (the pitch-shifted path) reports
    // through received() / finishIfPlayed() instead.
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart u: AVSpeechUtterance) {
        if u !== shiftedUtterance { emit(["type": "started"]) }
    }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        if u !== shiftedUtterance { emit(["type": "done"]) }
    }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        if u !== shiftedUtterance { emit(["type": "done", "cancelled": true]) }
    }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, willSpeakRangeOfSpeechString range: NSRange, utterance u: AVSpeechUtterance) {
        // Rendering runs ahead of playback, so its word timings would be
        // wrong - only the plain path reports words.
        if u !== shiftedUtterance { emit(["type": "word", "location": range.location, "length": range.length]) }
    }
}

let helper = TTSHelper()
emit(["type": "starting"])
helper.reportVoices()

DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine(strippingNewline: true) {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty { continue }
        let parts = trimmed.split(separator: " ", maxSplits: 1).map(String.init)
        let cmd = parts[0]
        let arg = parts.count > 1 ? parts[1] : ""
        switch cmd {
        case "speak":
            if let data = arg.data(using: .utf8),
               let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                let text = obj["text"] as? String ?? ""
                let voice = obj["voice"] as? String
                let rate = obj["rate"] as? Double
                let pitch = obj["pitch"] as? Double
                let volume = obj["volume"] as? Double
                DispatchQueue.main.async { helper.speak(text: text, voiceId: voice, rate: rate, pitch: pitch, volume: volume) }
            } else {
                emit(["type": "error", "message": "speak: bad JSON"])
            }
        case "stop":   DispatchQueue.main.async { helper.stop() }
        case "voices": DispatchQueue.main.async { helper.reportVoices() }
        case "quit":   exit(0)
        default:       emit(["type": "error", "message": "unknown command: \(cmd)"])
        }
    }
    exit(0) // stdin closed - parent is gone
}

RunLoop.main.run()
