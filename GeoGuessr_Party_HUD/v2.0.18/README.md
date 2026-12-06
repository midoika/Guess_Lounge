# GeoGuessr Party HUD

**GeoGuessrのParty Lobbyで、マップ・ルール表示、勝ち数カウンター、ゲームURLコピーを使えるTampermonkey用スクリプトです。**

- **同梱バージョン：v2.0.18**
- **最後に全体公開した旧版：GeoGuessr Lobby Map Info v1.6.7**
- v1.6.7などの旧スクリプトは、GeoGuessr側のサイト更新でロビー情報の取得方式が変わったことなどにより、現在のページでは正常に動作しない場合があります。v2.0.18は、その変更への対応と機能追加を行った統合版です。

詳しい仕様やv1.6.7からの変更点は [README_DETAILS.md](README_DETAILS.md) を参照してください。

## 1. インストール

1. **Tampermonkey** をブラウザにインストールします。
2. ZIPを展開し、`GeoGuessr_Party_HUD_v2.0.18.user.js` をTampermonkeyに登録して保存します（Tampermonkeyの「新規スクリプト」に内容を貼り付けても可）。
3. **旧版 `GeoGuessr Lobby Map Info`、`GeoGuessr Game URL Copier`、他の版の `GeoGuessr Party HUD` を無効化**します。旧版はサイト更新により正常に動作しない場合があるため、統合版だけを有効にして二重起動を避けてください。
4. GeoGuessrのParty Lobbyを開き、必要に応じてページを再読み込みします。

## インストール方法

1. ブラウザに **Tampermonkey** をインストールします。
- [公式HP](https://www.tampermonkey.net/)
  - [Google Chrome版](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo?hl=ja&pli=1)
    ![Tampermonkeyインストール方法](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_install_Tampermonkey.png)
  - [Firefox版](https://addons.mozilla.org/ja/firefox/addon/tampermonkey/)
  - [Microsoft Edge版](https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd)
  
2. [GeoGuessr_Party_HUD_v2.0.18.user.js](https://github.com/midoika/Guess_Lounge/blob/main/GeoGuessr_Party_HUD/v2.0.18/GeoGuessr_Party_HUD_v2.0.18.user.js) に移動しコードをコピーします。
![設定ファイルのコピー方法](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_copy_js.png)
3. Tampermonkeyアイコン → `新規スクリプトを追加` を開きます。
![Tampermonkey開き方](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_open_Tampermonkey.png)
4. 最初から入っているコードを全部削除します。
5. 2でコピーしたコードを、Tampermonkeyのエディタへ貼り付けます。
6. `Ctrl + S` で保存します。
![Tampermonkeyに保存する方法](https://github.com/midoika/Guess_Lounge/blob/main/geoguessr-live-challenge-tampermonkey/how_to_save_code_on_Tampermonkey.png)
7. GeoGuessr の Party Lobby ページを開き直します。

一度保存すれば、Chrome / Firefox を再起動しても再設定は不要です。

## 2. 画面と操作

通常は、画面上部に以下の順で表示します。**Auto中はResetを隠し、鉛筆アイコンだけを小さく表示**します。

### オートモード
![オートモードの見た目](https://github.com/midoika/Guess_Lounge/blob/main/GeoGuessr_Party_HUD/v2.0.18/appearance.png)


### マニュアルモード
`Map: マップ名` ｜ 青勝ち数カウンタ`+`,`-` ｜ **青の勝ち数** ｜（中央の空白）｜ **赤の勝ち数** ｜ 赤勝ち数カウンタ`+`,`-` ｜ `Reset／↺` ｜ `Mode / Time / HP / 更新` ｜ `Copy Game URL`
![マニュアルモードの見た目](https://github.com/midoika/Guess_Lounge/blob/main/GeoGuessr_Party_HUD/v2.0.18/appearance_manual_mode.png)

| 表示・ボタン | 使い方 |
| --- | --- |
| **Map: マップ名** | 現在のマップを表示。クリックするとマップページを開きます。 |
| **Mode / Time / HP** | 移動制限・制限時間・初期HPを表示します。制限時間が無制限のときは `Time: ∞` と表示し、ロビーの設定変更にも自動追従します。 |
| **青・赤の勝ち数** | Duels / Team Duelsでは、ロビー参加者の `victories` を**自動取得**して表示します。取得できない場合は `–` です。 |
| **Reset枠内の小さな✎／↻ 切替アイコン** | Duels / Team Duelsで表示。標準は自動表示。**鉛筆（✎）**で手動へ切り替えると、その時点の `victories` を手動の勝ち数に引き継ぎます。**循環矢印（↻）**で自動へ戻しても、手動の値は自動値に反映しません。 |
| **手動時の青・赤の `+` / `−`** | それぞれの勝ち数を手動で増減します。**手動モードのときだけ**表示します。 |
| **手動時のReset ↺ 0–0** | 切替アイコンと同じ操作枠の中にあります。両チームの手動勝ち数を0に戻します。自動取得した値には影響しません。 |
| **青側の小さな `■`** | HUD全体を10%縮小します。すべてのモードで表示します。 |
| **赤側の小さな `■`** | HUD全体を10%拡大します。すべてのモードで表示します。 |
| **丸い更新アイコン** | マップ・設定を手動で再取得します。勝ち数はリセットしません。 |
| **Copy Game URL** | 現在のゲームURLをクリップボードにコピーします。 |
| **小さい目のボタン** | HUDを隠す／再表示する切り替えボタン。Copyボタンの隣にあります。 |

Duels / Team Duels以外（Live Challenge / Bullseyeなど）では**勝ち数カウンターとResetを非表示**にし、縮小・拡大の `■` だけを表示します。**中央の空白は全モードでDuelsと同じ広さ**です。

**小さな非表示ボタン（目のアイコン、27.5×27.5px）**はCopy Game URLの右隣です。押すとHUD全体を隠し、残った小さな目のボタンを押すと再表示します。ボタンの位置は画面端に収まるよう調整されます。非表示中も設定の自動更新は続きます。

青・赤カウンターの左右は、**赤チームで実際に対戦中の本人**に限って自動反転します。Presenter / Spectatingでは通常配置です。反転しても青・赤の勝ち数は入れ替わりません。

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
- **自動モード**の勝ち数はGeoGuessrのロビー情報から取得します。サーバー側で更新されない場合や参加者情報が欠ける場合は、手動モードに切り替えて記録してください。
- **GeoGuessr側のサイト更新**によって、ロビー情報の取得方式が変更されるとスクリプトが正常に動作しなくなる場合があります。旧版からの更新も、こうしたサイト側の変更への対応を含んでいます。これは**ブラウザの再読み込みとは別の話**です。
- 画面が重複表示される場合は、旧スクリプトや別バージョンが同時に有効になっていないか確認してください。

**詳細仕様・表示条件・保存キー・対応URL・更新間隔・困ったときの対処・変更履歴：** [README_DETAILS.md](README_DETAILS.md)
