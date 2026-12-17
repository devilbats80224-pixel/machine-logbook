import {poolFromEnv,createStore,migrate} from '../shared/store.mjs';
const [cmd,...args]=process.argv.slice(2);
const pool=poolFromEnv();
try{
 if(cmd==='migrate'&&!args.length){await migrate(pool);console.log('schema ready');}
 else if(cmd==='new-owner'&&args.length===0){
   if(!process.stdout.isTTY)throw Error('請在私有終端機執行；不要放入 CI 或記錄輸出。');
   const origin=new URL(process.env.LOGBOOK_ORIGIN||'');
   if(origin.protocol!=='https:'||origin.origin!==process.env.LOGBOOK_ORIGIN)throw Error('設定正式 HTTPS 入口後再產生邀請。');
   const v=await createStore(pool).addInvite({label:'管理者',role:'owner',days:365},true);
   console.log(origin.origin+'/#invite='+v.token);
 }else throw Error('用法：migrate | new-owner');
}catch(e){console.error(e.code==='23505'?'管理者已存在，不會重簽。':'操作失敗；檢查私有資料庫／環境配置。');process.exitCode=1;}
finally{await pool.end();}
