'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const source = path.resolve(process.argv[2] || 'dist/dpf_status_ja', 'source');
const kit = path.join(source, 'javascript/kit');
const listing = require('../../apps/dpf_status_ja/app.json').texts.ja;
assert.strictEqual(listing.title, 'DPF 状態');
assert(/参考値/.test(listing.description) && /読み取り専用/.test(listing.description));
for (const file of ['LICENSE', 'NOTICE.zh-CN.md', 'javascript/kit/fonts/OFL-NotoSansJP.txt']) {
    assert(fs.statSync(path.join(source, file)).isFile(), file);
}
assert(!fs.existsSync(path.join(kit, 'fonts/OFL-NotoSansSC.txt')));
const { t, getLanguage, followsHmi, setHmiLanguage, plural } = require(path.join(kit, 'i18n'));
const { Canvas } = require(path.join(kit, 'canvas'));
const fonts = require(path.join(kit, 'fonts'));
const atlas = require(path.join(kit, 'fonts/cjk.json'));
assert.strictEqual(getLanguage(), 'ja');
assert.strictEqual(followsHmi, false);
assert.strictEqual(setHmiLanguage('en_GB'), false);
assert.strictEqual(t('DPF Status'), 'DPF 状態');
assert.strictEqual(t('Last read: %s').replace('%s', '10:25:34'), '最終読取：10:25:34');
assert.strictEqual(t('Next refresh: %s s').replace('%s', 3), '次の更新まで：3 秒');
assert.strictEqual(t('5 s'), '5 秒');
assert.strictEqual(plural(1, 'change', 'changes'), '件の変更');
assert.strictEqual(plural(5, 'change', 'changes'), '件の変更');
const cvs = new Canvas(640, 110).clear('#000000');
const heading = t('Regeneration may be in progress');
const f = fonts.get('bold', 28, heading);
assert.strictEqual(f.cacheKey, atlas.cacheKey);
assert.strictEqual(f.family, 'cjk');
for (const c of heading) {
    const cp = c.codePointAt(0);
    assert(f.glyphs[cp]);
    assert.notDeepStrictEqual(f.glyphs[cp], f.glyphs[63]);
    const piece = fonts.piece(f, cp);
    assert(piece.family === 'cjk' && piece.atlasH <= 512);
}
cvs.text(heading, 15, 55, 28, '#ffffff');
assert(cvs.d.some((ch, i) => i % 4 !== 3 && ch > 0), 'Japanese text painted pixels');
// DPF has a fixed logical canvas and single-line status/note regions, not a line-breaking helper.
// Check the Medium atlas fits those regions, including the adjacent threshold explanation.
const detail = t('Estimated from pre-filter temperature (threshold: %s °C)').replace('%s', '600');
const detailWidth = cvs.textWidth(detail, 22, { literal: true });
for (const label of ['Regeneration may be in progress', 'Temperature below regeneration threshold']) {
    assert(48 + cvs.textWidth(t(label), 27, { font: 'bold' }) + 16 < 1550 - detailWidth, label);
}
const note = t('Values are for reference. Some identifiers are still being verified on vehicles.');
assert(28 + cvs.textWidth(note, 22) < 1572, 'reference note fits the canvas');
console.log('Japanese locale and kana/kanji software/GPU glyph routing passed');
