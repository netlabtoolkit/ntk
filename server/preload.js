const { contextBridge, ipcRenderer } = require('electron');

// Exposed to the renderer despite contextIsolation - lets media widgets (Video.js,
// Audio.js, Image.js) open a native file picker and get back an absolute path,
// without needing nodeIntegration. The renderer never touches fs/dialog directly.
contextBridge.exposeInMainWorld('ntkElectron', {
	pickVideoFile: function() {
		return ipcRenderer.invoke('pick-video-file');
	},
	pickAudioFile: function() {
		return ipcRenderer.invoke('pick-audio-file');
	},
	pickImageFile: function() {
		return ipcRenderer.invoke('pick-image-file');
	},

	// Text widget import / export.
	readTextFile: function() {
		return ipcRenderer.invoke('read-text-file');
	},
	writeTextFile: function(opts) {
		return ipcRenderer.invoke('write-text-file', opts || {});
	},
	// File > Export Macro / Import Macro (Patcher.exportMacro / importMacro).
	saveMacroFile: function(opts) {
		return ipcRenderer.invoke('save-macro-file', opts || {});
	},
	openMacroFile: function() {
		return ipcRenderer.invoke('open-macro-file');
	},
	// Right-click on a cable (Patcher.cableMenu): resolves to the
	// choice ('toggleValue', 'delete') or null.
	// The toolbar's Pinouts flyout: the diagrams' names, and open one.
	pinoutList: function() { return ipcRenderer.invoke('pinout-list'); },
	// Webhook: call an address and get {status, text} or {error} back.
	webhookFetch: function(url) { return ipcRenderer.invoke('webhook-fetch', String(url)); },
	openPinout: function(i) { ipcRenderer.send('pinout-open', i); },
	cableMenu: function(state) {
		return ipcRenderer.invoke('cable-menu', state || {});
	},
	// Which macro menu items can be used now (Patcher.updateMenuState).
	setMenuState: function(state) {
		ipcRenderer.send('menu-state', state || {});
	},

	// SpeechIn (Apple Speech helper). macOS only - speechAvailable() is
	// false elsewhere. See server/electronApp.js and
	// server/speechHelper/speechhelper.swift.
	speechAvailable: function() {
		return ipcRenderer.invoke('speech-available');
	},
	speechLocales: function() {
		return ipcRenderer.invoke('speech-locales');
	},
	speechWarm: function(wid, locale) {
		return ipcRenderer.invoke('speech-warm', { wid: wid, locale: locale });
	},
	speechStart: function(wid, locale) {
		return ipcRenderer.invoke('speech-start', { wid: wid, locale: locale });
	},
	speechStop: function(wid) {
		return ipcRenderer.invoke('speech-stop', { wid: wid });
	},
	speechQuit: function(wid) {
		return ipcRenderer.invoke('speech-quit', { wid: wid });
	},
	// Returns an unsubscribe function.
	onSpeechResult: function(callback) {
		var listener = function(event, data) { callback(data); };
		ipcRenderer.on('speech-result', listener);
		return function() { ipcRenderer.removeListener('speech-result', listener); };
	},

	// SpeechOut (Apple AVSpeechSynthesizer helper). macOS only -
	// ttsAvailable() is false elsewhere; SpeechOut falls back to
	// window.speechSynthesis. See server/speechHelper/ttshelper.swift.
	ttsAvailable: function() {
		return ipcRenderer.invoke('tts-available');
	},
	ttsVoices: function() {
		return ipcRenderer.invoke('tts-voices');
	},
	ttsSpeak: function(wid, opts) {
		return ipcRenderer.invoke('tts-speak', Object.assign({ wid: wid }, opts));
	},
	ttsStop: function(wid) {
		return ipcRenderer.invoke('tts-stop', { wid: wid });
	},
	ttsQuit: function(wid) {
		return ipcRenderer.invoke('tts-quit', { wid: wid });
	},
	onTtsResult: function(callback) {
		var listener = function(event, data) { callback(data); };
		ipcRenderer.on('tts-result', listener);
		return function() { ipcRenderer.removeListener('tts-result', listener); };
	},

	// LLM widget (Anthropic / Ollama proxy in the main process). See
	// server/llmProxy.js.
	llmKeyStatus: function(provider) {
		return ipcRenderer.invoke('llm-key-status', { provider: provider });
	},
	llmOpenKeysFile: function() {
		return ipcRenderer.invoke('llm-open-keys-file');
	},
	llmModels: function(opts) {
		return ipcRenderer.invoke('llm-models', opts || {});
	},
	llmWarm: function(opts) {
		return ipcRenderer.invoke('llm-warm', opts || {});
	},
	llmComplete: function(opts) {
		return ipcRenderer.invoke('llm-complete', opts || {});
	},
	// Aborts the llmComplete call that was given this requestID.
	llmCancel: function(requestID) {
		return ipcRenderer.invoke('llm-cancel', { requestID: requestID });
	},
	// "Attach document" (PDF/txt/md) - see server/electronApp.js and
	// plans/llm-widget.md's "Document attach" section. Returns
	// {name, path, text, wordCount, truncated} or {name, error} or null
	// (canceled).
	llmPickDocument: function() {
		return ipcRenderer.invoke('llm-pick-document');
	},
	// "Show in Finder" for the attached document. Returns {ok: true} or
	// {error}.
	llmShowDocumentInFolder: function(path) {
		return ipcRenderer.invoke('llm-show-document-in-folder', { path: path });
	},
	// Decide widget (server/llmProxy.js): one /v1/systemone request.
	// {requestID, model, baseURL, state, questions} ->
	// {answers, usage, ms} or {error, code} or {canceled}. llmCancel
	// aborts it.
	decide: function(opts) {
		return ipcRenderer.invoke('decide', opts || {});
	},
	// Installed decision models -> {models: [...]} or {error}.
	decideModels: function(opts) {
		return ipcRenderer.invoke('decide-models', opts || {});
	},
});

// The window <-> server messages (socket.io until 2026-12, see
// plans/socketio-removal.md): app/scripts/IpcSocket.js on this side,
// server/modules/nlMultiClientSync/IpcTransport.js on the other. Each
// message is a name and its data as JSON text.
// Device > Set Up Board (server/boardSetup.js, app/scripts/utils/BoardSetup.js).
contextBridge.exposeInMainWorld('ntkBoardSetup', {
	scan: function() { return ipcRenderer.invoke('board-setup-scan'); },
	// {handled: false} on Windows: the page then uses Web Serial.
	resetToBoot: function() { return ipcRenderer.invoke('board-setup-reset'); },
	// Which port the next navigator.serial.requestPort() gets.
	wantPort: function(kind) { return ipcRenderer.invoke('board-setup-want-port', kind); },
	installCircuitPython: function(root, folder) { return ipcRenderer.invoke('board-setup-install', root, folder); },
	copyFirmware: function(root, folder) { return ipcRenderer.invoke('board-setup-copy', root, folder); },
	// Stops a copy after the file it's on.
	cancelCopy: function() { return ipcRenderer.invoke('board-setup-cancel'); },
	// The WiFi form: a drive board's settings.toml, the example file, and
	// waiting for <name>.local to answer on WiFi.
	readSettings: function(root) { return ipcRenderer.invoke('board-setup-settings-read', root); },
	writeSettings: function(root, text) { return ipcRenderer.invoke('board-setup-settings-write', root, text); },
	exampleSettings: function() { return ipcRenderer.invoke('board-setup-example'); },
	findBoard: function(hostname, ms) { return ipcRenderer.invoke('board-setup-find', hostname, ms); },
	nameInUse: function(hostname, ms) { return ipcRenderer.invoke('board-setup-name-in-use', hostname, ms); },
	// For boards set up over serial (a XIAO ESP32-C6): the firmware files,
	// and CircuitPython's .bin or TinyUF2 for esptool-js.
	firmwareFiles: function(folder) { return ipcRenderer.invoke('board-setup-files', folder); },
	serialImage: function(which) { return ipcRenderer.invoke('board-setup-image', which); },
	onProgress: function(fn) {
		ipcRenderer.removeAllListeners('board-setup-progress');
		ipcRenderer.on('board-setup-progress', function(event, p) { fn(p); });
	},
});

contextBridge.exposeInMainWorld('ntkBridge', {
	send: function(name, json) {
		ipcRenderer.send('ntk:toServer', name, json);
	},
	// One listener for every message from the server: fn(name, json).
	onMessage: function(fn) {
		ipcRenderer.on('ntk:toWindow', function(event, name, json) { fn(name, json); });
	},
});
