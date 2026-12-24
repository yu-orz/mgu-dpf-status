#!/usr/bin/env python3
"""Bake the Japanese UI atlas from Noto Sans CJK JP Medium 2.004 (TTC face 0). Requires Pillow."""
import argparse
import hashlib
import json
from pathlib import Path
import unicodedata

from PIL import ImageFont
import bake_fonts as baker

ROOT = Path(__file__).resolve().parent.parent.parent
FONT_SHA = '197d5e1e019faca33a4d55931c7d68b8056f3b97cb862049f5cb8de9efdfb8ce'


def charset(words, credit):
    kana = {chr(cp) for start, end in ((0x3040, 0x3100), (0x31F0, 0x3200), (0xFF66, 0xFFA0))
            for cp in range(start, end) if unicodedata.category(chr(cp)) != 'Cn'}
    return ''.join(sorted((set(baker.TEXT + ''.join(words) + ''.join(words.values()) + credit) | kana) - set('\r\n\t')))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('font', nargs='?', type=Path, default=Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Medium.ttc'))
    args = parser.parse_args()
    if hashlib.sha256(args.font.read_bytes()).hexdigest() != FONT_SHA:
        raise SystemExit('Noto Sans CJK TTC hash mismatch; use Medium 2.004.')
    baker.load = lambda _name, _var, size: ImageFont.truetype(str(args.font), size, index=0)
    words = json.loads((ROOT / 'kit/runtime/locales/ja.json').read_text(encoding='utf-8'))
    credit = (ROOT / 'kit/localization/credit.ja.json').read_text(encoding='utf-8')
    chars = charset(words, credit).replace('✕', '')
    for size in (48, 44, 40, 36, 32):
        atlas = baker.bake(args.font.name, None, size, chars)
        if atlas['atlasH'] <= 2048:
            break
    if atlas['atlasH'] > 2048:
        raise SystemExit('Japanese atlas exceeds the GPU budget')
    font = baker.load(None, None, size)
    missing = bytes(font.getmask('\uffff'))
    for ch in chars:
        if bytes(font.getmask(ch)) == missing:
            raise SystemExit('Font has no glyph for U+%04X' % ord(ch))
    # Noto CJK does not have the stylistic multiplication cross; use its standard ×, as for Korean.
    atlas['glyphs'][ord('✕')] = list(atlas['glyphs'][ord('×')])
    cache_key = hashlib.sha256(json.dumps(atlas, separators=(',', ':')).encode()).hexdigest()[:16]
    out = ROOT / 'kit/localization/fonts/cjk-ja.json'
    data = {'family': 'cjk', 'source': 'Noto Sans CJK JP Medium 2.004 (OFL-1.1)',
            'fontSha256': FONT_SHA, 'cacheKey': cache_key, 'sizes': [atlas]}
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print('Japanese: %d glyphs, size %d, %d x %d, %d bytes' %
          (len(atlas['glyphs']), size, atlas['atlasW'], atlas['atlasH'], out.stat().st_size))


if __name__ == '__main__':
    main()
