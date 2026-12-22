# 美食打卡地圖

台中各區美食地圖＋打卡紀錄的網頁 App（PWA，可加到手機主畫面）。純靜態網站，不需要後端。

- 網址：https://wangwinston945-web.github.io/food/
- 打卡紀錄存在使用者自己的瀏覽器（localStorage），可用「備份與還原」搬移。

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` / `style.css` / `app.js` | App 本體 |
| `config.js` | 網站設定（回報用的 GitHub repo、地圖圖磚、之後的 Google 金鑰） |
| `towns/index.json` | 行政區清單（`area` 分組、`count` 家數，0 表示準備中） |
| `towns/<id>/stores.json` | 該區的店家資料 |
| `sw.js` / `manifest.webmanifest` / `icons/` | 離線快取與安裝到主畫面 |
| `privacy.html` / `terms.html` | 隱私權政策、使用條款 |
| `tools/validate.py` | 資料檢查工具 |

## 店家資料格式

```json
{"id":"qs001","name":"李鴨肉飯","cat":"在地小吃","type":"飯類","lat":24.27,"lng":120.57,"src":"manual"}
```

- `id`：永遠不要改，打卡紀錄靠它對應店家。新店家往後編號。
- `type`：決定分類、主題路線和徽章，請用 `typeOrder` 裡的名稱。
- `lat` / `lng`：沒有就不寫，店家只會出現在清單。
- `src`：位置來源，`manual`（自己標）、`osm:…`（OpenStreetMap 店家點）或 `geocode:osm`（用 OpenStreetMap 門牌把地址換成座標）。
- `approx`：`true` 表示只對到路段或市場附近，地圖上的圖示是虛線框，店家頁會寫「約略位置」。
- `addr`：店家地址（取自公開的推薦文或店家資訊）。
- `tag`：用「｜」分隔多個標籤；含「必比登」顯示紅色、含「IG」顯示漸層色。

**不要**把從 Google 地圖複製的評分、地址或座標放進來，Google 條款不允許。

## 標位置、新增店家（編輯模式）

1. 打開 `…/food/?edit=1`
2. 點店家 →「在地圖上標位置」→ 在地圖上點一下；已標的點可以直接拖曳
3. 上方「新增店家」可以加新店
4. 完成後按「匯出資料」，取代 `towns/<id>/stores.json`
5. 執行 `python3 tools/validate.py` 檢查，再上傳

修改只存在你的瀏覽器裡，匯出並上傳前其他人看不到。

## 新增一個行政區的店家

1. 建立 `towns/<新id>/stores.json`（可複製清水的格式，改 `id`、`name`、`center`、`stores`，店家 id 用新的前綴，例如大雅用 `dy001`。店家 id 全台中不能重複）
2. 在 `towns/index.json` 把那一區的 `count` 改成實際家數（還沒有的區先建一筆 `count: 0`）
3. 用編輯模式標位置，跑檢查工具，上傳

## 發佈新版本

改完檔案後，把 `sw.js` 第二行的版本號加一（例如 `foodmap-v5` → `foodmap-v6`），使用者才會拿到新版。

## 全台中模式

選單第一項「全台中」會同時載入所有 `count` 大於 0 的區。打卡紀錄用店家 id 對應，所以 id 一定要全台中唯一，`validate.py` 會檢查。編輯模式只能一次編一個區。

發佈時也要把 `index.html` 和 `sw.js` 裡 `style.css?v=…`、`app.js?v=…`、`config.js?v=…` 的版本號一起改，瀏覽器才不會用到舊檔。
