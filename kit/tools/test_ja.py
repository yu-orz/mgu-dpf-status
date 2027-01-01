#!/usr/bin/env python3
"""Japanese catalog, GPU budget and full packages, using an isolated SDK stub."""
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
import unicodedata
from collections import Counter
from pathlib import Path
from unittest.mock import patch

import build
import localize
from localize import credit, load_locale

ROOT = Path(build.ROOT)
APP = 'dpf_status_ja'
SOURCE = ROOT / 'apps' / APP
LOCALES = ROOT / 'kit/runtime/locales'
FONTS = ROOT / 'kit/localization/fonts'

rows = [line.split('\t') for line in (LOCALES / 'ja.tsv').read_text(encoding='utf-8').splitlines()
        if line and not line.startswith('#')]
words = load_locale('ja')
assert len(dict(rows)) == len(rows) and dict(rows) == words
assert all(text.strip() for text in words.values())
for key, text in rows:
    # One plural form in Japanese and every interpolation placeholder preserved.
    assert '|' not in text
    assert Counter(re.findall(r'%[sd]', key)) == Counter(re.findall(r'%[sd]', text)), key

spec = json.loads((SOURCE / 'app.json').read_text(encoding='utf-8'))
assert spec['language'] == 'ja'
component, = json.loads((ROOT / 'mgu-repo.json').read_text(encoding='utf-8'))['components']
assert component['id'] == spec['id'] and component['version'] == spec['version']
listing = spec['texts']['ja']
assert listing['title'] == words[spec['title']] == 'DPF 状態'
assert '参考値' in listing['description'] and '読み取り専用' in listing['description']
labels = {spec['title'], spec['description']}
for screen in spec['screens']:
    labels.add(screen['title'])
    labels.update(label for _, label in screen.get('buttons', []))
    labels.update(label for _, _, label in screen.get('items', []) if label != 'https://' and not label.isdigit())
for setting in spec['settings']:
    labels.add(setting['label'])
    labels.update(build.setting_options(setting)[1])
source = (SOURCE / 'main.js').read_text(encoding='utf-8')
assert not re.search(r'[\u3040-\u30ff\u3400-\u9fff]', source)

# Read the UI label argument, including nested expressions, without treating incidental strings
# (e.g. a font name or a diagnostic key) as labels.
QUOTED = r"""(?:"[^"\n]*"|'[^'\n]*')"""
TOKEN = re.compile(QUOTED + r"|[()[\]{},]")
LABEL = re.compile(r"(?:^\s*|[?:]\s*)(" + QUOTED + r")(?=\s*(?:[:)]|$))")


def call_args(code, start):
    depth, pos = 0, start
    for match in TOKEN.finditer(code, start):
        ch = match.group()
        if depth == 0 and ch in (',', ')'):
            yield code[pos:match.start()]
            if ch == ')':
                return
            pos = match.end()
        elif ch in ('(', '[', '{'):
            depth += 1
        elif ch in (')', ']', '}'):
            depth -= 1


def label_literals(expr):
    return {quoted[1:-1] for quoted in LABEL.findall(expr) if len(quoted) > 2}


def app_labels(code):
    found = set()
    positions = {'t': 0, 'template': 0, 'G.panel': 6, 'G.button': 6}
    for match in re.finditer(r'\b(G\.(?:panel|button)|t|template)\s*\(', code):
        args = list(call_args(code, match.end()))
        pos = positions[match[1]]
        if pos < len(args):
            found.update(label_literals(args[pos]))
    for title, unit in re.findall(r"\[\s*" + QUOTED + r"\s*,\s*(" + QUOTED + r")\s*,\s*(" + QUOTED + r")\s*,\s*\d+\s*\]", code):
        found.update((title[1:-1], unit[1:-1]))
    for message in re.findall(r'\bs\.error\s*=\s*([^;]+);', code):
        found.update(label_literals(message))
    return found


assert app_labels("""
    G.panel(cv, theme, x, y, width(), height, 'panel');
    G.button(cv, theme, x, y, width, height, compact ? 'short' : 'long', press);
    const tile = ['key', 'tile', 'unit', 0];
    t(compact ? 'a' : 'b');
    template("value: %s", n);
""") == {'panel', 'short', 'long', 'tile', 'unit', 'a', 'b', 'value: %s'}
labels.update(app_labels(source))
debug = (SOURCE / 'debug.js').read_text(encoding='utf-8')
labels.update(app_labels(debug))
labels.update(re.findall(r"result\('([^']+)'\)", debug))
labels.update(re.findall(r"const (?:failed|expired) = '([^']+)'", debug))
assert labels <= words.keys(), labels - words.keys()

atlas_file = FONTS / 'cjk-ja.json'
atlas = json.loads(atlas_file.read_text(encoding='utf-8'))
assert atlas['family'] == 'cjk' and atlas['cacheKey']
assert 'JP Medium 2.004' in atlas['source']
assert atlas['fontSha256'] == '197d5e1e019faca33a4d55931c7d68b8056f3b97cb862049f5cb8de9efdfb8ce'
assert len(atlas['sizes']) == 1 and atlas['sizes'][0]['atlasH'] <= 2048
glyphs = atlas['sizes'][0]['glyphs']
credit_text = json.dumps(credit('ja'), ensure_ascii=False)
kana = ''.join(chr(cp) for a, b in ((0x3040, 0x3100), (0x31F0, 0x3200), (0xFF66, 0xFFA0))
               for cp in range(a, b) if unicodedata.category(chr(cp)) != 'Cn')
chars = set(kana + credit_text + ''.join(words) + ''.join(words.values()) +
            ''.join(chr(cp) for cp in range(32, 127)) + '°μ│·–—…×±²³€↑↓→←✓✕')
assert all(str(ord(ch)) in glyphs for ch in chars)

with tempfile.TemporaryDirectory(prefix='dpf-ja-build-') as tmp:
    temp = Path(tmp)
    build.SDK, build.DIST = str(temp / 'sdk-stub'), str(temp / 'dist')
    Path(build.SDK).mkdir()
    (Path(build.SDK) / 'index.js').write_text('module.exports = {}; // offline test stub\n', encoding='utf-8')
    (Path(build.SDK) / 'package.json').write_text('{"name":"oap-sdk","version":"0.0.0"}\n', encoding='utf-8')
    build.APPS = str(temp / 'apps')
    shutil.copytree(SOURCE, Path(build.APPS) / APP)
    renamed = APP + '2'
    shutil.copytree(SOURCE, Path(build.APPS) / renamed)
    renamed_spec = Path(build.APPS) / renamed / 'app.json'
    renamed_spec.write_text(json.dumps(dict(spec, id=renamed)), encoding='utf-8')
    build.build(APP)
    build.build(renamed)
    build.build(APP, 'en')
    for app, tag, version in ((APP, 'ja', '0.2.1'), (renamed, 'ja', '0.2.1'), (APP, 'en', '0.2.1-en.1')):
        with tarfile.open(Path(build.DIST) / f'{app}@{version}.tgz') as pkg:
            def content(member):
                with pkg.extractfile('package/' + member) as file:
                    return file.read()
            def rt(member):
                return json.loads(content('javascript/kit/' + member))
            locale = rt('locale.json')
            assert locale['language'] == tag
            context = 'de.bmw.infotainment.hmi.hmicontext.HMIContext'
            manifest = json.loads(content('manifest.json'))
            assert ('hmiStrings' in locale) == (tag == 'en')
            assert (context in manifest['proxies']) == (tag == 'en')
            assert rt('app-spec.json')['version'] == version
            assert content('javascript/debug.js') == (SOURCE / 'debug.js').read_bytes()
            assert content('javascript/sgbd.js') == (SOURCE / 'sgbd.js').read_bytes()
            assert content(f'rhmiData/variantGroups/Common/images/{app}_icon.png') == (SOURCE / 'icon.png').read_bytes()
            assert json.loads(content('package.json'))['license'] == 'UNLICENSED'  # same kit manifest as Service
            hmi = json.loads(content('rhmiData/application.json'))['application']
            assert hmi['defaultLanguage'] == ('ja_JP' if tag == 'ja' else 'en_GB')
            for locale_id in build.LANGS + (['zh_yue_Hans_CN'] if tag == 'en' else []):
                tbl = json.loads(content(f'rhmiData/variantGroups/Common/texts/{locale_id}.json'))
                assert tbl[build.sid(app, 'TITLE')] == ('DPF 状態' if tag == 'ja' else 'DPF Status')
                settings = '設定' if tag == 'ja' else '设置' if locale_id in ('zh_CN', 'zh_yue_Hans_CN') else 'Settings'
                assert tbl[build.sid(app, 'BTN_SETTINGS')] == settings
                if tag == 'ja':
                    assert {'サーバーとペアリング', '更新間隔', '再生推定のしきい値', '5 秒', '500 °C', '日本語訳：yu-orz'} <= set(tbl.values())
            if tag != 'ja':
                assert locale['hmiStrings']['zh-CN'] == load_locale('zh-CN')
                assert locale['hmiLanguages']['CHINESISCH_SIMPLE'] == 'zh-CN'
                assert 'package/javascript/kit/fonts/OFL-NotoSansJP.txt' not in pkg.getnames()
                assert 'package/javascript/kit/fonts/OFL-NotoSansSC.txt' in pkg.getnames()
                assert not {'package/LICENSE', 'package/NOTICE.zh-CN.md'} & set(pkg.getnames())
                continue
            assert locale['strings'] == words and locale['credit'] == ''
            assert content('javascript/kit/fonts/cjk.json') == atlas_file.read_bytes()
            assert content('javascript/kit/fonts/OFL-NotoSansJP.txt') == (FONTS / 'OFL-NotoSansJP.txt').read_bytes()
            assert 'package/javascript/kit/fonts/OFL-NotoSansSC.txt' not in pkg.getnames()
            for name in ('LICENSE', 'NOTICE.zh-CN.md'):
                assert content(name) == (ROOT / name).read_bytes()
            total = 0
            for member in pkg.getnames():
                if member.startswith('package/javascript/kit/fonts/') and member.endswith('.json'):
                    for size in rt('fonts/' + member.rsplit('/', 1)[1])['sizes']:
                        assert size['atlasW'] <= 1024 and size['atlasH'] <= 4096
                        total += size['atlasH']
            assert total < 8192, total
    bad = temp / 'bad-locales'
    bad.mkdir()
    (bad / 'ja.json').write_text(json.dumps(dict(words, **{'Unbaked glyph probe': '龘'})), encoding='utf-8')
    with patch.object(localize, 'LOCALES', bad):
        try:
            build.build(APP, preview_only=True)
        except ValueError as error:
            assert 'ja catalog needs glyphs missing' in str(error) and 'U+9F98' in str(error), error
        else:
            raise AssertionError('Japanese build ships an unbaked glyph')
    build.build(APP, preview_only=True)
    subprocess.run(['node', str(ROOT / 'kit/tools/test_ja.js'), str(Path(build.DIST) / APP)], check=True)
print(f'PASS: {len(rows)} Japanese rows, {len(glyphs)} JP glyphs, {total} total rows; fixed, renamed, English and missing glyph checks')
