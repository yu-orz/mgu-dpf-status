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

function post(url, body) {
    return new Promise((resolve, reject) => {
        const req = require('https').request({
            hostname: url.hostname, port: url.port || 443, path: url.pathname,
            method: 'POST', rejectUnauthorized: true,
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        }, res => {
            clearTimeout(timer);
            res.destroy();
            resolve(res.statusCode >= 200 && res.statusCode < 300);
        });
        const timer = setTimeout(() => { req.destroy(); reject(new Error('timeout')); }, 10000);
        req.on('error', () => { clearTimeout(timer); reject(new Error('network')); });
        req.end(body);
    });
}

// Keep only the current session in memory. No raw replies, identifiers, URLs or wall clock.
const fields = ['soot', 'ash', 'dpfTemp', 'dpfDp', 'regens', 'sinceKm', 'sinceH',
    'sinceL', 'avgKm', 'opfLoad', 'opfAsh', 'opfTemp', 'soot2'];
function debugLog(ctx, t, send = post) {
    const { ui, settings, spec, dataDir } = ctx;
    const records = [];
    const result = msg => ui.text('RESULT', t(msg));
    const current = () => settings.get('uploadUrl');
    const destination = () => ui.text('DESTINATION', !current() ? t('Destination not set') :
        endpoint(current()) ? current() : t('Invalid HTTPS URL'));
    let busy = false;
    ui.onClick('BTN_LOG', async () => {
        await destination();
        return ui.open('LOG');
    });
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
        if (!current()) return result('Saved to data/dpf-debug.json. Set a destination to send.');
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
        draft = endpoint(current()) ? current().slice(prefix.length) : '';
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

module.exports = { debugLog, endpoint, post };
