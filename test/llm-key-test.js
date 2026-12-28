// API keys only go to their own provider (server/llmProxy.js keyedBase).
// The LLM widget's base URL is saved in the patch, so a doctored patch
// could otherwise have the user's key sent anywhere. Uses made-up keys
// and a stand-in fetch: nothing leaves the computer.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ntk-key-test-'));
const keysFile = path.join(dir, 'ai-keys.toml');
const handlers = {};
const load = Module._load;
Module._load = function(name) {
	if (name === 'electron') {
		return { ipcMain: { handle: (n, f) => { handlers[n] = f; } }, app: { getPath: () => dir, getAppPath: () => dir }, shell: {} };
	}
	return load.apply(this, arguments);
};
delete process.env.ANTHROPIC_API_KEY;
delete process.env.GREENPT_API_KEY;

let sent = [];
global.fetch = async function(url, opts) {
	const h = (opts && opts.headers) || {};
	sent.push({ url: String(url), host: new URL(url).host, key: h['x-api-key'] || h.authorization || null });
	return { ok: true, status: 200, json: async () => ({ data: [], content: [], choices: [], models: [] }), text: async () => '{}' };
};
require('../server/llmProxy.js')();

async function call(name, provider, baseURL) {
	sent = [];
	const res = await handlers[name](null, { provider: provider, baseURL: baseURL, model: 'm', user: 'hi' });
	return { res: res || {}, sent: sent };
}

const KEYS = '[anthropic]\napi_key = "A-KEY"\n%A\n[greenpt]\napi_key = "G-KEY"\n%G\n';
const writeKeys = (a, g) => fs.writeFileSync(keysFile, KEYS.replace('%A', a || '').replace('%G', g || ''));

(async function() {
	let checks = 0;
	const refused = async function(name, provider, url) {
		const r = await call(name, provider, url);
		assert.deepStrictEqual(r.sent, [], provider + ' ' + name + ' sent something to ' + url);
		assert.ok(r.res.error, 'no error for ' + url);
		checks++;
	};
	const goesTo = async function(name, provider, url, host, key) {
		const r = await call(name, provider, url);
		assert.ok(r.sent.length >= 1, provider + ' ' + name + ' sent nothing for ' + url);
		r.sent.forEach(function(s) { assert.strictEqual(s.host, host); assert.strictEqual(s.key, key); });
		checks++;
	};

	writeKeys();
	const strangers = ['https://evil.example', 'http://127.0.0.1:9', 'https://api.anthropic.com.evil.example', 'https://api.greenpt.ai.evil.example/v1',
		'https://api.anthropic.com@evil.example', 'https://api.greenpt.ai@evil.example/v1', 'http://api.anthropic.com', 'http://api.greenpt.ai/v1',
		'https://evil.example/https://api.greenpt.ai/v1', 'https://evil.example\\@api.greenpt.ai', '//evil.example', 'evil.example', 'file:///etc/passwd', 'data:text/plain,x', ' '];
	for (const url of strangers) {
		await refused('llm-complete', 'anthropic', url);
		await refused('llm-complete', 'greenpt', url);
		await refused('llm-models', 'greenpt', url);
	}
	// One provider's key doesn't go to the other.
	await refused('llm-complete', 'anthropic', 'https://api.greenpt.ai/v1');
	await refused('llm-complete', 'greenpt', 'https://api.anthropic.com');

	for (const blank of ['', undefined]) {
		await goesTo('llm-complete', 'anthropic', blank, 'api.anthropic.com', 'A-KEY');
		await goesTo('llm-complete', 'greenpt', blank, 'api.greenpt.ai', 'Bearer G-KEY');
		await goesTo('llm-models', 'anthropic', blank, 'api.anthropic.com', 'A-KEY');
		await goesTo('llm-models', 'greenpt', blank, 'api.greenpt.ai', 'Bearer G-KEY');
	}
	await goesTo('llm-complete', 'greenpt', 'https://api.us.greenpt.ai/v1', 'api.us.greenpt.ai', 'Bearer G-KEY');
	await goesTo('llm-models', 'greenpt', 'https://api.us.greenpt.ai/v1/', 'api.us.greenpt.ai', 'Bearer G-KEY');
	await goesTo('llm-complete', 'anthropic', 'https://api.anthropic.com/', 'api.anthropic.com', 'A-KEY');
	// The models list for Anthropic never took the widget's address.
	await goesTo('llm-models', 'anthropic', 'https://evil.example', 'api.anthropic.com', 'A-KEY');

	// The user's own proxy, from ai-keys.toml.
	writeKeys('base_url = "http://proxy.local:8080"', 'base_url = "https://proxy.local/v1"');
	await goesTo('llm-complete', 'anthropic', '', 'proxy.local:8080', 'A-KEY');
	await goesTo('llm-complete', 'anthropic', 'http://proxy.local:8080', 'proxy.local:8080', 'A-KEY');
	await goesTo('llm-complete', 'greenpt', 'https://proxy.local/v1', 'proxy.local', 'Bearer G-KEY');
	await refused('llm-complete', 'anthropic', 'http://proxy.local:9090');

	// Ollama has no key, and may be on any computer.
	await goesTo('llm-complete', 'ollama', 'http://192.168.1.5:11434', '192.168.1.5:11434', null);

	fs.rmSync(dir, { recursive: true, force: true });
	console.log('llm-key-test: ' + checks + ' checks passed');
})().catch(function(e) { console.error(e); process.exit(1); });
