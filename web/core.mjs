export const machines = ['DEMO-A01','DEMO-A02','DEMO-B01'];
export const chambers = ['A','B','C','共用'];
export const types = ['異常','保養','換件','交接'];
export const statuses = ['待驗證','已復機','未排除'];
const concepts = [['真空','抽不上去','抽氣慢','抽氣速度偏慢','base pressure','vacuum'], ['漏水','滲水','積水'], ['換件','零件更換','更換零件']];
const norm = v => String(v ?? '').normalize('NFKC').toLowerCase().replace(/[\s_\-]+/gu,'');
export function search(records, filters = {}) {
  const tokens = (filters.q || '').normalize('NFKC').toLowerCase().match(/base\s+pressure|[^\s,，、]+/gu) || [];
  return records.filter(r => ['machine','chamber','type','status'].every(k => !filters[k] || filters[k] === r[k])).filter(r => {
    const hay = norm([r.machine,r.chamber,r.type,r.status,r.part,r.action,...r.updates.map(v=>v.note)].join(' '));
    return tokens.every(t => (concepts.find(g => g.some(s => norm(t)===norm(s))) || [t]).some(word=>hay.includes(norm(word))));
  }).sort((a,b) => b.created.localeCompare(a.created));
}
const select = (arr,v) => {if (!arr.includes(v)) throw Error('請選擇有效項目');return v};
const line = (v,max,min=0) => {if(typeof v!=='string'||v.trim().length<min||v.trim().length>max) throw Error('請檢查必填欄位及文字長度');return v.trim();};
export function record(input,id,created,actor) {
  return {id,created,actor,machine:select(machines,input.machine),chamber:select(chambers,input.chamber),type:select(types,input.type),part:line(input.part,80),action:line(input.action,600,1),status:'待驗證',updates:[]};
}
export function followup(input,at,actor) {
  return {at,actor,status:select(statuses,input.status),note:line(input.note,600,1)};
}
export const seed = [
  {...record({machine:'DEMO-A02',chamber:'B',type:'換件',part:'DEMO-OR-042',action:'確認抽氣速度偏慢，更換示意用密封件。'},'example-1','2026-12-17T06:50:00.000Z','示範・白班')},
  {...record({machine:'DEMO-A01',chamber:'A',type:'保養',part:'DEMO-FLT-01',action:'完成例行檢查並更換示意用濾芯。'},'example-2','2026-12-17T03:00:00.000Z','示範・白班'),status:'已復機',updates:[{at:'2026-12-17T04:15:00.000Z',actor:'示範・接班',status:'已復機',note:'驗證結果正常，已交還。'}]},
  {...record({machine:'DEMO-B01',chamber:'共用',type:'異常',part:'',action:'發現外側積水，已記錄位置並通知接班。'},'example-3','2026-12-16T13:21:00.000Z','示範・晚班'),status:'未排除',updates:[{at:'2026-12-16T14:00:00.000Z',actor:'示範・晚班',status:'未排除',note:'等後續確認來源。'}]}
];
