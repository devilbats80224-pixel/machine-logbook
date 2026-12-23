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
- 選用管理者密碼登入：只在正式站伺服器設定 `LOGBOOK_OWNER_PASSWORD_SHA256`，值為獨立隨機 32 bytes 的 base64url（43 字元）通行碼之 SHA-256 十六進位摘要，不直接使用一般短密碼；原始通行碼僅私下交付管理者，不入 Git、環境變數日誌或 URL。未設定、格式錯誤皆維持原管理連結。這不建立第二位管理者；原管理權限到期或停用時，密碼也不能登入，既有同事邀請、期限、停用機制不受影響。只有正式站設定有效摘要才會出現「管理者密碼登入」。更換或移除摘要會停止使用舊密碼新增登入，但已有效的管理者登入仍受原 7 天上限及管理權限期限／停用控制。此選用入口使用 256-bit 隨機通行碼與固定時間比對，沒有獨立的跨伺服器登入次數限制；請勿使用自己想的短密碼或重複使用其他網站密碼。
- 開始接正式資料前，獨立驗收兩個瀏覽器互讀、未邀請不能讀、唯讀不能寫、同時更正不覆蓋及停用立即生效。完整回歸用本機／CI 的獨立 Postgres，不連正式資料庫。

### 同事邀請有效期

預設仍為 30 天，也可選 7、90 天或「不限期（可手動停用）」。
不限期僅限同事唯讀／可填寫連結；瀏覽器登入最多 7 天，之後可重新開啟原連結。
停用會立即拒絕該連結和它產生的登入，其他連結不受影響。
部署時先套用可重複執行的向前相容資料庫變更。若回退到舊版程式，
有限期連結和紀錄仍能使用；新版不限期連結會暫時被舊版拒絕。
回退程式時不要移除可空欄位或把既有不限期連結改成其他期限。

### 分頁清單介面（僅限明確啟用的測試）

`POST /api/shared/record-summaries` 是唯讀查詢，沿用共用版的登入、同源檢查與
`private, no-store`；條件放在 JSON，不放在網址。可送 `q`、`model`、`machine`、
`chamber`、`type`、`shift`、`status`、`dateFrom`／`dateTo`
（台北時間，含起迄日）、`archive`（預設否）、`pageSize`（預設 30，最多 50）
及上一次的 `cursor`。分類欄位使用原有選項的值；關鍵字沿用全庫查詢，包括交接內容與同義詞。
回應只含 `items` 摘要與 `nextCursor`，不包含動作、料號、交接或修訂的內文。
有 `nextCursor` 就可使用同一組條件繼續，**即使本次沒有命中**；只有
`nextCursor: null` 才表示掃完，沒有檔期或保存筆數上限。跨次查詢不是固定快照。

舊清單、表單、邀請與寫入不變；正式入口不會啟用分頁測試。沒有啟用 epoch 測試時，摘要路由不對已登入使用者提供內容（404），也不開放舊式分頁。

### Bounded record-read fixtures (not activated)

The staged server handler has an explicit, default-off fixture flag for a
protected single-record GET and a distinct model, Tool ID, and Chamber facet
GET. Each request evaluates the invitation/session and its selected data in
the same PostgreSQL statement. Active versus archived is explicit; the facet
options intentionally do not narrow to a date, keyword, or already selected
Chamber. Responses never substitute a full-record list for facets. Facet scopes
larger than the bounded result limit fail without returning a partial list.

The separately opt-in summary cursor now has a disposable PostgreSQL contract.
`shared/record-epoch.sql` is not in the normal migration path; its caller
also rejects non-test schema names. The trigger changes one schema-local epoch
within each successful data-changing statement, so rolled-back/uncommitted
changes are invisible. A versioned summary read validates authorization,
collection fingerprint and candidate rows in one statement. The cursor binds
the same query/collection fingerprint; stale continuation returns 409
`SUMMARY_RESTART_REQUIRED` with no rows. A legacy cursor or changed filter is
invalid in this pilot mode. The new summary route is unavailable by default; the existing full list remains unchanged.

The detail and facet requests independently authorize their own snapshots.
They do not claim a common collection epoch across separate requests. No
runtime role grants or production database migration have been added. The
shared web client, deployment entry point, and existing mutation/history
routes still do not enable these pilots.

The restricted-service fixture demonstrates ordinary writes without direct
epoch access. The bound trigger and stamp reader have fixed system-only
search paths and static schema-local targets; the trigger refuses an unexpected
schema/table/OID/event and has no public executable permission. The service
role may receive narrowly reviewed EXECUTE on the stamp reader only, not
SELECT/UPDATE on the raw counter table. Synthetic NOLOGIN function owners
were each granted only the needed counter columns, with no record, invite
or session rights. Before any real activation, independently review the
dedicated function owners, explicit reader grant and schema/environment
rollback. The test installer grants no production permissions or ownership.

### Lazy read of revisions and handoffs (isolated pilot)

The additional history pilot needs the explicitly enabled read and epoch
pilots too. The opted-in detail response contains the current entry header,
actions and parts, the edit revision count, handoff count, and two opaque
history cursors. It never embeds revision or handoff bodies. A cursor is
bound to the exact record, active/archived scope, history type, and current
collection snapshot, and is never an authorization token. After a write a
stale link returns the same 409 restart signal as the summary pilot.

History is read in reverse append order by exact one-based ordinal, even when
timestamps are the same. The database indexes at most 20 entries of the
chosen array and only returns complete entries within a bounded byte window.
An oversized single legacy event is held rather than truncated or skipped.
Each response independently rechecks the session/invite within the same
statement. The ordinary client/detail/list and production migration or grants
are not changed.

### Optional large facet paging (isolated pilot)

With explicit bounded-read, epoch, and facet-paging flags enabled, a guarded
POST to the facet route can use either global `entry` Chamber suggestions or
`filter` options for model, Tool ID or Chamber. Entry uses both active and
archived records plus the existing default Chambers; filter options accept
an explicit active/archived scope and optional exact case-sensitive prefix.
Duplicates are exact, so differing stored case or spellings remain separately
selectable. Taipei dates and general keywords continue to filter records,
never the choices themselves. The query returns at most 40 option values,
using the collection authorization/version snapshot and a scoped opaque
continuation; changes yield the existing restart signal. Old GET/default
behavior, official frontend and deployment configuration remain unchanged.

The required CI job also exercises the nonbundled phone-sized browser fixture
against disposable PostgreSQL using the same protected handler. No test enables
the pilot in an official browser or production migration.

### Protected record paging (operator release gate)
The ordinary deployed logger remains in legacy presentation when
`LOGBOOK_PAGED_READS` is unset. The only enabling value is
`qualified-epoch-v1`. It gates paging, scoped detail/history/facets and the
bounded editing path together. With the setting present, unknown or drifted
epoch authorization fails closed; do not turn error responses into a full-list
fallback. The Vercel handler does not run database migrations.
Before any activation, independently verify exact required CI on the release
SHA (including synthetic PostgreSQL 17.12), then attest the audited protected
runtime identity and the qualified additive `migrations/record-epoch.sql`.
Rollback by unsetting the activation and restoring the verified default
package if needed. Leave additive schema installed during application rollback;
never revert records, invitation grants or sessions.

### CI：原生 iPhone Simulator Safari

GitHub Actions 的 **Native iOS Simulator Safari invite lifecycle** 在託管的 macOS 上使用 Apple Safari WebDriver 鎖定新建的 iPhone 模擬器，不能用桌面 Safari 或行動尺寸 Chromium 代替。測試先唯讀核對正式入口的「開啟機台日誌」連結，再把同一個入口標籤指向隔離的 HTTPS 測試站。測試站使用正常 Vercel 網頁封裝與 API 路由、一次性的 PostgreSQL 17 及合成邀請，不連正式資料庫、不操作正式連結。

測試重點：首次邀請、同一 Safari 工作階段由入口直接重進、登入到期後用原不限期邀請續登、管理員停用單一邀請，以及舊登入不能讀寫、另一個既有登入仍可使用。這不等於實機 Safari 的一般分頁、私密分頁、從主畫面捷徑開啟，或 iOS 回收程序後的長期保留測試。
