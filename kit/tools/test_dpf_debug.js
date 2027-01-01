'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');
const { endpoint, debugLog } = require('../../apps/dpf_status_ja/debug');
const spec = require('../../apps/dpf_status_ja/app.json');

async function check() {
    for (const bad of [null, {}, 'http://example.com', 'https://x@y', 'https://a:0', 'https://a:65536',
        'https://x?a', 'https://x#foo', 'https://x\n', 'https://x/%00', 'https://' + 'a'.repeat(121)])
        assert.strictEqual(endpoint(bad), null);
    const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dpf-test-'));
    const file = path.join(dataDir, 'dpf-debug.json');
    const clicks = {}, labels = {};
    let url = '', calls = 0, reply;
    const ui = {
        onClick(key, fn) { clicks[key] = fn; }, text(key, value) { labels[key] = value; },
        open() {}, close() {},
    };
    const settings = { get: () => url, set(key, value) { assert.strictEqual(key, 'uploadUrl'); url = value; } };
    const record = debugLog({ spec, dataDir, ui, settings }, key => key);
    const original = https.request;
    https.request = (opts, done) => {
        calls++;
        const req = new EventEmitter();
        req.end = body => {
            assert.strictEqual(opts.method, 'POST');
            assert.strictEqual(opts.rejectUnauthorized, true);
            assert.strictEqual(opts.hostname, 'example.org');
            assert.strictEqual(opts.port, '8443');
            assert.strictEqual(opts.path, '/log');
            assert.strictEqual(opts.headers['Content-Type'], 'application/json');
            assert.strictEqual(body, fs.readFileSync(file, 'utf8'));
            reply = statusCode => done({ statusCode, destroy() {} });
        };
        return req;
    };
    try {
        await clicks.BTN_SEND();
        assert.strictEqual(labels.RESULT, 'No samples');
        for (let i = 0; i <= 60; i++) record({ kind: 'diesel', name: 'VIN', error: 'VIN',
            values: { soot: i, ash: Infinity, vin: 'VIN', dpfDp: 'VIN', extra: 111 } }, 500);
        await clicks.BTN_SEND();
        assert(labels.RESULT.includes('data/dpf-debug.json'));
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.strictEqual(saved.records.length, 60);
        assert.deepStrictEqual(saved.records[0], { kind: 'diesel', failed: true, threshold: 500,
            values: { soot: 1, ash: null, dpfDp: null } });
        assert(!JSON.stringify(saved).includes('VIN'));
        url = 'http://example.org';
        await clicks.BTN_SEND();
        assert.strictEqual(calls, 0);
        clicks.BTN_URL(); clicks.CHAR_0(); clicks.SAVE_URL();
        assert.strictEqual(url, 'https://a');
        clicks.BTN_URL(); clicks.CLEAR_URL(); clicks.SAVE_URL();
        assert.strictEqual(url, '');
        url = 'https://example.org:8443/log';
        const sent = clicks.BTN_SEND();
        await clicks.BTN_SEND();
        assert.strictEqual(calls, 1);
        reply(204); await sent;
        assert.strictEqual(labels.RESULT, 'Sent');
        const refused = clicks.BTN_SEND();
        reply(302); await refused;
        assert.strictEqual(calls, 2);
        assert.strictEqual(labels.RESULT, 'Send failed. Log saved.');
    } finally {
        https.request = original;
        if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(dataDir);
    }
    console.log('DPF debug: URL editor, local fallback, projection, bounded history, HTTPS, duplicate and redirect checks passed');
}
check().catch(e => { console.error(e); process.exitCode = 1; });
