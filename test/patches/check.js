#!/usr/bin/env node
// Opens every patch in this folder (and server/examplePatches) in a test
// NTK and reports what loading changed: widgets that didn't load, saved
// settings that came back different or missing, cables that weren't
// made, and errors in the console. Backs the release notes' "Will this
// change my patches?" section - see README.md here.
//
//   node test/patches/check.js            check every patch
//   node test/patches/check.js counter    only patches whose name has "counter"
//
// Runs the NTK in server/dist, so `npm run build` first if the source
// changed. Uses its own port (9002) and a scratch patch, so it runs
// beside your own NTK without touching its patch.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const FOLDERS = [__dirname, path.join(ROOT, 'server', 'examplePatches')];
const CDP_PORT = 9333;
const NTK_PORT = '9002';
const SETTLE_MS = 1500;

// Values that change by themselves when a patch is open - a live
// reading, an output, a widget's state - not something a user set. From
// the first run (2026-12-28); add a key only when its change is plainly
// not a setting.
const VOLATILE = new Set(['in', 'out', 'out1', 'out2', 'output', 'displayText', 'ledOpacity',
	'timerStart', 'status', 'elapsed']);
// A widget's port lists. NTK rebuilds them when it opens a patch (new
// trigger / next ports, renamed inputs) and moves the cables with them;
// a cable that's lost shows in the cable count instead.
const PORT_LISTS = new Set(['ins', 'outs', 'bodyIns', 'bodyOuts']);
// Console lines that are about the test run, not the patch.
// Chromium and MediaPipe log lines start with a letter and a date
// ("W1228 14:38:43 ... file.cc:81]").
const CONSOLE_NOISE = [/^\w+: [IWE]\d{4} [\d:.]+ +\d+ \w+\.cc:\d+\]/, /play\(\) request was interrupted/];

// A patch's boards and servers (and Cloud widgets' host) are swapped for an address nobody answers
// (TEST-NET, RFC 5737) before it's opened: a board takes one client at a
// time, so the test NTK would otherwise take it from your own NTK.
const NOWHERE = '192.0.2.1';
const ADDRESS_RE = /^(\d{1,3}\.){3}\d{1,3}$|\.local$/;

function findPatches(filter) {
	const out = [];
	for (const dir of FOLDERS) {
		const walk = (d) => {
			for (const name of fs.readdirSync(d).sort()) {
				const full = path.join(d, name);
				if (fs.statSync(full).isDirectory()) walk(full);
				else if (name.endsWith('.ntk') && (!filter || name.includes(filter))) out.push(full);
			}
		};
		walk(dir);
	}
	return out;
}

// Returns [patch to open, keys swapped to NOWHERE per wid].
function withoutAddresses(patch) {
	const copy = JSON.parse(JSON.stringify(patch));
	const swapped = {};
	const top = copy.ntkPatch && copy.ntkPatch.widgets ? copy.ntkPatch : copy;
	for (const w of top.widgets) {
		for (const [k, v] of Object.entries(w)) {
			if (typeof v === 'string' && (ADDRESS_RE.test(v) || (k === 'host' && v))) {
				w[k] = NOWHERE;
				(swapped[w.wid] = swapped[w.wid] || new Set()).add(k);
			}
		}
	}
	return [copy, swapped];
}

function same(a, b) {
	return JSON.stringify(a) === JSON.stringify(b);
}

function sleep(ms) {
	return new Promise((r) => setTimeout(r, ms));
}

class CDP {
	constructor(ws) {
		this.ws = ws;
		this.id = 0;
		this.waiting = new Map();
		this.console = [];
		ws.onmessage = (e) => {
			const msg = JSON.parse(e.data);
			if (msg.id && this.waiting.has(msg.id)) {
				this.waiting.get(msg.id)(msg);
				this.waiting.delete(msg.id);
			} else if (msg.method === 'Runtime.exceptionThrown') {
				const d = msg.params.exceptionDetails;
				this.console.push('exception: ' + ((d.exception && d.exception.description) || d.text).split('\n')[0]);
			} else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
				this.console.push(msg.params.type + ': ' + msg.params.args.map((a) => a.value !== undefined ? a.value : a.description).join(' '));
			}
		};
	}
	send(method, params = {}) {
		const id = ++this.id;
		this.ws.send(JSON.stringify({ id, method, params }));
		return new Promise((resolve) => this.waiting.set(id, resolve));
	}
	async eval(expression) {
		const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
		if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception.description);
		return r.result.result.value;
	}
}

async function connect() {
	for (let i = 0; i < 60; i++) {
		try {
			const pages = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
			const page = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
			if (page) {
				const ws = new WebSocket(page.webSocketDebuggerUrl);
				await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
				return new CDP(ws);
			}
		} catch (e) { /* not up yet */ }
		await sleep(500);
	}
	throw new Error('the test NTK did not start');
}

function compare(file, patch, swapped, loaded) {
	const report = [];
	const top = patch.ntkPatch && patch.ntkPatch.widgets ? patch.ntkPatch : patch;
	const byWid = new Map(loaded.widgets.map((w) => [w.wid, w]));
	for (const w of top.widgets) {
		const after = byWid.get(w.wid);
		const name = `${w.typeID === 'GroveSensor' ? 'GroveIn' : w.typeID} ${w.wid}`;
		if (!after) { report.push(`${name}: did not load`); continue; }
		for (const [k, v] of Object.entries(w)) {
			if (VOLATILE.has(k) || PORT_LISTS.has(k) || (swapped[w.wid] && swapped[w.wid].has(k))) continue;
			if (k === 'typeID' && v === 'GroveSensor') continue;
			if (!(k in after)) report.push(`${name}: "${k}" gone (was ${JSON.stringify(v)})`);
			else if (!same(v, after[k])) report.push(`${name}: "${k}" ${JSON.stringify(v)} -> ${JSON.stringify(after[k])}`);
		}
	}
	const cablesBefore = top.mappings.length, cablesAfter = loaded.mappings;
	if (cablesAfter !== cablesBefore) report.push(`cables: ${cablesBefore} in the file, ${cablesAfter} after opening`);
	return report;
}

async function main() {
	const patches = findPatches(process.argv[2]);
	if (!patches.length) { console.log('No patches found.'); return; }
	const scratch = path.join(os.tmpdir(), 'ntk-patch-check.ntk');
	fs.copyFileSync(path.join(ROOT, 'server', 'emptyPatch.ntk'), scratch);
	console.log(`Opening a test NTK (port ${NTK_PORT}) to check ${patches.length} patches...`);
	const ntk = spawn(path.join(ROOT, 'node_modules', '.bin', 'electron'),
		['./server', `--remote-debugging-port=${CDP_PORT}`, '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
		{ cwd: ROOT, env: { ...process.env, NTK_SCRATCH_PATCH: scratch, NTK_PORT }, stdio: 'ignore' });
	let failed = 0;
	let cdp;
	try {
		cdp = await connect();
		await cdp.send('Runtime.enable');
		for (let i = 0; i < 60; i++) {
			if (await cdp.eval('!!(window.app && window.app.Patcher && window.app.Patcher.Controller)')) break;
			await sleep(500);
		}
		await sleep(SETTLE_MS);
		cdp.console.length = 0;
		for (const file of patches) {
			const label = path.relative(ROOT, file);
			let report;
			try {
				const patch = JSON.parse(fs.readFileSync(file, 'utf8'));
				const [toOpen, swapped] = withoutAddresses(patch);
				await cdp.eval(`window.app.Patcher.Controller.loadPatch(${JSON.stringify(JSON.stringify(toOpen))}, false)`);
				await sleep(SETTLE_MS);
				const loaded = await cdp.eval(`(function(){ var p = window.app.Patcher.Controller;
					return { widgets: JSON.parse(JSON.stringify(p.widgetModels.toJSON())), mappings: p.widgetMappings.length }; })()`);
				const consoleLines = cdp.console.splice(0).filter((line) => !CONSOLE_NOISE.some((re) => re.test(line)));
				report = compare(file, patch, swapped, loaded).concat(consoleLines);
			} catch (e) {
				report = ['could not open: ' + e.message.split('\n')[0]];
			}
			if (report.length) failed++;
			console.log(`\n${report.length ? 'CHANGED' : 'same   '}  ${label}`);
			for (const line of report) console.log('         ' + line);
		}
	} finally {
		if (cdp) { try { await cdp.eval('window.close()'); } catch (e) { /* closing */ } }
		await sleep(1500);
		if (ntk.exitCode === null) ntk.kill();
		console.log('\nTest NTK closed.');
	}
	console.log(`${patches.length - failed} of ${patches.length} patches open unchanged.`);
	process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error(e.message); process.exit(2); });
