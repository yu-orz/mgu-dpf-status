'use strict';
const mgu = require('./kit/mgu');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { DidReader } = require('./kit/dids');
const TwinDme = require('./kit/twin_dme');
const { t } = require('./kit/i18n');
const G = require('./kit/gauges');
const SGBD = require('./sgbd');

const MASTER = TwinDme.MASTER, SLAVE = TwinDme.SLAVE;
const MISSING = '—';
// Candidate layouts from Service's Engine page, except 579B from Live Data's DME8FF_R catalog.
const DIESEL = {
    soot: [{ did: '44BE', bytes: 2, factor: 0.01525902, min: 0, max: 200 }],
    ash: [{ did: '44BD', bytes: 2, factor: 0.01525902, min: 0, max: 1000 }],
    dpfTemp: [{ did: '4502', bytes: 2, factor: 0.03128099, offset: -50, min: -40, max: 1000 }],
    dpfDp: [{ did: '44ED', bytes: 2, factor: 0.04577707, offset: -1000, min: -200, max: 1000 }],
    regens: [{ did: '44B8', bytes: 2, min: 0, max: 65000 }],
    sinceKm: [{ did: '44BF', bytes: 4, factor: 0.001, min: 0, max: 100000 }],
    sinceH: [{ did: '44B7', bytes: 4, factor: 1 / 3600, min: 0, max: 10000 }],
    sinceL: [{ did: '44BC', bytes: 2, factor: 0.01, min: 0, max: 600 }],
    avgKm: [{ did: '44C7', bytes: 2, min: 0, max: 65000 }],
};
const PETROL = {
    soot: [{ did: '5444', bytes: 2, factor: 0.01, signed: true, min: 0, max: 200 },
        { did: '5774', bytes: 2, factor: 0.001, signed: true, min: 0, max: 30 }],
    opfLoad: [{ did: '558C', bytes: 2, factor: 0.001, signed: true, min: 0, max: 30 }],
    opfAsh: [{ did: '558B', bytes: 2, factor: 0.001, signed: true, min: 0, max: 30 }],
    opfTemp: [{ did: '579B', bytes: 2, factor: 0.1, offset: -273.14, signed: true, min: -40, max: 1000 }],
};
const BANK2 = PETROL.soot.map((c) => Object.assign({}, c, { ecu: SLAVE }));
const DIESEL_TILES = [
    ['soot', 'Soot mass', 'g', 1], ['ash', 'Oil ash mass', 'g', 1],
    ['dpfTemp', 'Temperature before DPF', '°C', 0], ['dpfDp', 'DPF differential pressure', 'hPa', 1],
    ['regens', 'Successful regenerations', 'cycles', 0], ['sinceKm', 'Distance since last regeneration', 'km', 1],
    ['sinceH', 'Engine time since last regeneration', 'h', 1], ['sinceL', 'Fuel since last regeneration', 'l', 1],
    ['avgKm', 'Average distance between regenerations', 'km', 0],
];
const PETROL_TILES = [
    ['soot', 'Soot mass', 'g', 2], ['opfLoad', 'Adapted OPF load', 'g', 3],
    ['opfAsh', 'Adapted OPF ash', 'g', 3], ['opfTemp', 'OPF temperature', '°C', 0],
];
const opt = (ctx, key, choices, fallback) => {
    const n = Number(ctx.settings.get(key));
    return choices.indexOf(n) >= 0 ? n : fallback;
};
const template = (key, value) => t(key).replace('%s', () => value);
const two = (n) => String(n).padStart(2, '0');
const clock = (ms) => {
    const d = new Date(ms);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(':');
};
const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const isNumber = (v) => Number.isFinite(v);

function draw(ctx, s, now, next, threshold) {
    const theme = ctx.theme(), cv = ctx.canvas(1600, 520).clear(theme.bg);
    const right = { align: 'right', literal: true };
    cv.text(t('DPF Status'), 28, 78, 38, theme.text, { font: 'bold' });
    const engine = s.kind === 'diesel' ? t('Diesel') : s.kind === 'petrol' ? t('Petrol') : t('Engine unit unknown');
    cv.text(s.name ? s.name + '  ·  ' + engine : s.index ? engine + '  ·  ' + s.index : engine, 28, 111, 23, theme.dim, { literal: true });
    cv.text(template('Last read: %s', s.at === null ? MISSING : clock(s.at)), 1572, 76, 23, theme.text, right);
    const nextText = s.paused ? t('Reads paused') : s.busy ? t('Reading engine unit…')
        : template('Next refresh: %s s', Math.max(0, Math.ceil((next - now) / 1000)));
    cv.text(nextText, 1572, 111, 23, theme.dim, right);

    let message, detail = '', accent = theme.dim;
    if (s.paused) message = t('Reads paused');
    else if (s.busy && s.at === null) message = t('Reading engine unit…');
    else if (s.error) message = t(s.error);
    else if (s.kind === 'diesel') {
        const temp = s.values.dpfTemp;
        if (!isNumber(temp)) message = t('Regeneration estimate unavailable');
        else {
            const likely = temp >= threshold;
            message = t(likely ? 'Regeneration may be in progress' : 'Temperature below regeneration threshold');
            detail = template('Estimated from pre-filter temperature (threshold: %s °C)', threshold);
            if (likely) accent = theme.warn;
        }
    } else if (s.kind === 'petrol') message = t('Petrol particulate filter (OPF)');
    else message = t('Waiting for engine unit');

    cv.fillRect(28, 128, 1544, 51, theme.panelTop);
    cv.fillRect(28, 128, 4, 51, accent);
    cv.text(message, 48, 162, 27, theme.text, { font: 'bold' });
    cv.text(detail, 1550, 161, 22, accent, right);

    const tiles = s.kind === 'petrol' ? PETROL_TILES.slice() : DIESEL_TILES;
    if (s.kind === 'petrol' && s.twin) tiles.splice(1, 0, ['soot2', 'Bank 2 soot mass', 'g', 2]);
    tiles.forEach(([key, label, unit, precision], i) => {
        const x = 28 + (i % 3) * 520, y = 190 + Math.floor(i / 3) * 98;
        G.panel(cv, theme, x, y, 504, 88, t(label));
        const v = s.values[key], ok = isNumber(v);
        const value = ok ? v.toFixed(precision) : MISSING;
        cv.text(value, x + 19, y + 75, 40, ok ? theme.text : theme.dim, { font: 'num', literal: true });
        if (ok) cv.text(t(unit), x + 33 + cv.textWidth(value, 40, { font: 'num', literal: true }), y + 74, 22, theme.dim);
    });
    cv.text(t('Values are for reference. Some identifiers are still being verified on vehicles.'), 28, 511, 22, theme.dim);
    return ctx.ui.image('MAIN_GFX', cv);
}

mgu.run({
    start(ctx) {
        const { ui, log } = ctx;
        const s = { kind: null, index: null, name: null, twin: false, values: {}, at: null, busy: false, error: '', paused: false };
        const refresh = () => opt(ctx, 'refreshS', [2, 5, 10, 30, 60], 5) * 1000;
        const threshold = () => opt(ctx, 'regenTemp', [400, 450, 500, 550, 600], 500);
        let stopped = false, generation = 0, pollGeneration = 0, attempted = null, link = null, reader = null;
        const shown = () => ui.isVisible('MAIN') && (!ui.hasFocus || ui.hasFocus('MAIN')) && !(ctx.display && ctx.display.sheet);
        const active = () => shown() && !stopped && !(link && link.parked);
        const cancel = () => { generation++; if (link) link.cancel(); };
        ui.onVisible((name, yes) => { if (name === 'MAIN' && !yes) cancel(); });
        if (ui.onFocus) ui.onFocus((name, yes) => { if (name === 'MAIN' && !yes) cancel(); });
        if (ctx.onPanic) ctx.onPanic((on) => { stopped = on; if (on) cancel(); });

        async function poll() {
            const gen = generation, keep = () => gen === generation && active();
            s.busy = true;
            try {
                if (!link) {
                    link = new ReadOnlyDiag(ctx.signals, log, { canRead: keepReading });
                    await link.init();
                    reader = new DidReader(link, { ecu: MASTER });
                }
                if (!keep()) return;
                if (!link.ready || !link.available) throw new Error('TASU not available');
                link.wake(MASTER);
                if (!s.kind) {
                    const accept = (u) => u[0] === 0x62 && u[1] === 0xF1 && u[2] === 0x50;
                    const u = await link.physical(MASTER, 0x22, [0xF1, 0x50], 4000, accept);
                    if (!keep()) return;
                    s.index = u && accept(u) && u.length >= 6 ? u.slice(3, 6).map(hex2).join('') : null;
                    s.kind = SGBD.diesel[s.index] ? 'diesel' : SGBD.petrol[s.index] ? 'petrol' : null;
                    s.name = s.kind ? SGBD[s.kind][s.index] : null;
                    s.twin = s.kind === 'petrol' && TwinDme.isTwinIndex(s.index);
                }
                const values = {};
                const table = s.kind === 'diesel' ? DIESEL : s.kind === 'petrol' ? PETROL : {};
                if (s.twin) link.wake(SLAVE);
                for (const key of Object.keys(table).concat(s.twin ? ['soot2'] : [])) {
                    if (!keep()) return;
                    values[key] = await reader.value(key, key === 'soot2' ? BANK2 : table[key]);
                }
                if (!keep()) return;
                s.values = values;
                s.at = Date.now();
                s.error = !s.kind ? (s.index ? 'Unsupported engine unit' : 'Engine unit did not reply')
                    : Object.keys(values).some((key) => isNumber(values[key])) ? '' : 'No filter values available';
            } catch (e) {
                if (!keep()) return;
                log.warn('DPF read: ' + e.message);
                s.values = {};
                s.at = null;
                s.error = 'Diagnostic link unavailable';
            } finally {
                if (keep()) attempted = Date.now();
                s.busy = false;
            }
        }
        // Also stop a queued candidate or TASU retry if an on-screen settings sheet covers MAIN.
        function keepReading() { return pollGeneration === generation && active(); }
        ctx.loop('MAIN', 2, () => {
            const now = Date.now(), next = attempted === null ? now : attempted + refresh();
            if (!s.paused && !active()) cancel();
            s.paused = !active();
            if (!s.paused && !s.busy && now >= next) { pollGeneration = generation; poll(); }
            return draw(ctx, s, now, next, threshold());
        });
    },
});
