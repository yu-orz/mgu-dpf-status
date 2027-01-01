'use strict';

const prefix = 'https://';
function endpoint(value) {
    if (typeof value !== 'string' || value.length > 128 ||
        !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]{1,5})?(\/[a-zA-Z0-9._~/-]*)?$/.test(value)) return null;
    try {
        const url = new (require('url').URL)(value);
        return url.hostname && url.port !== '0' ? url : null;
    } catch (e) { return null; }
}

function request(url, body, readJson) {
    return new Promise((resolve, reject) => {
        const req = require('https').request({
            hostname: url.hostname, port: url.port || 443, path: url.pathname,
            method: 'POST', rejectUnauthorized: true,
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        }, res => {
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            if (!readJson || !ok) {
                clearTimeout(timer);
                resolve(readJson ? null : ok);
                return res.destroy();
            }
            const chunks = [];
            let size = 0;
            res.on('error', fail);
            res.on('aborted', fail);
            res.on('data', chunk => {
                size += Buffer.byteLength(chunk);
                if (size > 16384) {
                    clearTimeout(timer);
                    resolve(null);
                    return res.destroy();
                }
                chunks.push(Buffer.from(chunk));
            });
            res.on('end', () => {
                clearTimeout(timer);
                try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
                catch (e) { resolve(null); }
            });
        });
        function fail() {
            clearTimeout(timer);
            reject(new Error('network'));
        }
        const timer = setTimeout(() => { reject(new Error('timeout')); req.destroy(); }, 10000);
        req.on('error', fail);
        req.end(body);
    });
}

function post(url, body) {
    return request(url, body, false);
}

function postJson(url, body) {
    return request(url, body, true);
}

const pairHost = 'mgu-debug.p-yamasoft.jp';
const pairBase = prefix + pairHost + '/pair/';
function isIngest(url) {
    return url && url.hostname === pairHost && /^\/ingest\/dpf\/[^/]+$/.test(url.pathname);
}

// Keep only the current session in memory. No raw replies, identifiers, URLs or wall clock.
const fields = ['soot', 'ash', 'dpfTemp', 'dpfDp', 'regens', 'sinceKm', 'sinceH',
    'sinceL', 'avgKm', 'opfLoad', 'opfAsh', 'opfTemp', 'soot2'];
function debugLog(ctx, t, send = post, pair = {}) {
    const { ui, settings, spec, dataDir } = ctx;
    const records = [];
    const result = msg => ui.text('RESULT', t(msg));
    const current = () => settings.get('uploadUrl');
    function destination() {
        const value = current(), url = endpoint(value);
        return ui.text('DESTINATION', url ? t('Configured (%s)').replace('%s', url.hostname) :
            t(value ? 'Invalid HTTPS URL' : 'Destination not set'));
    }
    let busy = false;
    async function openLog() {
        await destination();
        return ui.open('LOG');
    }
    ui.onClick('BTN_LOG', openLog);
    // Both native HMI and renderer settings open the same LOG menu for the prompt.
    ui.onClick('BTN_SETTINGS_PAIR', () => startPairing(true));
    if (ctx.settingsRow) ctx.settingsRow({
        label: t('Pair with server'), value: t('Debug log (parked only)'),
        open() {
            if (busy) return;
            ctx.display.closeSheet();
            startPairing(true);
        },
    });
    ui.onClick('BTN_PAIR', () => startPairing(false));
    async function startPairing(openMenu) {
        if (busy) return;
        busy = true;
        const call = pair.postJson || postJson;
        const delay = pair.delay || (ms => new Promise(resolve => setTimeout(resolve, ms)));
        const now = pair.now || Date.now;
        const failed = 'Pairing failed. Please try again (parked only).';
        const expired = 'Pairing expired or failed. Please try again (parked only).';
        try {
            if (openMenu) await openLog();
            await result('Starting pairing…');
            const started = now();
            const start = await call(endpoint(pairBase + 'start'), JSON.stringify({ app: 'dpf' }));
            if (!start || start.ok !== true || typeof start.pairing_id !== 'string' ||
                !start.pairing_id.length || start.pairing_id.length > 128 ||
                typeof start.code !== 'string' || !/^\d{6}$/.test(start.code)) return result(failed);

            const seconds = Number.isFinite(start.expires_in) ?
                Math.max(1, Math.min(300, start.expires_in)) : 300;
            const deadline = started + seconds * 1000;
            const poll = endpoint(pairBase + 'poll');
            const body = JSON.stringify({ pairing_id: start.pairing_id });
            await ui.text('RESULT', t('Open %s/pair on your phone and enter code %s').replace('%s', pairHost).replace('%s', start.code));
            while (now() < deadline) {
                await delay(Math.min(3000, deadline - now()));
                if (now() >= deadline) break;
                let reply;
                try { reply = await call(poll, body); }
                catch (e) { continue; }
                if (now() >= deadline || !reply || reply.ok !== true) break;
                if (reply.status === 'pending') continue;
                if (reply.status !== 'approved') break;
                const url = endpoint(reply.ingest_url);
                if (!isIngest(url) || url.port || url.href !== reply.ingest_url) return result(failed);
                settings.set('uploadUrl', reply.ingest_url, 'user');
                await destination();
                return result('Pairing complete');
            }
            return result(expired);
        } catch (e) {
            return result(failed);
        } finally {
            busy = false;
        }
    }

    ui.onClick('BTN_SEND', async () => {
        if (busy) return;
        if (!records.length) return result('No samples');
        const body = JSON.stringify({ schema: 1, app: spec.id, version: spec.version, records });
        const fs = require('fs'), file = require('path').join(dataDir, 'dpf-debug.json');
        const tmp = file + '.' + process.pid + '.' + Date.now();
        try {
            fs.writeFileSync(tmp, body, { flag: 'wx', mode: 0o600 });
            fs.renameSync(tmp, file);
        } catch (e) { return result('Save failed'); }
        if (!current()) return result('Saved to data/dpf-debug.json. Pair with server or edit the URL (parked only).');
        const url = endpoint(current());
        if (!url) return result('Invalid HTTPS URL');
        busy = true;
        try {
            result('Sending…');
            if (await send(url, body)) return result('Sent');
        } catch (e) { /* Never log request details or server text. */ }
        finally { busy = false; }
        return result('Send failed. Log saved.');
    });

    // ID7 kit has buttons but no free-text editor. Page through character sets.
    const groups = ['abcdefghij', 'klmnopqrst', 'uvwxyz.-/:', '0123456789', 'ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ_~'];
    let draft, group;
    function refresh() {
        ui.text('DRAFT', prefix + draft);
        for (let i = 0; i < 10; i++) ui.text('CHAR_' + i, groups[group][i] || ' ');
        ui.text('NEXT_GROUP', t('Next characters') + '  ' + groups[group]);
    }
    ui.onClick('BTN_URL', () => {
        if (busy) return;
        const url = endpoint(current());
        draft = url && !isIngest(url) ? current().slice(prefix.length) : '';
        group = 0;
        refresh();
        return ui.open('EDITOR');
    });
    ui.onClick('NEXT_GROUP', () => { group = (group + 1) % groups.length; refresh(); });
    for (let i = 0; i < 10; i++) ui.onClick('CHAR_' + i, () => {
        if (draft.length < 120) draft += groups[group][i] || '';
        return ui.text('DRAFT', prefix + draft);
    });
    ui.onClick('DELETE_CHAR', () => { draft = draft.slice(0, -1); return ui.text('DRAFT', prefix + draft); });
    ui.onClick('CLEAR_URL', () => { draft = ''; return ui.text('DRAFT', prefix); });
    ui.onClick('SAVE_URL', () => {
        if (draft && !endpoint(prefix + draft)) return ui.text('DRAFT', t('Invalid HTTPS URL') + '  ' + prefix + draft);
        settings.set('uploadUrl', draft ? prefix + draft : '', 'user');
        destination();
        result('Check the destination before sending');
        return ui.close('EDITOR');
    });

    return function record(state, threshold) {
        const kind = ['diesel', 'petrol'].includes(state.kind) ? state.kind : null;
        const values = {};
        fields.forEach(key => {
            const value = state.values[key];
            if (value !== undefined) values[key] = Number.isFinite(value) ? value : null;
        });
        records.push({ kind, failed: !!state.error, threshold: Number.isFinite(threshold) ? threshold : null, values });
        if (records.length > 60) records.shift();
    };
}

module.exports = { debugLog, endpoint, post, postJson };
