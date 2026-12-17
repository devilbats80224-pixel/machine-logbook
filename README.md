# 機台日誌
手機優先的設備事件日誌。首頁可「記一筆」或「查紀錄」，按機台、Chamber、類型、狀態篩選，也支援料號與常見同義詞。追加驗證結果會保留原紀錄與歷史。

## 試用
- 單檔版：`npm run build` 後用瀏覽器開啟 `dist/index.html`，新增內容留在此瀏覽器，不與其他裝置共享。
- 本機共用示範：`PORT=4173 npm start`，開啟 `http://127.0.0.1:4173`。同一服務上的分頁共用追加式日誌；重啟會從 `data/demo.jsonl` 讀回。示範不含正式登入、同事權限或跨機部署；不開對外監聽。
- 機台指定頁：加 `?machine=DEMO-A02`，可用於後續印製機台 QR Code。
- `npm ci && npm test && npm run build`；手機版瀏覽器驗證另執行 `npx playwright install chromium && npx playwright test browser`。

正式部署／CD：尚未指定。公開 GitHub 僅包含程式、合成測試與假資料，請勿輸入真實廠務紀錄、姓名、帳號或憑證。正式共用版須接核准的內網入口與登入權限；此 Repo 不包含 Excel。
