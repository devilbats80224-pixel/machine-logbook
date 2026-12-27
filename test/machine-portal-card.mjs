// Test-only exact current public portal card; not a general HTML parser.
export const MACHINE_PORTAL_ROOT='https://machine-logbook-beta.vercel.app/';
export function extractMachinePortalCard(html){
 if(typeof html!=='string')throw Error('Expected real public portal HTML');
 const cards=[...html.matchAll(/<article\b[^>]*\sclass="[^"]*\bcard\b[^"]*"[^>]*>[\s\S]*?<\/article>/gu)].map(m=>m[0]);
 const machine=cards.filter(card=>[...card.matchAll(/<h3\b[^>]*>\s*機台日誌\s*<\/h3>/gu)].length===1);
 const anchors=card=>[...card.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gu)].map(m=>m[0]);
 const href=a=>[...a.matchAll(/\shref="([^"]+)"/gu)].map(m=>m[1]);
 const all=anchors(html).filter(a=>href(a).includes(MACHINE_PORTAL_ROOT));
 if(machine.length!==1||all.length!==1)throw Error('Expected one actual 機台日誌 portal card and its exact clean Vercel root');
 const entries=anchors(machine[0]);if(entries.length!==1||entries[0]!==all[0]||href(entries[0]).length!==1||href(entries[0])[0]!==MACHINE_PORTAL_ROOT||!/<a\b[^>]*\sclass="[^"]*\bbtn\b[^"]*"[^>]*>\s*開啟APP頁面\s*<\/a>/u.test(entries[0]))throw Error('Expected exact 機台日誌 card primary 開啟APP頁面 link');
 return Object.freeze({cardHTML:machine[0],anchorHTML:entries[0],href:MACHINE_PORTAL_ROOT});
}
