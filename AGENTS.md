# DPF 状態の引き継ぎ

`dpf_status_ja` 0.1.0（`OAJ2`）は iDrive 7 / 8 のアプリ実行環境（Node.js 8）向け。既知の ECU だけを対象に、メイン画面が前面にある間だけ読み取る。書き込みや再生操作を足さない。欠測や範囲外は `—`、ディーゼルの再生表示は温度による推定にとどめる。

- `apps/dpf_status_ja/`: 画面・読み取り制御、ECU の対応表、`app.json`。日本語の既定値は `language: "ja"` に置く。
- `kit/runtime/readonly-diag.js`: 読み取り制限。`kit/runtime/diag.js`: 共通の通信処理。DPF の画面条件を Service / Live Data の通常経路に持ち込まない。
- `kit/tools/`: ビルドとテスト。`kit/runtime/locales/ja.tsv` は翻訳元、`kit/localization/fonts/cjk-ja.json` は生成済みアトラス。

## 引き継ぎ時点の状態（2026-12-25）

ローカルの `ja/dpf-app`（`HEAD` は `f219c0f`）に、`AGENTS.md`、`README.md`、`README.en.md`、`mgu-repo.json` の未コミット変更があった。ローカルの `main` と `origin/main` はなかった。`HEAD` のマニフェストは上流の `apps/*` とツールを列挙するため、そのまま Store に登録しない。DPF だけを掲載するマニフェストは作業ツリーにある。

再開時は `git status --short --branch` と `git rev-parse --short HEAD` を確認する。配布はレビュー済みのコミットが承認を得て非公開 `main` に反映されたあとを想定している。どのブランチも push 可能とみなさず、未レビューの `HEAD` から実車に入れない。

## 模擬データで確認する

```sh
python3.12 kit/tools/test_ja.py
python3.12 kit/tools/build.py dpf_status_ja --preview-only
node kit/tools/test_ja.js
node kit/tools/test_dpf_status.js
node kit/tools/test_dpf_status.js --previews /tmp/opencode/dpf-previews
```

共有の診断処理を変えたら、`test_diag_options.js`、`test_diag_replies.js`、`test_diag_sleep_guard.js` と、**Service / Live Data の通常経路**（`test_service.js`、`test_live_data.js`）も `node kit/tools/<ファイル名>` で確認する。訳文を変えたら `python3 kit/tools/sync_locales.py ja`、`python3 kit/tools/bake_japanese.py`（Pillow と Noto Sans CJK JP Medium 2.004 の TTC）の順に実行し、日本語テストをやり直す。

パッケージ検証は、`mgu-repo.json` のアプリと共有パスを別の作業用コピーにそろえ、破棄用の SDK スタブを置いて `python3.12 kit/tools/build.py dpf_status_ja`。日本語カタログとアトラス、`LICENSE`、`NOTICE.zh-CN.md`、日本語フォントの OFL を確認する。スタブ入りの成果物やプレビューは実車に入れない。

## 上流同期と配布を分ける

上流は `cauliflowermossgrape/idrive7-apps` の `22643d8`（MIT）。承認後に `upstream/main` と比較し、読み取り制限、日本語指定、Store の単一アプリ構成、上流のクレジットを維持する。配布は非公開 `main` からの Store 車載ビルドを想定。push、共有、公開化、リリースは行わない。

実車のインストール、実データと欠測の表示、画面を離れたあとの読み取り停止は未確認。確認時はコミット、アプリと依存ツールの版、ID7 / ID8、観測結果を記録する。模擬結果と区別し、トークン、BMW SDK、車両識別情報は残さない。
