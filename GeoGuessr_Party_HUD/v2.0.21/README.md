# GeoGuessr Party HUD

**GeoGuessrのParty LobbyとBroadcast（公式観戦）画面で、マップ・ルール表示、勝ち数カウンター、ゲームURLコピーを使えるTampermonkey用スクリプトです。**

- **同梱バージョン：v2.0.21**
- **最後に全体公開した旧版：GeoGuessr Lobby Map Info v1.6.7**
- v1.6.7などの旧スクリプトは、GeoGuessr側のサイト更新でロビー情報の取得方式が変わったことなどにより、現在のページでは正常に動作しない場合があります。v2.0.21は、その変更への対応と機能追加を行った統合版です。

詳しい仕様やv1.6.7からの変更点は [README_DETAILS.md](README_DETAILS.md) を参照してください。

## 1. インストール

1. **Tampermonkey** をブラウザにインストールします。
2. ZIPを展開し、`GeoGuessr_Party_HUD_v2.0.21.user.js` をTampermonkeyに登録して保存します（Tampermonkeyの「新規スクリプト」に内容を貼り付けても可）。
3. **旧版 `GeoGuessr Lobby Map Info`、`GeoGuessr Game URL Copier`、他の版の `GeoGuessr Party HUD` を無効化**します。旧版はサイト更新により正常に動作しない場合があるため、統合版だけを有効にして二重起動を避けてください。
4. **Chromeの場合**は、`chrome://extensions/` → Tampermonkey →「詳細」で「ユーザースクリプトを許可」をオンにします。Chrome 138以降ではこの許可が必要になることがあります（Tampermonkey公式FAQ参照）。
5. GeoGuessrのParty LobbyまたはBroadcastリンクを開き、必要に応じてページを再読み込みします。

対象ページ：
- `https://www.geoguessr.com/party/lobby/…`、および `https://www.geoguessr.com/party/lobby`（ロビーを選択済みの場合）
- **`https://www.geoguessr.com/party/broadcast/{partyId}`**（Duels / Team Duelsの公式Broadcast観戦画面）

**BroadcastではURL内のpartyIdから公式Party APIを取得し、同じHUDを重ねて表示します。** Broadcast URLを新たにコピーする機能ではありません。既存のGame URLコピーはBroadcast上でも利用できます。

**npm・Node.js・外部ライブラリは不要です。**

## インストール方法

1. ブラウザに **Tampermonkey** をインストールします。
   - [公式HP](https://www.tampermonkey.net/)
   - [Google Chrome版](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo?hl=ja&pli=1)

     ![Tampermonkeyインストール方法](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_install_Tampermonkey.png)

   - [Firefox版](https://addons.mozilla.org/ja/firefox/addon/tampermonkey/)
   - [Microsoft Edge版](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd)

2. [GeoGuessr_Party_HUD_v2.0.21.user.js](GeoGuessr_Party_HUD_v2.0.21.user.js) を開いてコードをすべてコピーします（ZIPから取り出したファイルを直接登録しても構いません）。

   ![設定ファイルのコピー方法](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_copy_js.png)

3. Tampermonkeyアイコン → **「新規スクリプトを追加」**を開きます。

   ![Tampermonkey開き方](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_open_Tampermonkey.png)

4. 最初から入っているコードをすべて削除します。
5. 手順2でコピーしたコードをTampermonkeyのエディタへ貼り付けます。
6. `Ctrl + S` で保存します。

   ![Tampermonkeyに保存する方法](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_save_code_on_Tampermonkey.png)

7. GeoGuessrの **Party LobbyまたはBroadcast** ページを開き直します。

一度保存すれば、ブラウザを再起動しても通常は再設定不要です。**他バージョンのHUDは無効**にしてください。ChromeではTampermonkey拡張機能の「ユーザースクリプトを許可する」も確認してください。

## 2. 画面と操作

通常は、画面上部に以下の順で表示します。**Auto中はResetを隠し、鉛筆アイコンだけを小さく表示**します。

### オートモード

`Map: マップ名` ｜ **青の勝ち数（自動）** ｜（中央の空白）｜ **赤の勝ち数（自動）** ｜ `✎` ｜ `NM / Time: 40s / HP: 6000 / 更新` ｜ `Copy Game URL`

![オートモードの見た目（v2.0.18の参考画像）](https://github.com/midoika/Guess_Lounge/blob/main/GeoGuessr_Party_HUD/v2.0.18/appearance.png)

### マニュアルモード

`Map: マップ名` ｜ 青側の `+` / `−` ｜ **青の勝ち数** ｜（中央の空白）｜ **赤の勝ち数** ｜ 赤側の `+` / `−` ｜ `Reset / ↻` ｜ `NM / Time: 40s / HP: 6000 / 更新` ｜ `Copy Game URL`

![マニュアルモードの見た目（v2.0.18の参考画像）](https://github.com/midoika/Guess_Lounge/blob/main/GeoGuessr_Party_HUD/v2.0.18/appearance_manual_mode.png)

> **画面画像について：** GitHubのv2.0.18にある画像を参考として使用しています。v2.0.21では `Mode:` の文字をなくし、時間の秒表記を統一し、Copyボタン幅を縮小しています。画像内の表示と一部異なります。

| 表示・ボタン | 使い方 |
| --- | --- |
| **Map: マップ名** | 現在のマップを表示。クリックするとマップページを開きます。 |
| **モード / Time / HP** | `Mode:` の見出しは省略し、`NM` / `NMPZ` / `Move` などを直接表示。時間は `Time: 40s` のように秒で統一、無制限は `Time: ∞`（sなし）。HPは従来通り。ロビーの設定変更にも自動追従します。 |
| **青・赤の勝ち数** | Duels / Team Duelsでは、参加者の `victories` を**自動取得**して表示します。Broadcast側で参加者情報が得られない場合は `–` です。 |
| **Reset枠内の小さな✎／↻ 切替アイコン** | Duels / Team Duelsで表示。標準は自動表示。**鉛筆（✎）**で手動へ切り替えると、その時点の `victories` を手動の勝ち数に引き継ぎます。**循環矢印（↻）**で自動へ戻しても、手動の値は自動値に反映しません。 |
| **手動時の青・赤の `+` / `−`** | それぞれの勝ち数を手動で増減します。**手動モードのときだけ**表示します。 |
| **手動時のReset ↺ 0–0** | 切替アイコンと同じ操作枠の中にあります。両チームの手動勝ち数を0に戻します。自動取得した値には影響しません。 |
| **青側の小さな `■`** | HUD全体を10%縮小します。すべてのモードで表示します。 |
| **赤側の小さな `■`** | HUD全体を10%拡大します。すべてのモードで表示します。 |
| **丸い更新アイコン** | マップ・設定を手動で再取得します。勝ち数はリセットしません。 |
| **Copy Game URL** | 現在のゲームURLをクリップボードにコピーします。ボタンを従来の80pxから64pxへコンパクト化（小画面は56px）。 |
| **小さい目のボタン** | HUDを隠す／再表示する切り替えボタン。Copyボタンの隣にあります。 |

Duels / Team Duels以外（Live Challenge / Bullseyeなど）では**勝ち数カウンターとResetを非表示**にし、縮小・拡大の `■` だけを表示します。**中央の空白は全モードでDuelsと同じ広さ**です。

**小さな非表示ボタン（目のアイコン、27.5×27.5px）**はCopy Game URLの右隣です。押すとHUD全体を隠し、残った小さな目のボタンを押すと再表示します。ボタンの位置は画面端に収まるよう調整されます。非表示中も設定の自動更新は続きます。

青・赤カウンターの左右は、**赤チームで実際に対戦中の本人**に限って自動反転します。Presenter / Spectatingでは通常配置です。反転しても青・赤の勝ち数は入れ替わりません。

**Broadcastでの注意点：** `partyId` を利用して読み取り専用のパーティー情報APIを呼び出します。APIに参加者情報がない場合は、公開された参加コードを使用してロビーHTMLも取得を試みます（参加操作は行いません）。取得できない場合、勝ち数は `–` となります。Broadcastは観戦画面なので、本人が赤チームでもカウンターを左右反転しません。APIがログインなどを要求したりGeoGuessr側で仕様が変更された場合はHUD表示が失敗する可能性があります。Broadcast画面でのHUD表示は利用者環境で動作報告があります。ただし、すべての環境での動作を保証するものではありません。

**自動表示の仕様：** 各色の参加者の `victories` を読み取り、Team Duelsでは二重計上を防ぐため色ごとの**最大値**を表示します。自動表示は定期更新されます。**自動→手動の切替時に限り、取得できた自動値で手動値を更新・保存**します。値が未取得の色は既存の手動値を保持します。**手動→自動の切替では値を引き継ぎません。** Auto中は＋／−とResetの余分な表示幅をなくして、**数字と倍率ボタンを詰め、鉛筆アイコンだけの小さな枠**に収めます。Manualへ切り替えると＋／−とResetが表示されます。ボタン自体の大きさは引き伸ばしません。切替状態は保存せず、再読み込みや別ロビーへの移動後は自動表示に戻ります。

## 3. URLコピーで知っておくこと

- 対応：**Live Challenge / Duels / Team Duels / Bullseye**。
- 試合が始まっておらずゲームIDが未発行の場合はコピーできません。
- 結果表示時は**Copyボタンが約10秒光ります（最初の吹き出しは出ません）**。
- ゲームIDが消えてから**5分間**は直前のURLをコピーできます。
- 失効する**最後の10秒**に再点滅し、**Copyボタンの中で `残り 10s → 1s` とカウントダウン**します（吹き出しは出ません）。
- 次のゲームが始まったら、5分を待たずに**新しいゲームIDを優先**します。

## 4. 注意点

- **ページの再読み込みはしても問題ありません。** 現在のロビー情報は再取得されます。
- **再読み込みしても残るもの：** ブラウザ内（`localStorage`）に保存した**手動モードの勝ち数**と表示倍率。非表示状態は再読み込みで解除されます。
- **再読み込みで消えるもの：** 結果画面などで一時保持している**直前のゲームID（最大5分間）**。終了したゲームのURLが必要なときは、再読み込みする前にコピーしてください。
- **自動モード**の勝ち数はGeoGuessrのパーティー・ロビー情報から取得します。サーバー側で更新されない場合や参加者情報が欠ける場合は、手動モードに切り替えて記録してください。
- **GeoGuessr側のサイト更新**によって、ロビー情報の取得方式が変更されるとスクリプトが正常に動作しなくなる場合があります。旧版からの更新も、こうしたサイト側の変更への対応を含んでいます。これは**ブラウザの再読み込みとは別の話**です。
- 画面が重複表示される場合は、旧スクリプトや別バージョンが同時に有効になっていないか確認してください。

**詳細仕様・表示条件・保存キー・対応URL・更新間隔・困ったときの対処・変更履歴：** [README_DETAILS.md](README_DETAILS.md)

## 5. BroadcastにHUDが見えない場合

- Broadcastで**マップ枠もCopyも目のアイコンも1個も出ない**場合、まずTampermonkeyがそのタブで実行されているか確認してください。Chromeで「ユーザースクリプトを許可」がオフだと、このスクリプトを更新しても表示されません。
- `F12` → Console（コンソール）を開いて再読み込みし、`[GeoGuessr Party HUD v2.0.21] started: Broadcast` があるか確認してください。出てこなければ拡張機能の実行許可・サイトへのアクセス権・インストール状態を確認してください。
- この起動ログがあっても表示されない場合、Consoleに `document.getElementById('gg-party-map-panel')` を入力してください。`null` ならHUD要素が未生成、要素が出るならCSS等の描画問題です。
- v2.0.20では、Broadcastへの画面遷移などでHUDのスタイル要素がDOMから外れたとき、自動で復旧するよう修正しました。APIが403等を返しても、スクリプトが動いていれば「Map unavailable」などを画面上部に出す設計です。
- 起動ログが出ているのに実際のBroadcastページで表示されない場合は、Consoleの赤いエラーとTampermonkeyのインストール済み画面を共有すると、原因をさらに特定できます。

## v2.0.21 での表示調整

- `Mode:` ラベルを削除（表示例：`NM`）。
- 制限時間は常に秒単位の `Time: 40s` など。無制限なら `Time: ∞`、未取得は `Time: ?`。
- HPの表示は変更なし。
- コピー用ボタン幅を80px→64px（720px以下は56px）に縮小し、周辺の余白も少し縮小。
- ロビー・Broadcastの両方に適用。Auto/ManualカウンターやURLコピーの動作は従来通り。
