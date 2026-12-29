// No list/search or retry is initiated here. Lifecycle operations require
// one authorized detail witness and an explicit action for that record.
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
export function bindRecordLifecycle({record,role,request,isCurrent,action:requestedAction}={}){
 if(!record||!idPattern.test(record.id)||typeof record.archived!=='boolean'||
  !Number.isSafeInteger(record.expectedRevision)||record.expectedRevision<0||
  !['owner','editor'].includes(role)||record.archived&&role!=='owner'||
  typeof request!=='function'||typeof isCurrent!=='function')return null;
 const witness={id:record.id,archived:record.archived,revision:record.expectedRevision};
 const action=requestedAction??(witness.archived?'restore':'archive');
 if(action==='purge'&&(!witness.archived||role!=='owner')||!['archive','restore','purge'].includes(action)||action==='archive'&&witness.archived||action==='restore'&&!witness.archived)return null;
 let pending=false,consumed=false;
 return async({confirmed=false,permanentConfirmed=false}={})=>{
  if(pending||consumed||confirmed!==true||action==='purge'&&permanentConfirmed!==true||!isCurrent(witness))return 'blocked';
  pending=true;consumed=true;
  try{
   await request('/api/shared/records/'+witness.id+'/'+action,{method:'POST',body:{expectedRevision:witness.revision,...(action==='purge'?{confirmPermanent:true}:{})}});
   return 'saved';
  }catch(e){
   if(e?.status===409)return 'conflict';
   if(e?.status===401||e?.status===403)return 'locked';
   if(Number.isInteger(e?.status)&&e.status>=400&&e.status<500)return 'rejected';
   return 'unknown';
  }finally{pending=false;}
 };
}

// Explicit readback after an ambiguous/conflicting action. A scoped 404 can
// mean a successful archive/restore; try the alternate scope for the SAME id
// only. A returned revision is evidence about state, not a write receipt.
export async function readRecordLifecycleState({witness,request,allowMissing=false}={}){
 if(!witness||!idPattern.test(witness.id)||typeof witness.archived!=='boolean'||typeof request!=='function')return null;
 for(const archive of [witness.archived,!witness.archived]){
  let detail;
  try{detail=await request('/api/shared/records/'+witness.id+'?archive='+(archive?'1':'0'),{method:'GET'});}
  catch(e){if(e?.status===404)continue;return null;}
  if(detail?.id!==witness.id||detail.archived!==archive||
   !Number.isSafeInteger(detail.expectedRevision)||detail.expectedRevision<0)return null;
  return {id:detail.id,archived:archive,revision:detail.expectedRevision};
 }
 return allowMissing?{id:witness.id,missing:true}:null;
}
