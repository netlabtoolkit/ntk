'use strict';

// LLM proxy for the LLM widget. Runs in the Electron main process:
// keeps API keys out of the renderer and the saved patch, and avoids
// browser CORS. Wired up from electronApp.js; exposed to the renderer
// through preload.js's contextBridge as window.ntkElectron.llm*.
//
// Providers: Anthropic (cloud, needs a key), GreenPT (cloud, needs a
// key - an OpenAI-compatible API, see docs.greenpt.ai) and Ollama
// (local, no key). Node 22 in the main process has global fetch - no
// HTTP dep.

const fs = require('fs');
const path = require('path');
const { ipcMain, shell, app } = require('electron');

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_ANTHROPIC_BASE = 'https://api.anthropic.com';
const DEFAULT_OLLAMA_BASE = 'http://localhost:11434';
// GreenPT's EU endpoint; includes the /v1 the OpenAI-style paths hang
// off, so a base_url override must too (the US one is
// https://api.us.greenpt.ai/v1).
const DEFAULT_GREENPT_BASE = 'https://api.greenpt.ai/v1';
// The only addresses a key goes to, besides the user's own base_url in
// ai-keys.toml - see keyedBase.
const ANTHROPIC_ORIGINS = ['https://api.anthropic.com'];
const GREENPT_ORIGINS = ['https://api.greenpt.ai', 'https://api.us.greenpt.ai'];
// What "set up key" adds to an ai-keys.toml that predates GreenPT (the
// file is only ever created from the example once). A live section with
// a placeholder key, like the example's [anthropic] one - resolveGreenPT
// ignores the placeholder. It was first written commented out, to be
// uncommented by hand, and the very first use uncommented only the
// api_key line: the key then belonged to whatever section came before
// it ([anthropic], replacing that key) and GreenPT still had none.
const GREENPT_KEYS_TEMPLATE = [
	'',
	'# GreenPT (https://greenpt.com) - create a key in your GreenPT account',
	'# and paste it between the quotes below, replacing sk-...',
	'[greenpt]',
	'api_key = "sk-..."',
	'',
].join('\n');
// How long Ollama keeps a model in memory after its last use. Ollama's own
// default is 5 minutes, after which the next call pays the full load time
// again - too short for a patch that sits idle between prompts. Sent with
// both the warm-up (ollamaWarm) and every completion, since each request
// resets the timer to whatever that request asked for.
const OLLAMA_KEEP_ALIVE = '30m';
// Extra tokens a thinking model may spend thinking, on top of the reply's
// max tokens, when the LLM widget's think box is ticked (see ollamaComplete).
const OLLAMA_THINK_BUDGET = 4096;

// ---- tiny flat TOML reader (sections + key = "value", # comments) ----
function readToml(filePath) {
	const out = {};
	let text;
	try { text = fs.readFileSync(filePath, 'utf8'); } catch (e) { return out; }
	let section = null;
	text.split(/\r?\n/).forEach(function(raw) {
		const line = raw.replace(/#.*$/, '').trim();
		if (!line) return;
		const sec = line.match(/^\[([^\]]+)\]$/);
		if (sec) { section = sec[1].trim(); out[section] = out[section] || {}; return; }
		const kv = line.match(/^([A-Za-z0-9_.\-]+)\s*=\s*(.+)$/);
		if (!kv) return;
		let v = kv[2].trim();
		if ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'")) {
			v = v.slice(1, -1);
		}
		(section ? out[section] : out)[kv[1]] = v;
	});
	return out;
}

function keysFilePath() {
	return path.join(app.getPath('userData'), 'ai-keys.toml');
}

// { key, source: 'env'|'file'|'none', baseURL? }
function resolveAnthropic() {
	if (process.env.ANTHROPIC_API_KEY) {
		return { key: process.env.ANTHROPIC_API_KEY, source: 'env' };
	}
	const toml = readToml(keysFilePath());
	if (toml.anthropic && toml.anthropic.api_key && toml.anthropic.api_key.indexOf('sk-ant-...') !== 0) {
		return { key: toml.anthropic.api_key, source: 'file', baseURL: toml.anthropic.base_url };
	}
	return { key: null, source: 'none' };
}

// { key, source: 'env'|'file'|'none', baseURL? }
function resolveGreenPT() {
	if (process.env.GREENPT_API_KEY) {
		return { key: process.env.GREENPT_API_KEY, source: 'env' };
	}
	const toml = readToml(keysFilePath());
	if (toml.greenpt && toml.greenpt.api_key && toml.greenpt.api_key.indexOf('sk-...') !== 0) {
		return { key: toml.greenpt.api_key, source: 'file', baseURL: toml.greenpt.base_url };
	}
	return { key: null, source: 'none' };
}

function trimSlash(u) { return String(u || '').replace(/\/+$/, ''); }

function originOf(u) {
	try { return new URL(String(u)).origin; } catch (e) { return null; }
}

/**
 * keyedBase - the address for a request that carries the user's API key,
 * or null when the key must not go there. The widget's base URL is saved
 * in the patch, and a patch can come from someone else: sending the key
 * to whatever address it holds would hand them the key (2026-12-28). So
 * the widget may only pick one of the provider's own addresses, or the
 * base_url the user put in ai-keys.toml.
 *
 * @param {string} asked - the widget's base URL, blank for the default
 * @param {string} section - the provider's section in ai-keys.toml
 * @param {string} fallback - the base when the widget's is blank
 * @param {string[]} origins - the provider's own addresses
 * @return {string|null}
 */
function keyedBase(asked, section, fallback, origins) {
	if (!asked) return trimSlash(fallback);
	const own = (readToml(keysFilePath())[section] || {}).base_url;
	const origin = originOf(asked);
	const ok = origin && origin !== 'null' && (origins.indexOf(origin) >= 0 || (own && origin === originOf(own)));
	return ok ? trimSlash(asked) : null;
}

function keyNotSent(provider) {
	return {
		error: 'Not sent: this base URL isn\'t ' + provider + '\'s, so it doesn\'t get your key. Clear it, or set base_url in ai-keys.toml ("set up key")',
		code: 'key-address',
	};
}

function greenptErrorMessage(status, text) {
	let detail = '';
	try {
		const body = JSON.parse(text);
		detail = (body.error && (body.error.message || body.error)) || body.message || '';
	} catch (e) { detail = String(text || '').slice(0, 200); }
	if (status === 401 || status === 403) return 'Invalid GreenPT API key';
	if (status === 404) return 'Model not found: check the model id';
	if (status === 429) return 'Rate limited or out of credit — wait a moment and retry';
	if (status >= 500) return 'GreenPT service error (' + status + ')';
	return 'GreenPT error ' + status + (detail ? ': ' + String(detail).slice(0, 200) : '');
}

function anthropicErrorMessage(status, text) {
	let detail = '';
	try { detail = JSON.parse(text).error.message; } catch (e) { detail = String(text || '').slice(0, 200); }
	if (status === 401 || status === 403) return 'Invalid Anthropic API key';
	if (status === 404) return 'Model not found: check the model id';
	if (status === 429) return 'Rate limited — wait a moment and retry';
	if (status >= 500) return 'Anthropic service error (' + status + ')';
	return 'Anthropic error ' + status + (detail ? ': ' + detail : '');
}

// ---- completion ----

async function anthropicComplete(opts) {
	const cfg = resolveAnthropic();
	if (!cfg.key) {
		return { error: 'No Anthropic API key. Use "set up key" to add one.', code: 'no-key' };
	}
	const base = keyedBase(opts.baseURL, 'anthropic', cfg.baseURL || DEFAULT_ANTHROPIC_BASE, ANTHROPIC_ORIGINS);
	if (!base) return keyNotSent('Anthropic');
	const wantTemp = typeof opts.temperature === 'number' && !isNaN(opts.temperature);

	const body = {
		model: opts.model,
		max_tokens: parseInt(opts.maxTokens, 10) || 1024,
		messages: [{ role: 'user', content: String(opts.user || '') }],
	};
	if (opts.system) body.system = String(opts.system);
	if (wantTemp) body.temperature = opts.temperature;

	async function call(withTemp) {
		const b = Object.assign({}, body);
		if (!withTemp) delete b.temperature;
		return fetch(base + '/v1/messages', {
			method: 'POST',
			signal: opts.signal,
			headers: {
				'content-type': 'application/json',
				'x-api-key': cfg.key,
				'anthropic-version': ANTHROPIC_VERSION,
			},
			body: JSON.stringify(b),
		});
	}

	try {
		let res = await call(wantTemp);
		let tempDropped = false;

		// Current-gen Anthropic models reject `temperature` with a 400
		// (sampling params removed in favour of effort). Retry without it.
		if (!res.ok && res.status === 400 && wantTemp) {
			const t = await res.text();
			if (/temperature|sampling|top_p|top_k/i.test(t)) {
				res = await call(false);
				tempDropped = true;
			} else {
				return { error: anthropicErrorMessage(400, t), code: '400' };
			}
		}
		if (!res.ok) {
			const t = await res.text();
			return { error: anthropicErrorMessage(res.status, t), code: String(res.status) };
		}
		const data = await res.json();
		const text = (data.content || [])
			.filter(function(blk) { return blk.type === 'text'; })
			.map(function(blk) { return blk.text; })
			.join('');
		return { text: text, model: data.model, tempDropped: tempDropped };
	} catch (e) {
		return { error: 'Could not reach Anthropic: ' + e.message, code: 'network' };
	}
}

// OpenAI-style chat completion: system + user messages in, the first
// choice's message content out.
async function greenptComplete(opts) {
	const cfg = resolveGreenPT();
	if (!cfg.key) {
		return { error: 'No GreenPT API key. Use "set up key" to add one.', code: 'no-key' };
	}
	const base = keyedBase(opts.baseURL, 'greenpt', cfg.baseURL || DEFAULT_GREENPT_BASE, GREENPT_ORIGINS);
	if (!base) return keyNotSent('GreenPT');
	const messages = [];
	if (opts.system) messages.push({ role: 'system', content: String(opts.system) });
	messages.push({ role: 'user', content: String(opts.user || '') });

	const body = {
		model: opts.model,
		messages: messages,
		max_tokens: parseInt(opts.maxTokens, 10) || 1024,
		stream: false,
	};
	if (typeof opts.temperature === 'number' && !isNaN(opts.temperature)) body.temperature = opts.temperature;

	try {
		const res = await fetch(base + '/chat/completions', {
			method: 'POST',
			signal: opts.signal,
			headers: { 'content-type': 'application/json', 'authorization': 'Bearer ' + cfg.key },
			body: JSON.stringify(body),
		});
		if (!res.ok) {
			const t = await res.text();
			return { error: greenptErrorMessage(res.status, t), code: String(res.status) };
		}
		const data = await res.json();
		const message = data.choices && data.choices[0] && data.choices[0].message;
		let text = message && message.content;
		// Content is normally a string; tolerate the array-of-parts form too.
		if (Array.isArray(text)) {
			text = text.map(function(part) { return (part && part.text) || ''; }).join('');
		}
		return { text: text || '', model: data.model };
	} catch (e) {
		return { error: 'Could not reach GreenPT: ' + e.message, code: 'network' };
	}
}

// deepseek-r1 ignores think: false and writes its reasoning into the
// answer itself, as <think>...</think> before the reply - which would
// otherwise come out of the LLM widget's outlet. Drop it, including an
// unclosed one cut off by max tokens.
function stripThinking(text) {
	return String(text)
		.replace(/<think>[\s\S]*?<\/think>/g, '')
		.replace(/<think>[\s\S]*$/, '')
		.trim();
}

async function ollamaComplete(opts) {
	const base = trimSlash(opts.baseURL || DEFAULT_OLLAMA_BASE);
	const messages = [];
	if (opts.system) messages.push({ role: 'system', content: String(opts.system) });
	messages.push({ role: 'user', content: String(opts.user || '') });

	const options = {};
	if (typeof opts.temperature === 'number' && !isNaN(opts.temperature)) options.temperature = opts.temperature;
	const nPredict = parseInt(opts.maxTokens, 10);
	if (nPredict) options.num_predict = nPredict;
	// Ollama counts thinking against num_predict, so a thinking model
	// given the reply's max tokens could think until it ran out and
	// answer nothing: gemma4 used all 1024 deliberating over the LLM
	// widget's "about 100 words" against a one-word prompt (2026-11-24).
	// Thinking gets its own budget on top, so max tokens still caps the
	// reply.
	if (nPredict && opts.think === true) options.num_predict = nPredict + OLLAMA_THINK_BUDGET;

	const body = { model: opts.model, messages: messages, stream: false, keep_alive: OLLAMA_KEEP_ALIVE };
	if (Object.keys(options).length) body.options = options;
	// opts.think === false: answer without a thinking phase. Decide's
	// question writer needs this - a thinking model (gemma4, qwen3.6,
	// deepseek-r1) otherwise spent its whole token budget thinking and
	// sent back an empty answer after 45 s. The LLM widget sends true or
	// false from its "think before answering" box.
	if (opts.think === false || opts.think === true) body.think = opts.think;

	try {
		let res = await fetch(base + '/api/chat', {
			method: 'POST',
			signal: opts.signal,
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
		});
		// An Ollama or model that doesn't take the think setting (a
		// model that can't think refuses think: true): ask again without
		// it, and without the thinking budget.
		if (!res.ok && body.think !== undefined && res.status === 400) {
			const t = await res.text();
			if (/think/i.test(t)) {
				delete body.think;
				if (nPredict) options.num_predict = nPredict;
				res = await fetch(base + '/api/chat', {
					method: 'POST',
					signal: opts.signal,
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body),
				});
			} else {
				return { error: 'Ollama error 400: ' + t.slice(0, 200), code: '400' };
			}
		}
		if (!res.ok) {
			const t = await res.text();
			if (res.status === 404) return { error: 'Ollama: model "' + opts.model + '" not pulled. Run: ollama pull ' + opts.model, code: '404' };
			return { error: 'Ollama error ' + res.status + (t ? ': ' + t.slice(0, 200) : ''), code: String(res.status) };
		}
		const data = await res.json();
		const text = stripThinking((data.message && data.message.content) || '');
		// Ran out of tokens before answering - say so, rather than send
		// an empty reply that looks like nothing happened.
		if (!text && data.done_reason === 'length') {
			return { error: 'the model used all its tokens ' + (data.message && data.message.thinking ? 'thinking' : 'before answering') + ' - raise max tokens' + (body.think ? ', or untick think' : ''), code: 'length' };
		}
		return { text: text };
	} catch (e) {
		if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(e.message)) {
			return { error: 'Ollama not reachable at ' + base + ' — is it running?', code: 'no-ollama' };
		}
		return { error: 'Could not reach Ollama: ' + e.message, code: 'network' };
	}
}

// ---- warm-up ----

// Has Ollama load the model into memory ahead of the first real prompt,
// so that prompt doesn't also pay the load time (seconds, for a model
// that isn't already resident). A chat request with no messages is
// Ollama's documented way to do that: it loads the model and returns
// without generating anything. Resolves once the model is loaded.
async function ollamaWarm(opts) {
	if (!opts.model) return { error: 'no-model' };
	const base = trimSlash(opts.baseURL || DEFAULT_OLLAMA_BASE);
	try {
		const res = await fetch(base + '/api/chat', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ model: opts.model, messages: [], stream: false, keep_alive: OLLAMA_KEEP_ALIVE }),
		});
		if (!res.ok) return { error: String(res.status) };
		await res.text();
		return { ok: true };
	} catch (e) {
		return { error: 'no-ollama' };
	}
}

// ---- model lists ----

async function anthropicModels() {
	const cfg = resolveAnthropic();
	if (!cfg.key) return { error: 'no-key' };
	const base = trimSlash(cfg.baseURL || DEFAULT_ANTHROPIC_BASE);
	try {
		const res = await fetch(base + '/v1/models?limit=100', {
			headers: { 'x-api-key': cfg.key, 'anthropic-version': ANTHROPIC_VERSION },
		});
		if (!res.ok) return { error: String(res.status) };
		const data = await res.json();
		return { models: (data.data || []).map(function(m) { return m.id; }) };
	} catch (e) {
		return { error: 'network' };
	}
}

async function greenptModels(baseURL) {
	const cfg = resolveGreenPT();
	if (!cfg.key) return { error: 'no-key' };
	const base = keyedBase(baseURL, 'greenpt', cfg.baseURL || DEFAULT_GREENPT_BASE, GREENPT_ORIGINS);
	if (!base) return { error: 'key-address' };
	try {
		const res = await fetch(base + '/models', { headers: { 'authorization': 'Bearer ' + cfg.key } });
		if (!res.ok) return { error: String(res.status) };
		const data = await res.json();
		// The same key also reaches GreenPT's embedding, reranking, OCR and
		// speech models, which /models lists alongside the chat ones -
		// leave those out of a dropdown that can only chat.
		const ids = (data.data || []).map(function(m) { return m.id; }).filter(function(id) {
			// (The list carries no capability field to go by, only ids;
			// "bge-" is an embedding family that doesn't say so.)
			return id && !/embed|rerank|ocr|whisper|speech|transcri|tts|^bge-/i.test(id);
		});
		return { models: ids };
	} catch (e) {
		return { error: 'network' };
	}
}

async function ollamaModels(baseURL) {
	const base = trimSlash(baseURL || DEFAULT_OLLAMA_BASE);
	try {
		const res = await fetch(base + '/api/tags');
		if (!res.ok) return { error: String(res.status) };
		const data = await res.json();
		return { models: (data.models || []).map(function(m) { return m.name; }) };
	} catch (e) {
		return { error: 'no-ollama' };
	}
}

// ---- decision models (the Decide widget) ----
// Ollama's /v1/systemone (plans/decision-widget.md): text plus a set of
// yes/no, choice and score questions in, an answer with probabilities
// per question out. No text is generated. Ollama's /api/chat and
// /api/generate refuse decision models ("does not support chat"), so
// the widget warms a model up with a real decision, not llm-warm.

async function ollamaDecide(opts) {
	const base = trimSlash(opts.baseURL || DEFAULT_OLLAMA_BASE);
	const model = opts.model;
	if (!model) return { error: 'pick a model', code: 'no-model' };
	try {
		const res = await fetch(base + '/v1/systemone', {
			method: 'POST',
			signal: opts.signal,
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ model: model, state: String(opts.state || ''), questions: opts.questions, keep_alive: OLLAMA_KEEP_ALIVE }),
		});
		const text = await res.text();
		let data = null;
		try { data = JSON.parse(text); } catch (e) { /* reported below */ }
		if (!res.ok) {
			const detail = (data && data.error) || text.slice(0, 200);
			if (res.status === 404) return { error: model + ' not installed - run: ollama pull ' + model, code: '404' };
			if (res.status === 413) return { error: 'text too long (64 KiB at most)', code: '413' };
			if (/does not support/i.test(detail)) return { error: model + ' is not a decision model', code: 'not-decision' };
			return { error: 'Ollama ' + res.status + (detail ? ': ' + detail : ''), code: String(res.status) };
		}
		if (!data || !data.answers) return { error: 'unexpected reply from Ollama', code: 'bad-reply' };
		return { answers: data.answers, usage: data.usage };
	} catch (e) {
		if (opts.signal && opts.signal.aborted) return { canceled: true };
		if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(e.message)) {
			return { error: 'Ollama not running at ' + base, code: 'no-ollama' };
		}
		return { error: 'Could not reach Ollama: ' + e.message, code: 'network' };
	}
}

// Installed models Ollama marks as decision models (`capabilities`
// includes "decision" in /api/tags).
async function ollamaDecisionModels(baseURL) {
	const base = trimSlash(baseURL || DEFAULT_OLLAMA_BASE);
	try {
		const res = await fetch(base + '/api/tags');
		if (!res.ok) return { error: String(res.status) };
		const data = await res.json();
		return { models: (data.models || []).filter(function(m) {
			return (m.capabilities || []).indexOf('decision') !== -1;
		}).map(function(m) { return m.name; }) };
	} catch (e) {
		return { error: 'no-ollama' };
	}
}

// ---- IPC registration ----

module.exports = function registerLLMHandlers() {
	ipcMain.handle('llm-key-status', function(event, opts) {
		opts = opts || {};
		if (opts.provider === 'ollama') return { source: 'none-needed', hasKey: true };
		const cfg = opts.provider === 'greenpt' ? resolveGreenPT() : resolveAnthropic();
		return { source: cfg.source, hasKey: !!cfg.key, path: keysFilePath() };
	});

	ipcMain.handle('llm-open-keys-file', function() {
		const p = keysFilePath();
		if (!fs.existsSync(p)) {
			try {
				fs.copyFileSync(path.join(__dirname, 'ai-keys.toml.example'), p);
			} catch (e) { /* fall through to opening the folder */ }
		}
		// A keys file created before GreenPT existed has no [greenpt]
		// section to fill in - add a commented-out one. Appended only,
		// and only once; nothing already in the file is touched.
		try {
			if (fs.existsSync(p) && !/^\s*#?\s*\[greenpt\]/m.test(fs.readFileSync(p, 'utf8'))) {
				fs.appendFileSync(p, GREENPT_KEYS_TEMPLATE);
			}
		} catch (e) { /* read-only or unreadable - the user can still add it by hand */ }
		if (fs.existsSync(p)) shell.showItemInFolder(p);
		else shell.openPath(app.getPath('userData'));
		return p;
	});

	ipcMain.handle('llm-models', function(event, opts) {
		opts = opts || {};
		if (opts.provider === 'ollama') return ollamaModels(opts.baseURL);
		if (opts.provider === 'greenpt') return greenptModels(opts.baseURL);
		return anthropicModels();
	});

	// Only Ollama has anything to load - a cloud model is always "warm".
	ipcMain.handle('llm-warm', function(event, opts) {
		opts = opts || {};
		if (opts.provider === 'ollama') return ollamaWarm(opts);
		return { skipped: true };
	});

	// Completions in flight, by the widget's own request id, so the
	// widget's stop button can abort one (llm-cancel). Aborting closes
	// the connection, which is also what makes a local Ollama stop
	// generating rather than finish a reply nobody is waiting for.
	const inFlight = new Map();

	ipcMain.handle('llm-complete', async function(event, opts) {
		opts = Object.assign({}, opts);
		const controller = new AbortController();
		const id = opts.requestID;
		opts.signal = controller.signal;
		if (id) inFlight.set(id, controller);
		try {
			let res;
			if (opts.provider === 'ollama') res = await ollamaComplete(opts);
			else if (opts.provider === 'greenpt') res = await greenptComplete(opts);
			else res = await anthropicComplete(opts);
			// The providers report an aborted fetch as a network error.
			return controller.signal.aborted ? { canceled: true } : res;
		} finally {
			if (id && inFlight.get(id) === controller) inFlight.delete(id);
		}
	});

	ipcMain.handle('llm-cancel', function(event, opts) {
		const controller = opts && inFlight.get(opts.requestID);
		if (controller) controller.abort();
		return { canceled: !!controller };
	});

	// Decide widget. Same in-flight map, so llm-cancel works for it too.
	ipcMain.handle('decide', async function(event, opts) {
		opts = Object.assign({}, opts);
		const controller = new AbortController();
		const id = opts.requestID;
		opts.signal = controller.signal;
		if (id) inFlight.set(id, controller);
		const started = Date.now();
		try {
			const res = await ollamaDecide(opts);
			if (controller.signal.aborted) return { canceled: true };
			res.ms = Date.now() - started;
			return res;
		} finally {
			if (id && inFlight.get(id) === controller) inFlight.delete(id);
		}
	});

	ipcMain.handle('decide-models', function(event, opts) {
		return ollamaDecisionModels(opts && opts.baseURL);
	});
};
