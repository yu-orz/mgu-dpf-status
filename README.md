# DPF 状態

BMW の iDrive 7 / 8 向けに、排気中の粒子を捕集するフィルター（ディーゼルの DPF、ガソリンの OPF）の情報を日本語で表示します。アプリ ID は `dpf_status_ja`、バージョンは `0.1.0`、ログ ID は `OAJ2` です。

**読み取り専用です。実車でのインストールと動作は未確認のため、配布は保留しています。** 表示は参考値で、故障診断や整備判断の代わりにはなりません。BMW の公式アプリではありません。

## 表示できる値と、表示しない値

既知のエンジン制御ユニット（ECU）だけがデータの読み取り対象です。車種・年式での対応は確認していません。

| 対象 | 表示する項目 |
|---|---|
| ディーゼル | すす・灰の量、フィルター手前の温度、差圧、再生回数、前回再生からの距離・時間・燃料消費量、再生間の平均距離 |
| ガソリン | OPF のすす・負荷・灰・温度。対応する 2 ECU 構成ではバンク 2 のすすも表示 |

欠測、応答拒否、範囲外の値は `—` と表示します。未知の ECU を見つけてもフィルター値を読みに行きません。メイン画面が前面にあり、フォーカスがあるときだけ読み取ります。画面を離れるか、設定が画面を覆うと、新たな読み取りと再試行を止めます。

ディーゼルの「再生中の可能性」は、フィルター手前の温度と表示用のしきい値を比べた推定です。ECU が報告する再生状態ではありません。強制再生、設定の書き込み、故障コードの消去は行いません。

## 配布承認後は Store で非公開の `main` を選ぶ

以下はレビュー済みのコミットが配布承認を得て、非公開の `main` に反映されたあとの登録方法です。2026-12-25 の引き継ぎ時点では DPF 専用のマニフェストは未コミットで、`HEAD` には上流の複数アプリ向けのマニフェストが残っていました。未レビューの `HEAD` を Store に登録したり、そこから実車にインストールしたりしないでください。

1. MGU Store のソース追加で `yu-orz/mgu-dpf-status` を入力し、「ブランチ」から `main` を選びます。リポジトリは非公開のままにし、このリポジトリの Contents を読み取れる GitHub トークンを Store に登録します。トークンはリポジトリや証跡に残さないでください。
2. 「DPF 状態」1 件が並ぶ想定です。依存ツールは `idrive7-renderd` 2.1.15 以上。このリポジトリではレンダラーを配布しないので、提供元のソース `cauliflowermossgrape/idrive7-apps` を残します。
3. ブランチソースと Python ビルドに対応した Store / updater が必要です。Python 3.12 は `mgu-python` が提供します。ビルド機能の最低要件は `mgu-python` 1.0.2、SDK 生成には `mgu-deploy` 0.3.2 です。これらは機能単体の下限です。実際には、使う Store / updater が指定する依存ツールのバージョンを満たしてください。

Store は BMW 純正アプリから `oap-sdk` を用意し、`mgu-repo.json` の指定で `kit/tools/build.py dpf_status_ja` をオフライン実行します。出力は `dist/dpf_status_ja@0.1.0.tgz` です。GitHub リリースのアセットを入れる方式ではありません。通常のビルドでも、Store 内で ID が変更されても、`app.json` の `language: "ja"` が日本語の指定になります。

## 開発機で表示と回帰を確認する

リポジトリのルートから実行します。プレビューに車や BMW SDK は不要です。

```sh
python3.12 kit/tools/test_ja.py
python3.12 kit/tools/build.py dpf_status_ja --preview-only
node kit/tools/test_ja.js
node kit/tools/test_dpf_status.js
node kit/tools/test_dpf_status.js --previews /tmp/opencode/dpf-previews
```

検証用の `.tgz` が必要なら、別の作業用コピーに `oap-sdk/index.js`（`module.exports = {};`）と `oap-sdk/package.json`（`{"name":"oap-sdk","version":"0.0.0","main":"index.js"}`）を置いて、`python3.12 kit/tools/build.py dpf_status_ja` を実行します。Store の入力を確認する場合は、アプリのフォルダー、ビルドスクリプト、`build.shared` のパスだけを使います。**スタブ入りのパッケージは実車に入れないでください。** 本物の BMW SDK はソースに含めません。

共通の診断コードを触ったら、DPF の画面に応じた中断だけでなく、**Service / Live Data の通常経路**もホストで回帰確認します。

```sh
(
  set -e
  for t in diag_options diag_replies diag_sleep_guard service live_data; do
    node "kit/tools/test_$t.js"
  done
)
```

日本語カタログは 132 項目です。翻訳元の `kit/runtime/locales/ja.tsv` を変更したら `python3 kit/tools/sync_locales.py ja` を実行し、`python3 kit/tools/bake_japanese.py` でアトラスを更新します。再生成には Pillow と Noto Sans CJK JP Medium 2.004 の TTC が必要です。現在の日本語アトラスは 48 px、547 字形、1024 × 1152。パッケージ全体で 4328 行です。

実車で残る確認は、非公開ソースの取得とビルド、文字の欠けやはみ出し、対応 ECU の値と `—` の表示、画面を離れたときの読み取り停止です。ホストでの模擬結果とは分けて記録します。

## 上流とライセンス

ベースは [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) の `22643d8` です。上流の全体説明は [英語 README](README.en.md) に残しています。この Store ソースに並ぶのは DPF 状態だけです。

アプリのライセンスは MIT です。[LICENSE](LICENSE) に cauliflowermossgrape と簡体字中国語訳の小白151（GitHub: JackieZ123430）の著作権表示、[NOTICE.zh-CN.md](NOTICE.zh-CN.md) に簡体字中国語訳のクレジットを残しています。「DPF 状態」の日本語訳は yu-orz です（[日本語のクレジット](kit/localization/credit.ja.json)）。日本語パッケージには `LICENSE`、`NOTICE.zh-CN.md`、Noto Sans CJK JP の [SIL Open Font License 1.1](kit/localization/fonts/OFL-NotoSansJP.txt) が入ります。
