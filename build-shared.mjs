import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {sharedLaunchHtml,sharedLaunchBytes} from './scripts/shared-launch-icons.mjs';
const dst='dist/shared';
mkdirSync(dst,{recursive:true});
for(const asset of ['core.mjs','app.mjs','style.css','paged-viewer.mjs','bounded-record-lifecycle.mjs','bound-editor.mjs','summary-ui.mjs','summary-view.mjs','summary-contract.mjs'])
 copyFileSync('web/'+asset,dst+'/'+asset);
let html=readFileSync('web/index.html','utf8')
 .replace('<title>機台日誌</title>','<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><meta name="logbook-mode" content="shared"><title>機台日誌</title>')
 .replace('<a class="quick-add" href="#new" data-start>','<a class="quick-add" href="#new" data-start hidden>')
 .replace('<main class="wrap">','<section class="wrap gate"><div class="panel"><h1>機台日誌</h1><p id="gate-message" role="status">正在檢查邀請連結…</p><p id="gate-help" hidden>管理者請開啟原本私下收到的管理連結；同事請使用原邀請連結。若這個瀏覽器的登入仍有效，直接開啟入口即可。</p><form id="invite-paste" hidden><label>管理或邀請連結<input id="invite-address" type="password" maxlength="1024" autocomplete="off" spellcheck="false" autocapitalize="none" required></label><button class="primary" type="submit">使用連結進入</button></form><details id="owner-password-panel" hidden><summary>管理者密碼登入</summary><form id="owner-password-form"><label>管理者密碼<input id="owner-password" type="password" maxlength="43" autocomplete="current-password" spellcheck="false" autocapitalize="none" required></label><button class="primary" type="submit">管理者登入</button></form><p>同事仍使用邀請連結，不需要密碼。</p></details></div></section><main class="wrap" hidden>')
 .replace('id="mode">示範資料','id="mode">尚未登入')
 .replace('例：抽氣慢、真空、DEMO-OR-042','搜尋動作、設備、料號或耗材')
 .replace('只用假資料試填。這個預覽的新增紀錄只留在目前瀏覽器。','共用紀錄會儲存到這個機台日誌的資料庫。')
 .replace('機台日誌 · 示範版 · 請勿輸入真實機台或人員資料','機台日誌 · 邀請連結共用');
writeFileSync(dst+'/index.html',sharedLaunchHtml(html));
for(const [name,bytes] of sharedLaunchBytes(name=>readFileSync('web/'+name)))writeFileSync(dst+'/'+name,bytes);

import {buildIllustratedGuide} from './scripts/illustrated-sop.mjs';
buildIllustratedGuide('illustrated-sop',dst+'/sop');

// Only formal Vercel builds publish their exact Git runtime identity. Local test builds are unchanged.
import {writeRuntimeManifest} from './scripts/release-runtime-manifest.mjs';
if(process.env.VERCEL==='1')writeRuntimeManifest({output:dst,commit:process.env.VERCEL_GIT_COMMIT_SHA});
