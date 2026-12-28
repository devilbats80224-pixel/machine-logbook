// Test-only exact current public portal card; not a general HTML parser.
export const MACHINE_PORTAL_ROOT='https://machine-logbook-beta.vercel.app/';
export function extractMachinePortalCard(html){
 if(typeof html!=='string')throw Error('Expected real public portal HTML');
 const cards=[...html.matchAll(/<(article|li)\b[^>]*\sclass="[^"]*\bcard\b[^"]*"[^>]*>[\s\S]*?<\/\1>/gu)].map(m=>m[0]);
 const machine=cards.filter(card=>[...card.matchAll(/<h3\b[^>]*>\s*機台日誌\s*<\/h3>/gu)].length===1);
 const anchors=card=>[...card.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gu)].map(m=>m[0]);
 const href=a=>[...a.matchAll(/\shref="([^"]+)"/gu)].map(m=>m[1]);
 const all=anchors(html).filter(a=>href(a).includes(MACHINE_PORTAL_ROOT));
 if(machine.length!==1||all.length!==1)throw Error('Expected one actual 機台日誌 portal card and its exact clean Vercel root');
 const entries=anchors(machine[0]),modern=machine[0].startsWith('<li');
 const label=modern?'打開':'開啟APP頁面';
 const button=entries[0]??'';
 const validPrimary=href(button).length===1&&href(button)[0]===MACHINE_PORTAL_ROOT&&/<a\b[^>]*\sclass="[^"]*\bbtn\b[^"]*"[^>]*>/u.test(button)&&button.endsWith('>'+label+'</a>');
 const validSop=entries.length===2&&href(entries[1]).length===1&&href(entries[1])[0]===MACHINE_PORTAL_ROOT+'sop/'&&/<a\b[^>]*\sclass="[^"]*\bsecondary\b[^"]*"[^>]*>/u.test(entries[1])&&entries[1].endsWith('>'+(modern?'閱讀 SOP':'閱讀 SOP（圖文）')+'</a>');
 if(!validPrimary||button!==all[0]||(modern&&!/\sdata-tool="machine-logbook"/u.test(machine[0]))||(!validSop&&(modern||entries.length!==1)))throw Error('Expected exact 機台日誌 card primary link and known SOP secondary');

 return Object.freeze({cardHTML:machine[0],anchorHTML:entries[0],href:MACHINE_PORTAL_ROOT,label});
}
