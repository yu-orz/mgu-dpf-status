# DPF 状態

BMW の iDrive 7 / 8 向けに、排気中の粒子を捕集するフィルター（ディーゼルの DPF、ガソリンの OPF）の情報を日本語で表示します。アプリ ID は `dpf_status_ja`、バージョンは `0.2.0`、ログ ID は `OAJ2` です。

**読み取り専用です。実車でのインストールと動作は未確認のため、配布は保留しています。** 表示は参考値で、故障診断や整備判断の代わりにはなりません。BMW の公式アプリではありません。

## 表示できる値と、表示しない値

既知のエンジン制御ユニット（ECU）だけがデータの読み取り対象です。車種・年式での対応は確認していません。

| 対象 | 表示する項目 |
|---|---|
| ディーゼル | すす・灰の量、フィルター手前の温度、差圧、再生回数、前回再生からの距離・時間・燃料消費量、再生間の平均距離 |
| ガソリン | OPF のすす・負荷・灰・温度。対応する 2 ECU 構成ではバンク 2 のすすも表示 |

欠測、応答拒否、範囲外の値は `—` と表示します。未知の ECU を見つけてもフィルター値を読みに行きません。メイン画面が前面にあり、フォーカスがあるときだけ読み取ります。画面を離れるか、設定が画面を覆うと、新たな読み取りと再試行を止めます。

### 色と通知の読み方

上段にすす量、差圧、DPF 入口温度をまとめました。緑は再生の目安未満、青は再生中の可能性、黄は欠測や通信エラーです。緑でもフィルターの健全性は保証できません。すす量や差圧に全車共通の警告値は設けていません。

ディーゼルでは入口温度がしきい値（初期値 500 °C）以上かどうかを毎回表示します。境界を越えた側で連続 2 回読み取れたら、メイン画面に開始または終了の推定を 10 秒間表示します。初回、温度欠測、しきい値変更、画面離脱の直後は比較をやり直します。温度低下は中断でも起こり得るので、終了通知で再生成功を断定しません。バックグラウンド監視やメーター通知はありません。

「平均間隔まで」は再生間の平均距離から前回再生後の距離を引いた参考値です。次回の開始予測には使えません。両方の距離が有効で平均未満、かつ入口温度が再生目安未満の場合だけ表示します。

### 強制再生を実装しない理由

- [上流 Service](https://github.com/cauliflowermossgrape/idrive7-apps/tree/main/apps/service) の [同梱コード](apps/service/main.js) にある測定値と履歴を参照しました。信号の購読や診断データの読み出しだけでは再生を要求できません。このアプリには診断ルーチン実行・書き込み・故障消去の経路がありません。
- [DPF Monitor](https://github.com/alexp50/bmw-apps/tree/main/apps/dpf_monitor) と [THE 7（旧 Cockpit Tools）](https://github.com/alexp50/bmw-apps/tree/main/apps/cluster_light_keeper) の履歴比較と通知を参考にしました。対象 DDE での作動信号と成功回数を使う完了判定は、このアプリの対象全体で検証できていません。
- Store 向けの [sas46 の実装](https://github.com/sas46/idrive7_dpf_app) は実験的な要求で再生後の燃料消費記録を書き換えます。安全な汎用要求の実績とは判断できません。
- [BMW SI B18 03 10](https://static.nhtsa.gov/odi/tsbs/2017/MC-10146535-9999.pdf) は対象車での ISTA 診断サービス機能と、故障状態、暖機、排気温度、燃料残量、走行条件を説明しています。今回の読み取りではこれらを総合確認できず、対象 ECU ごとの適切な診断手順も確定できません。画面の案内は一般的な目安です。警告が出た場合は車両の指示に従い、整備先に相談してください。

### デバッグログ（停車中に操作）

1. 読み取り後に「ログ」→「ログを保存・送信」を押します。送信先が空なら車載アプリの `data/dpf-debug.json` に保存し、保存先を表示します。自動送信はありません。
2. 送信するときは「送信先 URL を編集」で信頼できる HTTPS サーバーを指定します。「文字切替」で文字群を選び「URL を保存」を押します。「クリア」後に保存すると解除できます。URL は設定と変更履歴に残るので秘密情報や個人情報を含めないでください。128 文字以内、認証情報・クエリ・フラグメント不可です。
3. 表示された送信先を確認し、「ログを保存・送信」を押すと最新の内容で保存ファイルを置き換え、同じ JSON を 1 回 POST します。証明書を検証し、転送先には追従しません。10 秒でタイムアウトし、2xx だけを成功とします。保存失敗時は送信しません。送信失敗時もファイルは残ります。

mgu-brake-indicator 0.4.1 と mgu-adas-debug 0.6.0 の URL 編集・送信方式を参考にしました。本文は `schema: 1`、`app`、`version`、`records`。今回の起動中の直近 60 回までをメモリーに保持し、各行はエンジン種別、読み取りエラーの有無、推定しきい値、上表の測定値（数値または null）のみです。既存ファイルや通常ログは送信に使いません。VIN、ECU 識別子、位置、時刻、生電文、自由文、送信先は本文に含みません。通信先には接続元 IP が見えます。

## 配布承認後は Store で非公開の `main` を選ぶ

以下はレビュー済みのコミットが配布承認を得て、非公開の `main` に反映されたあとの登録方法です。2026-12-25 の引き継ぎ時点では DPF 専用のマニフェストは未コミットで、`HEAD` には上流の複数アプリ向けのマニフェストが残っていました。未レビューの `HEAD` を Store に登録したり、そこから実車にインストールしたりしないでください。

1. MGU Store のソース追加で `yu-orz/mgu-dpf-status` を入力し、「ブランチ」から `main` を選びます。リポジトリは非公開のままにし、このリポジトリの Contents を読み取れる GitHub トークンを Store に登録します。トークンはリポジトリや証跡に残さないでください。
2. 「DPF 状態」1 件が並ぶ想定です。依存ツールは `idrive7-renderd` 2.1.15 以上。このリポジトリではレンダラーを配布しないので、提供元のソース `cauliflowermossgrape/idrive7-apps` を残します。
3. ブランチソースと Python ビルドに対応した Store / updater が必要です。Python 3.12 は `mgu-python` が提供します。ビルド機能の最低要件は `mgu-python` 1.0.2、SDK 生成には `mgu-deploy` 0.3.2 です。これらは機能単体の下限です。実際には、使う Store / updater が指定する依存ツールのバージョンを満たしてください。

Store は BMW 純正アプリから `oap-sdk` を用意し、`mgu-repo.json` の指定で `kit/tools/build.py dpf_status_ja` をオフライン実行します。出力は `dist/dpf_status_ja@0.2.0.tgz` です。GitHub リリースのアセットを入れる方式ではありません。通常のビルドでも、Store 内で ID が変更されても、`app.json` の `language: "ja"` が日本語の指定になります。

## 開発機で表示と回帰を確認する

リポジトリのルートから実行します。プレビューに車や BMW SDK は不要です。

```sh
python3.12 kit/tools/test_ja.py
python3.12 kit/tools/build.py dpf_status_ja --preview-only
node kit/tools/test_ja.js
node kit/tools/test_dpf_status.js
node kit/tools/test_dpf_debug.js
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

日本語カタログは 156 項目です。翻訳元の `kit/runtime/locales/ja.tsv` を変更したら `python3 kit/tools/sync_locales.py ja` を実行し、`python3 kit/tools/bake_japanese.py` でアトラスを更新します。再生成には Pillow と Noto Sans CJK JP Medium 2.004 の TTC が必要です。現在の日本語アトラスは 48 px、570 字形、1024 × 1201。パッケージ全体で 4377 行です。

## 承認後の実車確認手順（未実施）

1. レビュー済みコミット、アプリ版、Store・依存ツール版、ID7 / ID8 を記録し、非公開ソースから車載ビルドします。プレビューや SDK スタブは使いません。
2. 停車中に日本語の欠け、単位、色、ログ画面と URL 編集からの戻りを確認します。対応 ECU の数値と欠測の「—」を確認し、設定・ログ・別画面への遷移時に新しい読み取りや再試行が止まることを確認します。
3. 自然に再生が起きた場合のみ、同乗者が入口温度、推定通知、再生回数、前回からの距離を照合します。再生を誘発する操作は行いません。運転者は走行中に操作しないでください。
4. 停車中に URL 未設定時の保存を確認します。管理下の HTTPS 受信先で、手動送信時だけの受信、許可項目、失敗時の表示を確認します。結果は模擬試験と分け、識別情報・トークン・SDK は記録しません。

## 上流とライセンス

ベースは [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) の `22643d8` です。上流の全体説明は [英語 README](README.en.md) に残しています。この Store ソースに並ぶのは DPF 状態だけです。

アプリのライセンスは MIT です。[LICENSE](LICENSE) に cauliflowermossgrape と簡体字中国語訳の小白151（GitHub: JackieZ123430）の著作権表示、[NOTICE.zh-CN.md](NOTICE.zh-CN.md) に簡体字中国語訳のクレジットを残しています。「DPF 状態」の日本語訳は yu-orz です（[日本語のクレジット](kit/localization/credit.ja.json)）。日本語パッケージには `LICENSE`、`NOTICE.zh-CN.md`、Noto Sans CJK JP の [SIL Open Font License 1.1](kit/localization/fonts/OFL-NotoSansJP.txt) が入ります。
