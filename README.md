# 機台日誌
手機優先的設備事件日誌。按機型標籤分類，Tool ID 可自填。Action 和料號各自逐格新增。支援 Chamber、事件類型、狀態、料號與同義詞搜尋。編輯留存舊版，刪除可還原，補驗證與交接保留。事件時間可依台灣時間補記，登錄時間保留，皆顯示西元完整日期，並可按班別篩選。支援單日或含起訖日的日期區間；結果用機型和年月兩層折疊，頁首「記一筆」一直可用。Chamber 可自訂，儲存後自動出現在填寫及查詢選單。

## 試用
- 單檔版：`npm run build` 後用瀏覽器開啟 `dist/index.html`，新增內容留在此瀏覽器，不與其他裝置共享。
- 本機共用示範：`PORT=4173 npm start`，開啟 `http://127.0.0.1:4173`。同一服務上的分頁共用追加式日誌；重啟會從 `data/demo.jsonl` 讀回。示範不含正式登入、同事權限或跨機部署；不開對外監聽。
- 機台指定頁：加 `?machine=DEMO-A02`，可用於後續印製機台 QR Code。
- `npm ci && npm test && npm run build`；手機版瀏覽器驗證另執行 `npx playwright install chromium && npx playwright test browser`。

私有試用已在 ChatGPT Sites，正式部署／CD 尚未指定。公開 GitHub 僅包含程式、合成測試與假資料，請勿輸入真實廠務紀錄、姓名、帳號或憑證。正式共用版須接核准的內網入口與登入權限；此 Repo 不包含 Excel。
