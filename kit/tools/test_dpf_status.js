'use strict';
// Run with --previews OUT after a Japanese build to save the same fixtures through the kit's HU preview harness.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { headUnit } = require('./hu-stub');
const ROOT = path.join(__dirname, '..', '..'), KIT = path.join(ROOT, 'kit/runtime');
const MAIN = path.join(ROOT, 'apps/dpf_status_ja/main.js'), SPEC = require('../../apps/dpf_status_ja/app.json');
const realDiag = require(path.join(KIT, 'diag'));
const { Recorder } = require(path.join(KIT, 'record'));
const { theme } = require(path.join(KIT, 'themes'));
const diesel = {
    F150: [0x0F, 0x1F, 0xE8, 1],
    '44BE': [0x04, 0xA8], '44BD': [0x0A, 0x96], '4502': [0x44, 0x8F],
    '44ED': [0x56, 0xCC], '44B8': [0x00, 0xD6], '44BF': [0x00, 0x04, 0x5D, 0x30],
    '44B7': [0x00, 0x00, 0x36, 0xB0], '44BC': [0x08, 0x52], '44C7': [0x02, 0x00],
};
const petrol = {
    F150: [0x0F, 0x24, 0x2C], '5444': [0x02, 0x80], '5774': [0x05, 0xDC],
    '558C': [0x01, 0x38], '558B': [0x00, 0x29], '579B': [0x18, 0x64], '19:5444': [0x01, 0x5E],
};
const word = (n) => [n >> 8, n & 255];
const temp = (n) => word(Math.ceil((n + 50) / 0.03128099));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const did = (req) => req.map((b) => realDiag.hex(b)).join('');
let replies, sent, park, hold, app, timeoutChecks, inFlight;
function fixture(table) {
    replies = Object.assign({}, table); sent = []; park = false; hold = null; timeoutChecks = []; inFlight = 0;
}

class FakeDiag {
    constructor() { this.p = {}; this.available = true; }
    async init() {}
    parked() { return park; }
    async physical(ecu, sid, req, timeout, accept, opts) {
        timeoutChecks.push([timeout, opts.hardTimeoutMs]);
        assert(opts.canSend());
        assert.strictEqual(inFlight++, 0, 'requests are serial');
        const key = did(req);
        sent.push([ecu, sid, key, Date.now()]);
        try {
            if (hold) await hold;
            const data = replies[ecu === 0x12 ? key : ecu + ':' + key];
            let result = data && [0x62].concat(req, data);
            if (!result && key !== 'F150') result = [0x7F, sid, 0x31];
            return result && accept(result) ? result : null;
        } finally { inFlight--; }
    }
}
const originalLoad = Module._load;
Module._load = function (req, parent, isMain) {
    if (parent && req === './kit/mgu' && parent.filename === MAIN) return { run(a) { app = a; } };
    if (parent && req === './diag' && path.basename(parent.filename) === 'readonly-diag.js') return Object.assign({}, realDiag, { Diag: FakeDiag });
    if (parent && req.startsWith('./kit/') && parent.filename === MAIN) return originalLoad.call(this, path.join(KIT, req.slice(6)), parent, isMain);
    return originalLoad.apply(this, arguments);
};

function screen() {
    const vis = [], focus = [], panic = [], settings = {};
    const display = { sheet: null };
    let menu = false;
    SPEC.settings.forEach((s) => { settings[s.key] = s.default; });
    let texts = [], render, visible = true, focused = true;
    app.start({
        display,
        log: { info() {}, warn() {}, error() {} },
        settings: { get: (k) => settings[k] },
        signals: {},
        ui: {
            onClick() {}, isVisible: name => name === 'MAIN' ? visible : name === menu, hasFocus: () => focused, image: (n) => assert.strictEqual(n, 'MAIN_GFX'),
            onVisible: (fn) => vis.push(fn), onFocus: (fn) => focus.push(fn),
        },
        onPanic: (fn) => panic.push(fn),
        loop: (n, fps, fn) => { assert.strictEqual(n, 'MAIN'); render = fn; },
        theme,
        canvas: (w, h) => {
            texts = [];
            const cv = new Recorder(w, h), text = cv.text.bind(cv);
            cv.text = (s, ...args) => { texts.push(s); return text(s, ...args); };
            return cv;
        },
    });
    return {
        frame() { render(); return texts; }, display, settings,
        menu(name) { menu = name; vis.forEach(fn => fn(name, true)); },
        show(v) { visible = v; vis.forEach((fn) => fn('MAIN', v)); },
        focus(v) { focused = v; focus.forEach((fn) => fn('MAIN', v)); },
        stop(v) { panic.forEach((fn) => fn(v)); },
    };
}
async function expect(screen, ...labels) {
    const end = Date.now() + 4000;
    do {
        const list = screen.frame();
        if (labels.every((label) => list.includes(label))) return list;
        await wait(30);
    } while (Date.now() < end);
    assert.fail('expected ' + labels.join(' / ') + ', drew ' + screen.frame().join(' / '));
}
const requests = () => sent.map((row) => row.slice(0, 3));
const master = (...keys) => keys.map((k) => [0x12, 0x22, k]);

async function transport() {
    // Real TASU transport: when the first call says busy, hiding the screen can stop its delayed retry.
    let sends = 0, visible = true;
    const link = new realDiag.Diag({ call: async () => { sends++; visible = false; return 'BUSY'; } },
        { info() {}, warn() {} });
    link.p = {};
    assert.strictEqual(await link.physical(0x12, 0x22, [0xF1, 0x50], 100, null,
        { canSend: () => visible, retryBaseMs: 5 }), null);
    assert.strictEqual(sends, 1);
    assert.strictEqual(link.listenerCount('frame'), 0);
}

async function checks() {
    require(MAIN);
    fixture(Object.assign({}, diesel, { '4502': temp(499) }));
    const d = screen();
    d.show(false); d.frame(); await wait(50); assert.deepStrictEqual(sent, []);
    d.show(true); assert(d.frame().includes('Reading engine unit…'));
    await expect(d, '18.2', '41.4', '499', '17.2', '214', '286.0', '3.9', '21.3', '512',
        'Temperature below regeneration threshold');
    assert.deepStrictEqual(requests(), master('F150', '44BE', '44BD', '4502', '44ED', '44B8', '44BF', '44B7', '44BC', '44C7'));
    assert(timeoutChecks.every(([normal, hard]) => normal === 4000 && hard === 4000));
    assert(sent.slice(1).every((r, i) => r[3] - sent[i][3] >= 24), '25 ms pacing (timer granularity ±1 ms)');
    const n = sent.length;
    d.frame(); await wait(50); d.frame(); assert.strictEqual(sent.length, n, 'no per-frame polling');
    // Move clock forward in this synchronous tick only: test the default 5 s and the 2 s setting without a long sleep.
    const now = Date.now, t0 = now();
    Date.now = () => t0 + 2100;
    try { assert(!d.frame().includes('Reading engine unit…'), 'default has not elapsed'); }
    finally { Date.now = now; }
    assert.strictEqual(sent.length, n);
    replies['4502'] = temp(500);
    replies['44BE'] = [255, 255]; // out of range
    delete replies['44BD'];      // NRC 31
    replies['44C7'] = [1];       // truncated reply
    d.settings.refreshS = 2;
    Date.now = () => t0 + 2100;
    try { assert(d.frame().includes('Reading engine unit…')); }
    finally { Date.now = now; }
    const got = await expect(d, '500', 'Regeneration may be in progress');
    assert.strictEqual(got.filter((s) => s === '—').length, 3);
    d.settings.regenTemp = 550;
    assert(d.frame().includes('Temperature below regeneration threshold'));

    fixture(Object.assign({}, diesel, { '4502': temp(340) }));
    const alerts = screen();
    await expect(alerts, 'To average interval: 226 km');
    async function sample(value) {
        replies['4502'] = value;
        const time = Date.now;
        Date.now = () => time() + 6000;
        try { alerts.frame(); } finally { Date.now = time; }
        await wait(360);
        return alerts.frame();
    }
    const start = 'Regeneration start (estimated)', end = 'Regeneration end (estimated)';
    assert(!(await sample(temp(510))).includes(start));
    assert((await sample(temp(520))).includes(start));
    assert(!(await sample(temp(490))).includes(end));
    assert((await sample(temp(480))).includes(end));
    assert((await sample(null)).includes('Regeneration estimate unavailable'));
    assert(!(await sample(temp(510))).includes(start));
    assert(!(await sample(temp(510))).includes(start));
    alerts.focus(false); alerts.focus(true);
    assert(!(await sample(temp(340))).includes(end));
    assert(!(await sample(temp(340))).includes(end));

    fixture(petrol);
    const p = screen();
    await expect(p, 'DME8FF_R  ·  Petrol', '6.40', '3.50', '0.312', '0.041', '351');
    assert.deepStrictEqual(requests(), master('F150', '5444', '558C', '558B', '579B').concat([[0x13, 0x22, '5444']]));
    fixture(Object.assign({}, petrol, { F150: [0x0F, 0x24, 0x22], '5444': [0xFF, 0xFF], '579B': [0xFF, 0xFF] }));
    await expect(screen(), '1.50', '—');
    assert.deepStrictEqual(requests(), master('F150', '5444', '5774', '558C', '558B', '579B'));
    fixture({ F150: [0x12, 0x34, 0x56] });
    await expect(screen(), 'Unsupported engine unit');
    assert.deepStrictEqual(requests(), master('F150'));
    fixture({});
    await expect(screen(), 'Engine unit did not reply');
    assert.deepStrictEqual(requests(), master('F150'));
    fixture(diesel); park = true;
    await expect(screen(), 'Reads paused');
    assert.deepStrictEqual(sent, [], 'sleep guard blocked the first request');
    for (const stop of [(s) => { s.show(false); s.show(true); }, (s) => s.focus(false),
        (s) => s.menu('SETTINGS'), (s) => s.menu('LOG'), (s) => s.menu('EDITOR'),
        (s) => { s.display.sheet = {}; }, (s) => s.stop(true), () => { park = true; }]) {
        fixture(diesel);
        let release;
        hold = new Promise((resolve) => { release = resolve; });
        const s = screen();
        s.frame();
        await wait(50);
        stop(s); release();
        await wait(75);
        assert.deepStrictEqual(requests(), master('F150'), 'no next DID after visibility, focus, sheet, Stop all or sleep guard changed');
    }
    await transport();
    console.log('DPF: DID decoding, refusal/truncation/range, 499/500 °C, threshold, cadence, targets, fallback, cancellations and TASU retry gate passed');
}

async function previews(out) {
    fs.mkdirSync(out, { recursive: true });
    for (const [name, table] of [
        ['diesel', Object.assign({}, diesel, { '4502': temp(340) })],
        ['missing', Object.assign({}, diesel, { '4502': temp(340), '44ED': null })],
        ['regeneration', Object.assign({}, diesel, { '4502': temp(535) })],
        ['petrol', petrol], ['reading', diesel],
    ]) {
        fixture(table);
        const dir = path.join(out, name);
        fs.mkdirSync(dir, { recursive: true });
        let output = name;
        const hu = headUnit(path.join(ROOT, 'dist/dpf_status_ja'), {
            dataDir: dir, fresh: true,
            image: (component, cv) => fs.writeFileSync(path.join(out, output + '.png'), cv.png()),
        });
        hu.ui.isVisible = (n) => n === 'MAIN'; // model the open screen on the software preview
        delete require.cache[require.resolve(path.join(hu.kitDir, '..', 'app.js'))];
        hu.start();
        // hu.start wraps Module._load; restore our base stub before creating the next fixture.
        Module._load = previewLoad;
        await hu.loopFn();
        await wait(400);
        if (name !== 'reading') await hu.loopFn();
        if (name === 'diesel') {
            for (const [label, n] of [['start', 535], ['end', 340]]) {
                output = label;
                replies['4502'] = temp(n);
                for (let i = 0; i < 2; i++) {
                    const time = Date.now;
                    Date.now = () => time() + 6000;
                    try { await hu.loopFn(); } finally { Date.now = time; }
                    await wait(400);
                }
                await hu.loopFn();
            }
        }
    }
}
const previewLoad = Module._load;
const run = process.argv[2] === '--previews' ? previews(path.resolve(process.argv[3])).then(() => {
    console.log('DPF previews written to ' + path.resolve(process.argv[3]));
    process.exit(0); // the kit preview display keeps looking for a GPU socket
}) : checks();
run.catch((e) => {
    console.error(e); process.exitCode = 1;
    if (process.argv[2] === '--previews') process.exit(1);
});
