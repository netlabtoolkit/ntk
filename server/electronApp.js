
const electron = require('electron');
var Menu = electron.Menu
const app = electron.app;
const BrowserWindow = electron.BrowserWindow;
const dialog = electron.dialog;
const ipcMain = electron.ipcMain;
const shell = electron.shell;
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
// LLM widget's "attach document" feature - pure JS (no native compile,
// unlike @serialport/bindings), so it packages the same as everything else.
const pdfParse = require('pdf-parse');

// Windows, run from a shared or network folder (e.g. a Mac folder shared
// into a virtual machine): the GPU process can't start there, and NTK used
// to quit at launch with no explanation. Turning GPU use off - before the
// app is ready, so it applies to the GPU process's first start - keeps it
// up long enough to say why; the 'ready' handler below then explains and
// offers to quit. See windowsSharedFolder.js.
const sharedLocation = require('./windowsSharedFolder.js')();
const boardSetup = require('./boardSetup.js');
if (sharedLocation) {
	app.disableHardwareAcceleration();
	app.commandLine.appendSwitch('disable-gpu-sandbox');
}

// NTK_PORT: a test launch (NTK_SCRATCH_PATCH, see CLAUDE.md) can use
// its own port, so it runs beside the user's NTK instead of quitting.
const NTK_URL = 'http://localhost:' + (parseInt(process.env.NTK_PORT, 10) || 9001);

// Open a link from the page in the user's browser - only web and mail
// links (2026-12-19). shell.openExternal hands any URL to macOS, so a
// shared patch's link to file://, smb:// or an app's own scheme
// (vscode://, ...) could open local files or start apps.
function openLinkExternally(url) {
	var scheme = String(url || '').split(':')[0].toLowerCase();
	if(scheme === 'http' || scheme === 'https' || scheme === 'mailto') {
		shell.openExternal(url);
	}
	else {
		console.log('Not opening a ' + scheme + ': link from the page');
	}
}
const ntk = require('./netlabServer.js')();
const WiThrottleModel = require('./modules/nlHardware/WiThrottleModel.js');

// LLM widget proxy (Anthropic / Ollama). Registers ipcMain.handle('llm-*').
require('./llmProxy.js')();

// ---- Apple speech helpers (macOS only) ----
// SpeechIn -> speechhelper.swift (SFSpeechRecognizer); SpeechOut ->
// ttshelper.swift (AVSpeechSynthesizer, reaches the Enhanced/Premium
// voices Chromium's speechSynthesis can't). One child process per widget,
// keyed by widget id. On other platforms *Available() is false and the
// widgets fall back (SpeechIn -> "not available", SpeechOut -> browser
// speechSynthesis). The binaries can't run from inside app.asar, so
// packageElectron.js unpacks them; in dev (__dirname = .../server) the
// .replace is a no-op.
function helperPath(name) {
	return path.join(__dirname, 'speechHelper', name)
		.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
}

// Makes a { available, childFor, quit, quitAll } manager for one helper
// binary. `resultChannel` is the ipc channel each JSON line is forwarded
// on (with {wid} added); `onMessage` is an optional main-process hook.
function makeHelperManager(binaryName, resultChannel, onMessage) {
	const binPath = helperPath(binaryName);
	const available = process.platform === 'darwin' && fs.existsSync(binPath);
	const procs = new Map(); // wid -> ChildProcess

	function childFor(wid) {
		let child = procs.get(wid);
		if (child && !child.killed) return child;

		child = spawn(binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
		procs.set(wid, child);

		let buf = '';
		child.stdout.on('data', function(chunk) {
			buf += chunk.toString();
			let nl;
			while ((nl = buf.indexOf('\n')) !== -1) {
				const line = buf.slice(0, nl).trim();
				buf = buf.slice(nl + 1);
				if (!line) continue;
				let msg;
				try { msg = JSON.parse(line); } catch (e) { continue; }
				if (onMessage) onMessage(wid, msg);
				if (msg.type !== 'partial' && msg.type !== 'word' && msg.type !== 'voices') {
					console.log(binaryName + '[' + wid + ']', line);
				}
				if (mainWindow && !mainWindow.isDestroyed()) {
					mainWindow.webContents.send(resultChannel, Object.assign({ wid: wid }, msg));
				}
			}
		});
		child.stderr.on('data', function(chunk) {
			console.log(binaryName + '[' + wid + '] stderr:', chunk.toString().trim());
		});
		child.on('exit', function() { procs.delete(wid); });
		return child;
	}

	function quit(wid) {
		const child = procs.get(wid);
		if (!child) return;
		try { child.stdin.write('quit\n'); } catch (e) {}
		setTimeout(function() { try { child.kill(); } catch (e) {} }, 500);
		procs.delete(wid);
	}

	return {
		available: available,
		childFor: childFor,
		write: function(wid, line) {
			const child = childFor(wid);
			try { child.stdin.write(line + '\n'); return true; } catch (e) { return false; }
		},
		writeExisting: function(wid, line) {
			const child = procs.get(wid);
			if (child) { try { child.stdin.write(line + '\n'); } catch (e) {} }
		},
		quit: quit,
		quitAll: function() { for (const wid of procs.keys()) quit(wid); },
	};
}

// Spawn a throwaway helper just to grab one startup message (the locale
// list / voice list, both reported before any TCC prompt), then quit it.
function queryHelperOnce(binaryName, wantType, key) {
	return new Promise(function(resolve) {
		const child = spawn(helperPath(binaryName), [], { stdio: ['pipe', 'pipe', 'ignore'] });
		let buf = '';
		const done = function(v) { try { child.stdin.write('quit\n'); } catch (e) {} resolve(v || []); };
		const t = setTimeout(function() { done([]); }, 3000);
		child.stdout.on('data', function(c) {
			buf += c.toString();
			let nl;
			while ((nl = buf.indexOf('\n')) !== -1) {
				const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
				try {
					const m = JSON.parse(line);
					if (m.type === wantType) { clearTimeout(t); done(m[key]); return; }
				} catch (e) {}
			}
		});
		child.on('error', function() { clearTimeout(t); done([]); });
	});
}

// --- SpeechIn ---
let sttLocalesCache = null;
const stt = makeHelperManager('speechhelper', 'speech-result', function(wid, msg) {
	if (msg.type === 'locales' && Array.isArray(msg.locales)) sttLocalesCache = msg.locales;
});
ipcMain.handle('speech-available', function() { return stt.available; });
ipcMain.handle('speech-locales', function() {
	if (sttLocalesCache) return sttLocalesCache;
	if (!stt.available) return [];
	return queryHelperOnce('speechhelper', 'locales', 'locales').then(function(v) {
		if (Array.isArray(v) && v.length) sttLocalesCache = v;
		return sttLocalesCache || [];
	});
});
// Spawns the widget's helper ahead of the first press and has it build the
// recognizer for this locale - no mic, no permission prompt (see `warm` in
// speechhelper.swift).
ipcMain.handle('speech-warm', function(event, opts) {
	if (!stt.available) return false;
	return stt.write(opts.wid, 'warm ' + (opts.locale || 'en-US'));
});
ipcMain.handle('speech-start', function(event, opts) {
	if (!stt.available) return false;
	return stt.write(opts.wid, 'start ' + (opts.locale || 'en-US'));
});
ipcMain.handle('speech-stop', function(event, opts) { stt.writeExisting(opts.wid, 'stop'); return true; });
ipcMain.handle('speech-quit', function(event, opts) { stt.quit(opts.wid); return true; });

// --- SpeechOut ---
let ttsVoicesCache = null;
const tts = makeHelperManager('ttshelper', 'tts-result', function(wid, msg) {
	if (msg.type === 'voices' && Array.isArray(msg.voices)) ttsVoicesCache = msg.voices;
});
ipcMain.handle('tts-available', function() { return tts.available; });
ipcMain.handle('tts-voices', function() {
	if (ttsVoicesCache) return ttsVoicesCache;
	if (!tts.available) return [];
	return queryHelperOnce('ttshelper', 'voices', 'voices').then(function(v) {
		if (Array.isArray(v) && v.length) ttsVoicesCache = v;
		return ttsVoicesCache || [];
	});
});
ipcMain.handle('tts-speak', function(event, opts) {
	if (!tts.available) return false;
	return tts.write(opts.wid, 'speak ' + JSON.stringify({
		text: opts.text || '',
		voice: opts.voice || '',
		rate: opts.rate,
		pitch: opts.pitch,
		volume: opts.volume,
	}));
});
ipcMain.handle('tts-stop', function(event, opts) { tts.writeExisting(opts.wid, 'stop'); return true; });
ipcMain.handle('tts-quit', function(event, opts) { tts.quit(opts.wid); return true; });

app.on('will-quit', function() { stt.quitAll(); tts.quitAll(); });

// Stop the trains NTK is driving before quitting - a dropped connection
// leaves them running on the command station. The quit waits a moment
// for the stop / release lines to go out, then goes ahead.
var dccStopped = false;
app.on('before-quit', function(event) {
	if (dccStopped) { return; }
	dccStopped = true;
	if (WiThrottleModel.stopAll(function() { app.quit(); })) {
		event.preventDefault();
	}
});

var pickFile = async function(dialogName, extensions) {
	var result = await dialog.showOpenDialog(mainWindow, {
		properties: ['openFile'],
		filters: [{ name: dialogName, extensions: extensions }],
	});

	if (result.canceled || result.filePaths.length === 0) {
		return null;
	}

	return result.filePaths[0];
};

ipcMain.handle('pick-video-file', function() {
	return pickFile('Videos', ['mp4', 'mov', 'm4v', 'webm', 'ogv']);
});
ipcMain.handle('pick-audio-file', function() {
	return pickFile('Audio', ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac']);
});
ipcMain.handle('pick-image-file', function() {
	return pickFile('Images', ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp']);
});

// Text widget: import a plain-text file, export text to one.
ipcMain.handle('read-text-file', async function() {
	var result = await dialog.showOpenDialog(mainWindow, {
		properties: ['openFile'],
		filters: [
			{ name: 'Text', extensions: ['md', 'txt', 'markdown', 'text', 'json', 'csv', 'html', 'xml', 'rtf'] },
			{ name: 'All files', extensions: ['*'] },
		],
	});
	if (result.canceled || !result.filePaths.length) { return null; }
	try {
		return { name: path.basename(result.filePaths[0]), text: fs.readFileSync(result.filePaths[0], 'utf8') };
	} catch (e) {
		return { error: e.message };
	}
});

ipcMain.handle('write-text-file', async function(event, opts) {
	opts = opts || {};
	var result = await dialog.showSaveDialog(mainWindow, {
		defaultPath: opts.defaultName || 'text.md',
		filters: [
			{ name: 'Markdown', extensions: ['md'] },
			{ name: 'Text', extensions: ['txt'] },
			{ name: 'All files', extensions: ['*'] },
		],
	});
	if (result.canceled || !result.filePath) { return { canceled: true }; }
	try {
		fs.writeFileSync(result.filePath, String(opts.text != null ? opts.text : ''), 'utf8');
		return { path: result.filePath };
	} catch (e) {
		return { error: e.message };
	}
});

// Macros (plans/macro-widget.md): File > Export Macro saves the selected
// macro, with everything inside it, to a .ntkmacro file; Import Macro
// adds one to the open patch. The file is a copy as Copy makes it.
ipcMain.handle('save-macro-file', async function(event, opts) {
	opts = opts || {};
	var result = await dialog.showSaveDialog(mainWindow, {
		defaultPath: opts.defaultName || 'macro.ntkmacro',
		filters: [{ name: 'NTK macro', extensions: ['ntkmacro'] }],
	});
	if (result.canceled || !result.filePath) { return { canceled: true }; }
	try {
		fs.writeFileSync(result.filePath, String(opts.text != null ? opts.text : ''), 'utf8');
		return { path: result.filePath };
	} catch (e) {
		return { error: e.message };
	}
});
// Dim the macro menu items that can't be used right now: the page
// sends {makeMacro, unpackMacro, exportMacro} whenever the selection or
// the level showing changes (Patcher.updateMenuState).
// Right-click on a cable (Patcher.cableMenu).
ipcMain.handle('cable-menu', function(event, state) {
	return new Promise(function(resolve) {
		var chosen = null;
		var menu = Menu.buildFromTemplate([
			{ label: "Show Value", type: "checkbox", checked: !!(state && state.showValue), click: function() { chosen = 'toggleValue'; } },
			{ type: "separator" },
			{ label: "Delete Cable", click: function() { chosen = 'delete'; } },
		]);
		menu.popup({
			window: BrowserWindow.fromWebContents(event.sender),
			// A click runs before or after the close, by platform.
			callback: function() { setTimeout(function() { resolve(chosen); }, 30); },
		});
	});
});
ipcMain.on('menu-state', function(event, state) {
	var menu = Menu.getApplicationMenu();
	if (!menu || !state) { return; }
	['makeMacro', 'unpackMacro', 'exportMacro'].forEach(function(id) {
		var item = menu.getMenuItemById(id);
		if (item && state[id] !== undefined) { item.enabled = !!state[id]; }
	});
});
ipcMain.handle('open-macro-file', async function() {
	var result = await dialog.showOpenDialog(mainWindow, {
		properties: ['openFile'],
		filters: [{ name: 'NTK macro', extensions: ['ntkmacro'] }, { name: 'All files', extensions: ['*'] }],
	});
	if (result.canceled || !result.filePaths.length) { return null; }
	try {
		return { name: path.basename(result.filePaths[0]), text: fs.readFileSync(result.filePaths[0], 'utf8') };
	} catch (e) {
		return { error: e.message };
	}
});

// LLM widget: attach a PDF or plain-text file. Extracted ONCE here (not
// re-read on every send - see plans/llm-widget.md's "Document attach"
// section) and the resulting plain text is handed back directly, the
// same shape read-text-file already returns, so it can be stored right
// on the widget model like any other text field.
var LLM_DOCUMENT_MAX_FILE_BYTES = 25 * 1024 * 1024; // reject before attempting to parse
var LLM_DOCUMENT_MAX_WORDS = 20000; // ~ comfortably inside any current model's context

function llmNormalizeExtractedText(text) {
	return String(text || '')
		.replace(/[ \t]+\n/g, '\n')  // trailing spaces left by some PDF layouts
		.replace(/\n{3,}/g, '\n\n')  // collapse runs of blank lines
		.trim();
}

function llmTruncateWords(text, maxWords) {
	var words = text.split(/\s+/).filter(Boolean);
	if (words.length <= maxWords) {
		return { text: text, wordCount: words.length, truncated: false };
	}
	return { text: words.slice(0, maxWords).join(' '), wordCount: maxWords, truncated: true };
}

async function llmExtractDocumentText(filePath) {
	if (/\.pdf$/i.test(filePath)) {
		var result = await pdfParse(fs.readFileSync(filePath));
		return result.text || '';
	}
	return fs.readFileSync(filePath, 'utf8'); // txt / md / markdown / text
}

ipcMain.handle('llm-pick-document', async function() {
	var result = await dialog.showOpenDialog(mainWindow, {
		properties: ['openFile'],
		filters: [
			{ name: 'Document', extensions: ['pdf', 'txt', 'md', 'markdown', 'text'] },
			{ name: 'All files', extensions: ['*'] },
		],
	});
	if (result.canceled || !result.filePaths.length) { return null; }

	var filePath = result.filePaths[0];
	var name = path.basename(filePath);

	try {
		var stat = fs.statSync(filePath);
		if (stat.size > LLM_DOCUMENT_MAX_FILE_BYTES) {
			return { name: name, error: 'File is too large (' + Math.round(stat.size / 1e6) + ' MB) - try a smaller document.' };
		}
	} catch (e) { /* fall through - the read below reports a clearer error */ }

	var raw;
	try {
		raw = await llmExtractDocumentText(filePath);
	} catch (e) {
		return { name: name, error: 'Could not read this file: ' + e.message };
	}

	var normalized = llmNormalizeExtractedText(raw);
	if (!normalized) {
		var reason = /\.pdf$/i.test(filePath)
			? 'this PDF is likely scanned/image-only'
			: 'the file appears to be empty';
		return { name: name, error: 'No extractable text found - ' + reason + '.' };
	}

	var capped = llmTruncateWords(normalized, LLM_DOCUMENT_MAX_WORDS);
	return { name: name, path: filePath, text: capped.text, wordCount: capped.wordCount, truncated: capped.truncated };
});

// "Show in Finder" for the currently-attached document. documentPath is
// kept only for this convenience button - the extracted documentText
// (see above) is what actually rides in the saved patch and the
// assembled prompt, so a moved/deleted source file breaks nothing but
// this one button.
ipcMain.handle('llm-show-document-in-folder', function(event, opts) {
	opts = opts || {};
	if (!opts.path || !fs.existsSync(opts.path)) {
		return { error: 'File no longer exists at that location.' };
	}
	shell.showItemInFolder(opts.path);
	return { ok: true };
});

var mainWindow = null;

// Edit > Cut / Copy / Paste / Select All: the patch's (widgets, as
// JSON text on the clipboard, so they paste into another patch) unless
// you're typing in a field or have no widgets selected - then the
// usual text editing (Patcher.clipboardAction).
function editClipboard(kind) {
	if(!mainWindow) { return; }
	var contents = mainWindow.webContents,
		text = kind === 'paste' ? electron.clipboard.readText() : undefined;
	contents.executeJavaScript(
		"window.app && window.app.clipboardAction ? window.app.clipboardAction(" + JSON.stringify(kind) + ", " + JSON.stringify(text === undefined ? null : text) + ") : false"
	).then(function(result) {
		if(typeof result === 'string') {
			electron.clipboard.writeText(result);
		}
		else if(result !== true) {
			contents[kind]();
		}
	}).catch(function() { contents[kind](); });
}

// Edit > Undo / Redo: see the menu below.
function editHistory(kind) {
	if(!mainWindow) { return; }
	mainWindow.webContents.executeJavaScript(
		"window.app && window.app.undoOrText ? window.app.undoOrText('" + kind + "') : document.execCommand('" + kind + "'); true;"
	).catch(function() {});
}

// Save-and-quit on SIGUSR2, for buildScripts/rebuildRelaunch.sh: Claude
// rebuilds after a change and reopens NTK, so the patch is saved without
// the "Save changes?" prompt. If the save fails, NTK stays open and says
// so, and the script stops without building. Set up in createWindow.
var saveAndQuit = null;
process.on('SIGUSR2', function() {
	if (saveAndQuit) { saveAndQuit(); } else { app.quit(); }
});

// Help > Board Pinouts windows, by image path.
var pinoutWindows = {};


// Quit when all windows are closed.
app.on('window-all-closed', function() {
	app.quit();
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
app.on('ready', function() {

  if (sharedLocation) {
	  var sharedChoice = dialog.showMessageBoxSync({
		  type: 'warning',
		  buttons: ['Quit', 'Try Anyway'],
		  defaultId: 0,
		  cancelId: 0,
		  message: "NTK can't run from a shared folder",
		  detail: 'NTK is running from ' + sharedLocation + ', a network or shared folder - ' +
			  'for example a Mac folder shared into a virtual machine. NTK usually quits at once when run from there.\n\n' +
			  "Copy the whole NTK folder to this PC's own drive - the Desktop, or C:\\Users\\<you>\\NTK - " +
			  'and run NTK.exe from there.',
	  });
	  if (sharedChoice === 0) {
		  app.quit();
		  return;
	  }
  }

  // The window opens where it was last closed (asked for 2026-12-01),
  // saved as windowBounds in ntk-prefs.json - see saveWindowBounds
  // below. Read here, before the rest of the prefs are loaded, because
  // the window needs its place when it's created. A saved place that's
  // no longer on any screen (a monitor since unplugged) is ignored, and
  // the window opens at the default size, centred.
  var savedBounds = null;
  try {
	  var b = (JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'ntk-prefs.json'), 'utf8')) || {}).windowBounds;
	  if(b && [b.x, b.y, b.width, b.height].every(function(n) { return typeof n === 'number' && isFinite(n); }) &&
		 b.width >= 400 && b.height >= 300) {
		  // At least 100 x 50 of the title bar has to be on a screen,
		  // so the window can still be grabbed and moved.
		  var onScreen = electron.screen.getAllDisplays().some(function(d) {
			  var wa = d.workArea;
			  var overlapX = Math.min(b.x + b.width, wa.x + wa.width) - Math.max(b.x, wa.x);
			  var overlapY = Math.min(b.y + 50, wa.y + wa.height) - Math.max(b.y, wa.y);
			  return overlapX >= 100 && overlapY >= 50;
		  });
		  if(onScreen) { savedBounds = b; }
	  }
  } catch(e) {
	  // no prefs saved yet
  }

  mainWindow = new BrowserWindow({
	  width: savedBounds ? savedBounds.width : 1024,
	  height: savedBounds ? savedBounds.height : 768,
	  x: savedBounds ? savedBounds.x : undefined,
	  y: savedBounds ? savedBounds.y : undefined,
	  title: "NTK",
	  // Windows/Linux: keep the menu bar showing. true hid it until Alt
	  // was pressed, and again after the next click - read as "the menu
	  // bar isn't always visible" (#159). macOS ignores this.
	  autoHideMenuBar: false,
	  webPreferences: {
		  nodeIntegration: false,
		  contextIsolation: true,
		  preload: path.join(__dirname, 'preload.js'),
	  },
  });

  // A test launch (NTK_SCRATCH_PATCH set - see askAboutUnsavedEdits)
  // says so in its title bar, so nobody mistakes it for their own NTK
  // and starts working in it. The page's <title> would replace it, so
  // that update is blocked.
  if(process.env.NTK_SCRATCH_PATCH) {
	  mainWindow.setTitle('NTK – TEST RUN (Claude)');
	  mainWindow.on('page-title-updated', function(e) { e.preventDefault(); });
	  // macOS won't colour the title bar, so the page gets an orange
	  // border and an orange strip along the bottom instead - neither
	  // takes clicks. Re-applied on every load (a reload drops it).
	  mainWindow.webContents.on('did-finish-load', function() {
		  mainWindow.webContents.insertCSS(
			  'html::after { content: ""; position: fixed; top: 0; right: 0; bottom: 0; left: 0; border: 5px solid #ff8c00; pointer-events: none; z-index: 2147483647; }' +
			  'html::before { content: "TEST RUN (Claude) - not your NTK"; position: fixed; left: 0; right: 0; bottom: 0; padding: 3px 0; background: #ff8c00; color: #000; font: bold 12px sans-serif; text-align: center; pointer-events: none; z-index: 2147483647; }'
		  );
	  });
  }

  // Explicit camera/mic permission handling, rather than relying on
  // Electron's own default behavior for unhandled permission requests -
  // this window only ever loads our own bundled local server
  // (localhost:9001, never third-party/remote content), so unconditionally
  // granting 'media' here is safe. Added after a real bug: PoseRecog's
  // camera worked on first use, but unchecking its "active" box (stopping
  // all tracks) and re-checking it (a fresh getUserMedia() call) failed
  // outright with "Permission denied" and no OS dialog at all the second
  // time - both setPermissionRequestHandler (the async "grant a NEW
  // request" path) and setPermissionCheckHandler (the synchronous "is this
  // CURRENTLY permitted" path Chromium also consults internally) need to
  // agree, or a stale/inconsistent default on one of the two paths can
  // silently deny a later request without ever prompting.
  //
  // 'fullscreen' is on the same list: the ToolBar's Full Screen button
  // calls element.requestFullscreen(), which Chromium gates behind this
  // same permission - unhandled, it was being denied here too.
  //
  // 'serial' is Web Serial, for Device > Set Up Board (server/
  // boardSetup.js picks the port; the page never sees a picker).
  var allowedPermissions = { media: true, fullscreen: true, serial: true };
  mainWindow.webContents.session.setPermissionRequestHandler(function(webContents, permission, callback) {
	  callback(allowedPermissions[permission] === true);
  });
  mainWindow.webContents.session.setPermissionCheckHandler(function(webContents, permission) {
	  return allowedPermissions[permission] === true;
  });
  mainWindow.webContents.session.setDevicePermissionHandler(function(details) {
	  return details.deviceType === 'serial';
  });
  boardSetup.attach(ipcMain, mainWindow);

  // A dev build empties the HTTP cache before loading: after an
  // `npm run build`, Chromium kept serving the old widget JS from it,
  // so a rebuilt change seemed not to work until View > Force Reload
  // (2026-12-14). Only the HTTP cache - localStorage (the saved device
  // address etc.) is untouched. A packaged app's files never change
  // under it, so it keeps its cache.
  if(app.isPackaged) {
	  mainWindow.loadURL(NTK_URL);
  }
  else {
	  mainWindow.webContents.session.clearCache().then(function() {
		  mainWindow.loadURL(NTK_URL);
	  }, function() {
		  mainWindow.loadURL(NTK_URL);
	  });
  }

  // Widget help links (target="_blank") should open in the user's real
  // browser, not get silently denied (Electron's default for
  // window.open/target=_blank) or load inside a chromeless BrowserWindow.
  mainWindow.webContents.setWindowOpenHandler(function(details) {
	  openLinkExternally(details.url);
	  return {action: 'deny'};
  });
  // A link without target=_blank (an HTML or Text widget's) would load
  // in NTK's own window and replace the patch - open it in the browser
  // instead, and stay on NTK.
  mainWindow.webContents.on('will-navigate', function(event, url) {
	  if(url.indexOf(NTK_URL) === 0) { return; }
	  event.preventDefault();
	  openLinkExternally(url);
  });

  // "Save changes?" when the window closes (Cmd+Q or the close button)
  // with edits since the last save - they used to be lost silently,
  // since only File > Save writes currentPatch.ntk (2026-10-29). The
  // page keeps window.app.patchDirty (Patcher.js's trackUnsavedEdits).
  // A page that doesn't answer within 2s - hung, crashed, still
  // loading - lets the window close rather than trapping the user.
  var closeConfirmed = false;
  var asking = false;
  var askAboutUnsavedEdits = async function() {
	  // A test launch (NTK_SCRATCH_PATCH set: an automated run working on
	  // a scratch patch, not the user's) closes without asking.
	  if(process.env.NTK_SCRATCH_PATCH) {
		  return true;
	  }
	  var withTimeout = function(promise, ms, fallback) {
		  return Promise.race([promise, new Promise(function(resolve) { setTimeout(function() { resolve(fallback); }, ms); })]);
	  };
	  var dirty = await withTimeout(
		  mainWindow.webContents.executeJavaScript('!!(window.app && window.app.patchDirty)').catch(function() { return false; }),
		  2000, false);
	  if(!dirty) {
		  return true;
	  }
	  var choice = await dialog.showMessageBox(mainWindow, {
		  type: 'question',
		  buttons: ['Save', "Don't Save", 'Cancel'],
		  defaultId: 0,
		  cancelId: 2,
		  message: 'Save changes to your patch before quitting?',
		  detail: "If you don't save, the changes you made since your last save will be lost.",
	  });
	  if(choice.response === 2) {
		  return false;
	  }
	  if(choice.response === 1) {
		  return true;
	  }
	  var saved = await withTimeout(
		  mainWindow.webContents.executeJavaScript('window.app.savePatchAndWait ? window.app.savePatchAndWait() : false').catch(function() { return false; }),
		  7000, false);
	  if(saved) {
		  return true;
	  }
	  var retry = await dialog.showMessageBox(mainWindow, {
		  type: 'warning',
		  buttons: ['Quit Anyway', 'Cancel'],
		  defaultId: 1,
		  cancelId: 1,
		  message: "Your patch couldn't be saved.",
		  detail: 'Choose Cancel to keep NTK open, then try File > Save or Export.',
	  });
	  return retry.response === 0;
  };
  saveAndQuit = async function() {
	  if(!mainWindow) { app.quit(); return; }
	  var saved = await Promise.race([
		  mainWindow.webContents.executeJavaScript('window.app.savePatchAndWait ? window.app.savePatchAndWait() : false').catch(function() { return false; }),
		  new Promise(function(resolve) { setTimeout(function() { resolve(false); }, 7000); }),
	  ]);
	  if(!saved) {
		  dialog.showMessageBox(mainWindow, {
			  type: 'warning',
			  message: "NTK couldn't save your patch, so it was not rebuilt.",
			  detail: 'It is still open. Try File > Save, then ask for the rebuild again.',
		  });
		  return;
	  }
	  closeConfirmed = true;
	  app.quit();
  };
  mainWindow.on('close', function(e) {
	  saveWindowBounds();
	  if(closeConfirmed) {
		  return;
	  }
	  // Decided asynchronously; preventing the close also cancels a
	  // Cmd+Q quit in progress, which is re-issued below if confirmed.
	  e.preventDefault();
	  if(asking) {
		  return;
	  }
	  asking = true;
	  askAboutUnsavedEdits().then(function(ok) {
		  asking = false;
		  if(ok && mainWindow) {
			  closeConfirmed = true;
			  mainWindow.close();
		  }
	  });
  });

  // Emitted when the window is closed.
  mainWindow.on('closed', function() {
    mainWindow = null;
    // Pinout windows would otherwise keep the app open with no canvas.
    Object.keys(pinoutWindows).forEach(function(file) { pinoutWindows[file].close(); });
  });


  // View > Show DCC Widgets (2026-11-12): the DCC category is hidden
  // from the Add Widgets panel unless this is ticked - not all of the
  // DCC widgets exist yet, and they'd confuse a new user. Patches that
  // contain DCC widgets still load and run either way. The setting
  // lives in ntk-prefs.json in userData, and is handed to the page on
  // every load (window.ntkShowDCC, read by ToolBar.js) and on every
  // change (the ToolBar:showDCC event).
  var prefsPath = path.join(app.getPath('userData'), 'ntk-prefs.json');
  var prefs = {};
  try {
	  prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8')) || {};
  } catch(e) {
	  // no prefs saved yet
  }
  // View > Appearance: 'system' (default - follows the Mac's or Windows'
  // light/dark setting), 'light' or 'dark'. nativeTheme.themeSource
  // drives prefers-color-scheme, which app/styles/darkMode.scss
  // follows, so the page switches straight away. Saved in prefs.
  // Asked for 2026-11-30, e.g. light on a projector from a dark laptop.
  var APPEARANCES = ['system', 'light', 'dark'];
  var savePrefs = function() {
	  try {
		  fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2));
	  } catch(e) {
		  console.log('Could not save ' + prefsPath + ':', e.message);
	  }
  };
  // The window's place and size, for the next launch (see savedBounds
  // above). Saved when it's moved or resized (after a short pause, as
  // resizing sends many events) and when it closes, so a crash doesn't
  // lose it. Not for a test launch, which would move the user's own
  // NTK to wherever the test window was. Full screen and maximized are
  // left out: the bounds kept are the normal ones.
  var boundsTimer = null;
  var saveWindowBounds = function() {
	  clearTimeout(boundsTimer);
	  if(process.env.NTK_SCRATCH_PATCH || !mainWindow || mainWindow.isDestroyed()) { return; }
	  if(mainWindow.isFullScreen() || mainWindow.isMinimized()) { return; }
	  prefs.windowBounds = mainWindow.getNormalBounds();
	  savePrefs();
  };
  var saveWindowBoundsSoon = function() {
	  clearTimeout(boundsTimer);
	  boundsTimer = setTimeout(saveWindowBounds, 500);
  };
  mainWindow.on('move', saveWindowBoundsSoon);
  mainWindow.on('resize', saveWindowBoundsSoon);

  electron.nativeTheme.themeSource = APPEARANCES.indexOf(prefs.appearance) !== -1 ? prefs.appearance : 'system';
  var appearanceItem = function(label, value) {
	  return { label: label, type: "radio", checked: electron.nativeTheme.themeSource === value, click: function() {
		  electron.nativeTheme.themeSource = value;
		  prefs.appearance = value;
		  savePrefs();
	  }};
  };
  var sendShowDCC = function() {
	  if(!mainWindow || mainWindow.isDestroyed()) { return; }
	  var show = !!prefs.showDCC;
	  mainWindow.webContents.executeJavaScript(
		  "window.ntkShowDCC = " + show + ";" +
		  "if(window.app && window.app.vent) { window.app.vent.trigger('ToolBar:showDCC', " + show + "); }"
	  ).catch(function() {});
  };
  mainWindow.webContents.on('did-finish-load', sendShowDCC);
  // View > Show Dot Grid (on by default): the canvas's dots. A class
  // on <html>, so it's set before the page draws (patcher.scss).
  var sendDotGrid = function() {
	  if(!mainWindow || mainWindow.isDestroyed()) { return; }
	  mainWindow.webContents.executeJavaScript(
		  "document.documentElement.classList.toggle('noDotGrid', " + !!prefs.hideDotGrid + "); true;"
	  ).catch(function() {});
  };
  mainWindow.webContents.on('did-finish-load', sendDotGrid);
  // View > Snap to Grid (on by default): dragged widgets land on the
  // dots; holding Cmd while dragging moves freely (WidgetMulti).
  var sendSnap = function() {
	  if(!mainWindow || mainWindow.isDestroyed()) { return; }
	  mainWindow.webContents.executeJavaScript(
		  "window.ntkSnapToGrid = " + !prefs.noSnapToGrid + "; true;"
	  ).catch(function() {});
  };
  mainWindow.webContents.on('did-finish-load', sendSnap);
  var arrangeItem = function(label, kind) {
	  return { label: label, click: function() {
		  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.arrange && window.app.arrange('" + kind + "'); true;").catch(function() {}); }
	  }};
  };
  // View > Zoom Out / Zoom In (Patcher.setZoom, plans/canvas-zoom.md).
  var canvasZoom = function(kind) {
	  if(!mainWindow || mainWindow.isDestroyed()) { return; }
	  mainWindow.webContents.executeJavaScript(
		  "window.app && window.app.canvasZoom && window.app.canvasZoom('" + kind + "'); true;"
	  ).catch(function() {});
  };

  // Built dynamically from whatever .ntk/.json files are in examplePatches -
  // adding a new example is just dropping a file in that folder, no menu
  // code changes needed. Each subfolder becomes a submenu (folders first,
  // then patches, both A-Z); hidden files and folders with no patches in
  // them are skipped.
  var examplePatchesDir = path.join(__dirname, 'examplePatches');
  var byName = function(a, b) { return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }); };
  // A menu of the files in dir whose names match pattern (folders first,
  // then files, A-Z); onClick gets the file's full path.
  var buildFileMenu = function(dir, pattern, onClick, depth) {
	  var entries = fs.readdirSync(dir, { withFileTypes: true })
		  .filter(function(entry) { return entry.name.charAt(0) !== '.'; });
	  var folders = [], files = [];
	  entries.forEach(function(entry) {
		  var full = path.join(dir, entry.name);
		  if(entry.isDirectory()) {
			  if(depth >= 4) { return; }
			  var submenu = buildFileMenu(full, pattern, onClick, depth + 1);
			  if(submenu.length) { folders.push({ label: entry.name, submenu: submenu }); }
		  } else if(pattern.test(entry.name)) {
			  files.push({
				  label: entry.name.replace(pattern, ''),
				  click: function() { onClick(full); }
			  });
		  }
	  });
	  folders.sort(function(a, b) { return byName(a.label, b.label); });
	  files.sort(function(a, b) { return byName(a.label, b.label); });
	  return folders.concat(files);
  };
  var openExample = function(file) {
	  if(mainWindow) {
		  var patchJSON = fs.readFileSync(file, 'utf8');
		  // A macro (examplePatches/Macros) goes into the open patch,
		  // as File > Import Macro does, instead of replacing it.
		  if(/\.ntkmacro$/i.test(file)) {
			  mainWindow.webContents.executeJavaScript(
				  "window.app.insertMacroText && window.app.insertMacroText(" + JSON.stringify(patchJSON) + ", " + JSON.stringify(path.basename(file)) + "); true;"
			  ).catch(function() {});
			  return;
		  }
		  // Loads into the UI without touching the user's saved
		  // currentPatch.ntk (loadPatch's second "save" arg is
		  // omitted/falsy) - same as opening a file shouldn't
		  // silently overwrite your last save.
		  mainWindow.webContents.executeJavaScript(
			  "window.app.vent.trigger('ToolBar:loadPatch', " + JSON.stringify(patchJSON) + "); true;"
		  ).catch(function() {});
	  }
  };
  var exampleMenuItems = [];
  try {
	  // .json too: Export saves a patch as .json, and an exported patch
	  // dropped in here didn't show (2026-11-30).
	  // .ntkmacro: the Macros folder's macros, added to the open patch.
	  exampleMenuItems = buildFileMenu(examplePatchesDir, /\.(ntk|json|ntkmacro)$/i, openExample, 0);
  } catch(e) {
	  // examplePatches directory missing - fall through to the empty-list case below
  }

  // Help > Board Pinouts: the same, for the diagrams in assets/pinouts.
  // Each opens in its own window, sized to the picture (at most 85% of
  // the screen). An ordinary window: clicking NTK puts it behind
  // (Phil, 2026-12-24 - it used to float above NTK). Opening one that's
  // open just brings it forward.
  var pinoutsDir = path.join(__dirname, 'assets', 'pinouts');
  var openPinout = function(file) {
	  if(pinoutWindows[file]) { pinoutWindows[file].focus(); return; }
	  var area = electron.screen.getPrimaryDisplay().workAreaSize;
	  var size = electron.nativeImage.createFromPath(file).getSize();
	  if(!size.width || !size.height) { size = { width: 700, height: 800 }; }  // svg, pdf
	  var scale = Math.min(1, area.width * 0.85 / size.width, area.height * 0.85 / size.height);
	  var win = new BrowserWindow({
		  width: Math.round(size.width * scale),
		  height: Math.round(size.height * scale),
		  title: path.basename(file).replace(/\.[^.]+$/, ''),
		  useContentSize: true,  // the picture, not the title bar, gets the size
		  backgroundColor: '#ffffff',
		  webPreferences: { plugins: true },  // Chromium's PDF viewer
	  });
	  win.on('page-title-updated', function(e) { e.preventDefault(); });
	  win.setMenuBarVisibility(false);
	  win.loadURL(require('url').pathToFileURL(file).href);
	  pinoutWindows[file] = win;
	  win.on('closed', function() { delete pinoutWindows[file]; });
  };
  var pinoutMenuItems = [];
  try {
	  pinoutMenuItems = buildFileMenu(pinoutsDir, /\.(png|jpe?g|gif|svg|webp|pdf)$/i, openPinout, 0);
  } catch(e) {
	  // assets/pinouts missing - fall through to the empty-list case below
  }
  // The XIAO boards first, the Pico last (Phil, 2026-12-29).
  pinoutMenuItems.sort(function(a, b) { return /pico/i.test(a.label) - /pico/i.test(b.label); });
  if(pinoutMenuItems.length === 0) {
	  pinoutMenuItems = [{ label: "No pinouts found", enabled: false }];
  }
  // The toolbar's Pinouts button (ToolBar.js) shows these in its own
  // flyout, on hover: the list, then open one by its place in the list.
  var pinoutFiles = [];
  try {
	  pinoutFiles = fs.readdirSync(pinoutsDir)
		  .filter(function(n) { return n.charAt(0) !== '.' && /\.(png|jpe?g|gif|svg|webp|pdf)$/i.test(n); })
		  .sort(function(a, b) { return (/pico/i.test(a) - /pico/i.test(b)) || byName(a, b); })
		  .map(function(n) { return path.join(pinoutsDir, n); });
  } catch(e) {}
  ipcMain.removeHandler('pinout-list');
  ipcMain.handle('pinout-list', function() {
	  return pinoutFiles.map(function(f) { return path.basename(f).replace(/\.[^.]+$/, ''); });
  });
  // Webhook: call its address from here, not the page, so the reply
  // can be read (the page can only send blind: most devices and
  // services don't send CORS headers). Only http(s); the reply is cut
  // at 64 KB; 10 s timeout.
  ipcMain.removeHandler('webhook-fetch');
  ipcMain.handle('webhook-fetch', async function(event, url) {
	  if(typeof url !== 'string' || !/^https?:\/\//i.test(url)) { return {error: 'not an http address'}; }
	  var controller = new AbortController();
	  var timer = setTimeout(function() { controller.abort(); }, 10000);
	  try {
		  var res = await fetch(url, {signal: controller.signal, cache: 'no-store', redirect: 'follow'});
		  var text = await res.text();
		  return {status: res.status, text: text.length > 65536 ? text.slice(0, 65536) : text};
	  } catch(e) {
		  return {error: controller.signal.aborted ? 'timed out' : String(e && e.message || e)};
	  } finally {
		  clearTimeout(timer);
	  }
  });
  ipcMain.removeAllListeners('pinout-open');
  ipcMain.on('pinout-open', function(event, i) {
	  if(pinoutFiles[i]) { openPinout(pinoutFiles[i]); }
  });

  if(exampleMenuItems.length === 0) {
	  exampleMenuItems = [{ label: "No examples found", enabled: false }];
  }

  // Create the Application's main menu
  var template = [{
	  label: "Application",
	  submenu: [
		  { label: "About Application", role: "about" },
		  { type: "separator" },
		  { label: "Quit", accelerator: "Command+Q", click: function() { app.quit(); }}
	  ]}, {
		  label: "File",
		  submenu: [
			  { label: "Save", accelerator: "CmdOrCtrl+S", click: function() {
				  if(mainWindow) {
					  // "true" at the end: executeJavaScript sends the last
					  // value back to this process, and trigger() returns
					  // the event bus, which can't be copied across - every
					  // Cmd+S logged "An object could not be cloned".
					  mainWindow.webContents.executeJavaScript("window.app.vent.trigger('ToolBar:savePatch'); true;").catch(function() {});
				  }
			  }},
			  { type: "separator" },
			  // Same as the toolbar's Import and Export buttons - these
			  // click them, so monitoring blocks, the file dialog and the
			  // download all behave the same. userGesture (the second
			  // argument) lets the click open the file picker.
			  { label: "Import…", accelerator: "CmdOrCtrl+O", click: function() {
				  if(mainWindow) {
					  mainWindow.webContents.executeJavaScript("(function(){ var b = document.querySelector('.loadPatch'); if(b) { b.click(); } return true; })()", true).catch(function() {});
				  }
			  }},
			  { label: "Export…", accelerator: "CmdOrCtrl+E", click: function() {
				  if(mainWindow) {
					  mainWindow.webContents.executeJavaScript("(function(){ var b = document.querySelector('.downloadPatch'); if(b) { b.click(); } return true; })()", true).catch(function() {});
				  }
			  }},
			  { type: "separator" },
			  // A selected macro to its own file, and back into a patch
			  // (Patcher.exportMacro / importMacro).
			  { label: "Export Macro…", id: "exportMacro", enabled: false, click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.exportMacro && window.app.exportMacro(); true;").catch(function() {}); }
			  }},
			  { label: "Import Macro…", click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.importMacro && window.app.importMacro(); true;").catch(function() {}); }
			  }},
			  { type: "separator" },
			  { label: "Open Example", submenu: exampleMenuItems }
		  ]}, {
		  label: "Edit",
		  submenu: [
			  // The patch's undo, or a text field's own when you're typing
			  // in one (Patcher.setupUndo's window.app.undoOrText).
			  { label: "Undo", accelerator: "CmdOrCtrl+Z", click: function() { editHistory('undo'); }},
			  { label: "Redo", accelerator: "Shift+CmdOrCtrl+Z", click: function() { editHistory('redo'); }},
			  { type: "separator" },
			  { label: "Duplicate", accelerator: "CmdOrCtrl+D", click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.duplicateSelected && window.app.duplicateSelected(); true;").catch(function() {}); }
			  }},
			  // Lay the patch (or the selection) out by signal flow
			  // (Patcher.tidyUp, plans/canvas-tidy.md).
			  { label: "Tidy Up", accelerator: "Shift+CmdOrCtrl+T", click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.tidyUp && window.app.tidyUp(); true;").catch(function() {}); }
			  }},
			  // The selected widgets go inside a new macro (Patcher.makeMacro,
			  // plans/macro-widget.md).
			  { label: "Make Macro", id: "makeMacro", enabled: false, accelerator: "Shift+CmdOrCtrl+M", click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.makeMacro && window.app.makeMacro(); true;").catch(function() {}); }
			  }},
			  // Everything in a macro back out, the macro removed
			  // (Patcher.unpackMacro).
			  { label: "Unpack Macro", id: "unpackMacro", enabled: false, accelerator: "Shift+CmdOrCtrl+U", click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.unpackMacro && window.app.unpackMacro(); true;").catch(function() {}); }
			  }},
			  // Line up or evenly space the selected widgets
			  // (Patcher.arrange, plans/canvas-tidy.md step 3).
			  { label: "Align", submenu: [
				  arrangeItem("Align Tops", 'tops'),
				  arrangeItem("Align Left Edges", 'lefts'),
				  { type: "separator" },
				  arrangeItem("Distribute Horizontally", 'spreadX'),
				  arrangeItem("Distribute Vertically", 'spreadY')
			  ]},
			  { type: "separator" },
			  { label: "Cut", accelerator: "CmdOrCtrl+X", click: function() { editClipboard("cut"); }},
			  { label: "Copy", accelerator: "CmdOrCtrl+C", click: function() { editClipboard("copy"); }},
			  { label: "Paste", accelerator: "CmdOrCtrl+V", click: function() { editClipboard("paste"); }},
			  { label: "Select All", accelerator: "CmdOrCtrl+A", click: function() { editClipboard("selectAll"); }},
			  { label: "Deselect All", accelerator: "Shift+CmdOrCtrl+A", click: function() {
				  if(mainWindow) { mainWindow.webContents.executeJavaScript("window.app && window.app.deselectAll && window.app.deselectAll(); true;").catch(function() {}); }
			  }}
		  ]}, {
		  label: "View",
		  submenu: [
			  { label: "Reload", accelerator: "CmdOrCtrl+R", click: function() {
				  if(mainWindow) { mainWindow.webContents.reload(); }
			  }},
			  { label: "Force Reload", accelerator: "Shift+CmdOrCtrl+R", click: function() {
				  if(mainWindow) { mainWindow.webContents.reloadIgnoringCache(); }
			  }},
			  { type: "separator" },
			  { label: "Toggle Developer Tools", accelerator: "CmdOrCtrl+Alt+I", click: function() {
				  if(mainWindow) {
					  mainWindow.webContents.toggleDevTools();
				  }
			  }},
			  { type: "separator" },
			  { label: "Zoom Out to Whole Patch", accelerator: "CmdOrCtrl+-", click: function() { canvasZoom('out'); }},
			  { label: "Zoom In", accelerator: "CmdOrCtrl+=", click: function() { canvasZoom('in'); }},
			  // Cmd+Shift+= (Cmd++) and Cmd+0 zoom in too, as in browsers.
			  { label: "Zoom In", accelerator: "CmdOrCtrl+Plus", visible: false, click: function() { canvasZoom('in'); }},
			  { label: "Actual Size", accelerator: "CmdOrCtrl+0", click: function() { canvasZoom('in'); }},
			  { label: "Snap to Grid", type: "checkbox", checked: !prefs.noSnapToGrid, click: function(item) {
				  prefs.noSnapToGrid = !item.checked;
				  savePrefs();
				  sendSnap();
			  }},
			  { label: "Show Dot Grid", type: "checkbox", checked: !prefs.hideDotGrid, click: function(item) {
				  prefs.hideDotGrid = !item.checked;
				  savePrefs();
				  sendDotGrid();
			  }},
			  { type: "separator" },
			  { label: "Appearance", submenu: [
				  appearanceItem("Match System", 'system'),
				  appearanceItem("Light", 'light'),
				  appearanceItem("Dark", 'dark')
			  ]},
			  { type: "separator" },
			  { label: "Show DCC Widgets", type: "checkbox", checked: !!prefs.showDCC, click: function(item) {
				  prefs.showDCC = item.checked;
				  savePrefs();
				  sendShowDCC();
			  }}
		  ]}, {
		  label: "Device",
		  submenu: [
			  { label: "Set Up Board…", click: function() {
				  if(!mainWindow || mainWindow.isDestroyed()) { return; }
				  mainWindow.webContents.executeJavaScript(
					  "window.app && window.app.BoardSetup && window.app.BoardSetup.open(); true;"
				  ).catch(function() {});
			  }},
			  // Another network or a new password for a board that's set up.
			  { label: "Change Board WiFi…", click: function() {
				  if(!mainWindow || mainWindow.isDestroyed()) { return; }
				  mainWindow.webContents.executeJavaScript(
					  "window.app && window.app.BoardSetup && window.app.BoardSetup.open({wifiOnly: true}); true;"
				  ).catch(function() {});
			  }}
		  ]}, {
		  label: "Help",
		  role: "help",
		  submenu: [
			  { label: "Board Pinouts", submenu: pinoutMenuItems }
		  ]}
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  // turn on devTools to show inspector/console in app version
  //mainWindow.webContents.openDevTools();
});
