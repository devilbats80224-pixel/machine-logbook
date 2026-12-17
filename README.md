# 機台日誌
手機優先的設備事件日誌。按機型標籤分類，Tool ID 可自填。Action 和料號各自逐格新增。支援 Chamber、事件類型、狀態、料號與同義詞搜尋。編輯留存舊版，刪除可還原，補驗證與交接保留。事件時間可依台灣時間補記，登錄時間保留，皆顯示西元完整日期，並可按班別篩選。支援單日或含起訖日的日期區間；結果用機型和年月兩層折疊，頁首「記一筆」一直可用。Chamber 可自訂，儲存後自動出現在填寫及查詢選單。

## 試用
- 單檔版：`npm run build` 後用瀏覽器開啟 `dist/index.html`，新增內容留在此瀏覽器，不與其他裝置共享。
- 本機共用示範：`PORT=4173 npm start`，開啟 `http://127.0.0.1:4173`。同一服務上的分頁共用追加式日誌；重啟會從 `data/demo.jsonl` 讀回。示範不含正式登入、同事權限或跨機部署；不開對外監聽。
- 機台指定頁：加 `?machine=DEMO-A02`，可用於後續印製機台 QR Code。
- `npm ci && npm test && npm run build`；手機版瀏覽器驗證另執行 `npx playwright install chromium && npx playwright test browser`。

私有試用已在 ChatGPT Sites，正式部署／CD 尚未指定。公開 GitHub 僅包含程式、合成測試與假資料，請勿輸入真實廠務紀錄、姓名、帳號或憑證。正式共用版須接核准的內網入口與登入權限；此 Repo 不包含 Excel。


## Vercel 正式共用版
- 正式前端建置：`npm run build:shared`；與私有下載／試用站是兩條部署路徑。這個版本沒有預設成員或示範紀錄，也不把共用資料寫入瀏覽器資料庫。
- 設定 Production 專用 `LOGBOOK_ORIGIN`（正式 HTTPS 網址）、`LOGBOOK_DATABASE_URL`（專案專用 Postgres，連線設定含 `sslmode=verify-full`，僅伺服器可用）、`LOGBOOK_DATABASE_CA`（供應商提供的公開 CA PEM）。資料庫憑證放在 Vercel Sensitive 環境變數，不進 Git、前端或預覽環境。
- 以具建表權限的連線先跑 `npm run migrate:shared`，只操作不對資料 API 開放的 `machine_logbook` schema；各表另啟用 RLS。正式執行帳號只需此 schema 的必要存取，無須管理其他資料庫。
- 由私有終端機執行 `npm run owner:shared` 一次，產生首條管理者連結。管理者可建立可填寫、唯讀的邀請，也可逐條停用；連結是通行權，請勿轉貼到公開地方。只有伺服器紀錄的連結名稱可作為來源，不代表真實人員身分。
- 開始接正式資料前，獨立驗收兩個瀏覽器互讀、未邀請不能讀、唯讀不能寫、同時更正不覆蓋及停用立即生效。完整回歸用本機／CI 的獨立 Postgres，不連正式資料庫。
