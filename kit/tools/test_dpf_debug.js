'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');
const { endpoint, debugLog, postJson } = require('../../apps/dpf_status_ja/debug');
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
        assert(labels.RESULT.includes('data/dpf-debug.json') && labels.RESULT.includes('Pair with server'));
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

async function pairingTests() {
    const host = 'https://mgu-debug.p-yamasoft.jp';
    const ingest = host + '/ingest/dpf/DUMMY_TEST_TOKEN';
    const start = { ok: true, pairing_id: 'dummy-id', code: '012345', expires_in: 15 };
    const pending = { ok: true, status: 'pending' };
    const approved = { ok: true, status: 'approved', ingest_url: ingest };
    const click = {}, text = {}, writes = [], calls = [], waits = [];
    let time = 0, replies = [], sends = 0;
    const ui = {
        text: (id, value) => { text[id] = value; },
        onClick: (id, fn) => { click[id] = fn; },
        open() {}
    };
    const settings = {
        get: () => writes.length ? writes[writes.length - 1][1] : 'https://example.org/manual/path',
        set: (key, value, source) => writes.push([key, value, source])
    };
    const words = require('../runtime/locales/ja.json');
    const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dpf-pair-'));
    const file = path.join(dataDir, 'dpf-debug.json');
    let row, closed = false, opened;
    ui.open = name => { opened = name; };
    const ctx = { ui, settings, dataDir, spec, settingsRow(item) { row = item; },
        display: { closeSheet() { closed = true; } } };
    const record = debugLog(ctx, key => words[key], async (url, body) => {
        sends++;
        assert.strictEqual(url.href, ingest);
        assert.strictEqual(body, fs.readFileSync(file, 'utf8'));
        const payload = JSON.parse(body);
        assert.strictEqual(payload.app, 'dpf_status_ja');
        assert.strictEqual(payload.version, '0.2.1');
        assert.strictEqual(payload.records[0].values.soot, 12);
        assert(!body.includes('DUMMY_TEST_TOKEN'));
        return true;
    }, {
        now: () => time,
        delay: async ms => { waits.push(ms); time += ms; },
        postJson: async (url, body) => {
            calls.push([url.href, JSON.parse(body), text.RESULT]);
            const reply = replies.shift();
            if (reply instanceof Error) throw reply;
            return reply;
        }
    });
    assert.strictEqual(row.label, 'サーバーとペアリング');
    row.open();
    await new Promise(resolve => setImmediate(resolve));
    assert(closed && opened === 'LOG' && text.RESULT.includes('ペアリング失敗'));
    assert.strictEqual(calls.length, 1);
    opened = null;
    await click.BTN_SETTINGS_PAIR();
    assert.strictEqual(opened, 'LOG');
    assert.strictEqual(calls.length, 2);
    record({ kind: 'diesel', values: { soot: 12 } }, 500);
    await click.BTN_LOG();
    assert.strictEqual(text.DESTINATION, '設定済み（example.org）');
    for (const bad of [null, new Error('network'), Object.assign({}, start, { code: '12345' }),
        Object.assign({}, start, { code: 123456 }), Object.assign({}, start, { pairing_id: 'x'.repeat(129) })]) {
        replies = [bad];
        await click.BTN_PAIR();
        assert(text.RESULT.includes('ペアリング失敗') && text.RESULT.includes('もう一度'));
    }
    assert.strictEqual(waits.length, 0);
    for (const reply of [null, { ok: true, status: 'expired' }, { ok: false, status: 'pending' }]) {
        replies = [start, reply];
        await click.BTN_PAIR();
        assert(text.RESULT.includes('期限切れ'));
        assert.strictEqual(replies.length, 0);
    }
    for (const url of ['https://example.org/ingest/dpf/DUMMY_TEST_TOKEN', host + '/ingest/other/DUMMY_TEST_TOKEN',
        host + '/ingest/dpf/../other', host + '/ingest/dpf/', host + ':8443/ingest/dpf/x', host + '/ingest/dpf/DUMMY_TEST_TOKEN?x']) {
        replies = [start, Object.assign({}, approved, { ingest_url: url })];
        await click.BTN_PAIR();
        assert(text.RESULT.includes('失敗'));
    }
    time = 0;
    replies = [Object.assign({}, start, { expires_in: 7 }), new Error('network'), pending, approved];
    await click.BTN_PAIR();
    assert.strictEqual(time, 7000);
    assert(text.RESULT.includes('期限切れ'));
    for (const seconds of [0, 600, 'invalid', undefined]) {
        time = 0;
        replies = [Object.assign({}, start, { expires_in: seconds })].concat(Array(100).fill(pending));
        await click.BTN_PAIR();
        assert.strictEqual(time, seconds === 0 ? 1000 : 300000);
        assert(text.RESULT.includes('期限切れ'));
    }
    assert.strictEqual(writes.length, 0);
    assert.strictEqual(text.DESTINATION, '設定済み（example.org）');

    waits.length = calls.length = 0;
    replies = [start, pending, new Error('network'), approved];
    await Promise.all([click.BTN_PAIR(), click.BTN_PAIR(), click.BTN_SEND(), click.BTN_URL()]);
    assert.strictEqual(opened, 'LOG');
    assert.strictEqual(sends, 0);
    const prompt = 'スマホで mgu-debug.p-yamasoft.jp/pair を開き、コード 012345 を入力してください';
    const poll = [host + '/pair/poll', { pairing_id: 'dummy-id' }, prompt];
    assert.deepStrictEqual(calls, [[host + '/pair/start', { app: 'dpf' }, 'ペアリング開始中…'], poll, poll, poll]);
    assert.deepStrictEqual(waits, [3000, 3000, 3000]);
    assert.deepStrictEqual(writes, [['uploadUrl', ingest, 'user']]);
    assert.strictEqual(text.RESULT, 'ペアリング完了');
    assert.strictEqual(text.DESTINATION, '設定済み（mgu-debug.p-yamasoft.jp）');
    click.BTN_URL();
    assert.strictEqual(text.DRAFT, 'https://');
    const { changeText } = require('../runtime/kitpages');
    const history = changeText({ item: key => spec.settings.find(s => s.key === key) },
        { key: 'uploadUrl', from: ingest, to: ingest });
    assert(!history.includes('DUMMY_TEST_TOKEN'));
    assert(!fs.existsSync(file));
    try {
        await click.BTN_SEND();
        assert.strictEqual(sends, 1);
        assert.strictEqual(text.RESULT, words.Sent);
    } finally {
        if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(dataDir);
    }
}

async function postJsonTests() {
    const https = require('https'), original = https.request, originalTimer = global.setTimeout;
    const url = endpoint('https://mgu-debug.p-yamasoft.jp/pair/start');
    const body = JSON.stringify({ app: 'dpf' });
    let status = 200, chunks = ['{"ok":', 'true}'], timeout, destroyed;
    try {
        global.setTimeout = (fn, ms) => {
            timeout = ms;
            return originalTimer(fn, ms);
        };
        https.request = (opts, cb) => {
            assert.strictEqual(opts.hostname, url.hostname);
            assert.strictEqual(opts.path, url.pathname);
            assert.strictEqual(opts.method, 'POST');
            assert.strictEqual(opts.rejectUnauthorized, true);
            assert.strictEqual(opts.headers['Content-Type'], 'application/json');
            assert.strictEqual(opts.headers['Content-Length'], Buffer.byteLength(body));
            const req = new EventEmitter();
            req.end = value => {
                assert.strictEqual(value, body);
                const res = new EventEmitter();
                res.statusCode = status;
                res.destroy = () => { destroyed = true; };
                destroyed = false;
                cb(res);
                for (const chunk of chunks) if (!destroyed) res.emit('data', Buffer.from(chunk));
                if (!destroyed) res.emit('end');
            };
            return req;
        };
        assert.deepStrictEqual(await postJson(url, body), { ok: true });
        assert.strictEqual(timeout, 10000);
        status = 403;
        assert.strictEqual(await postJson(url, body), null);
        status = 200;
        chunks = ['{'];
        assert.strictEqual(await postJson(url, body), null);
        chunks = [' '.repeat(16384), '{}'];
        assert.strictEqual(await postJson(url, body), null);
        assert(destroyed);
    } finally {
        https.request = original;
        global.setTimeout = originalTimer;
    }
}

check().then(pairingTests).then(postJsonTests)
    .then(() => console.log('DPF pairing, masked settings and paired upload passed'))
    .catch(e => { console.error(e); process.exitCode = 1; });
