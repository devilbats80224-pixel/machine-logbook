// Isolated presenter adapter. A closure binds the visible form to the
// authorized detail identity and action, never to summary history arrays.
export function bindEditorSubmission(view,selection){
 const {kind,record}=selection??{};
 if(!['edit','handoff'].includes(kind)||!record?.id||record.archived!==false||
  !Number.isSafeInteger(record.expectedRevision)||record.expectedRevision<0)return null;
 const identity={id:record.id,revision:record.expectedRevision};
 return async form=>{
  if(!view.setDraft(kind,form,identity))return false;
  return view.saveDraft(identity.id,kind);
 };
}

// Narrow host bridge. Only a positively acknowledged write refreshes and
// reopens. A lost/failed readback can never make the writer retry.
export function mountBoundEditReadback({view,selection,refreshCurrent,stillCurrent=()=>true}){
 if(selection?.kind!=='edit'||typeof refreshCurrent!=='function')return null;
 const submit=bindEditorSubmission(view,selection);
 if(!submit)return null;
 const id=selection.record.id;
 return async fields=>{
  if(!stillCurrent()||!await submit(fields))return {saved:false,reopened:false};
  try{
   if(!stillCurrent())return {saved:true,reopened:false};
   await refreshCurrent();
   return {saved:true,reopened:stillCurrent()&&await view.openRecord(id,'read')===true};
  }catch{return {saved:true,reopened:false};}
 };
}
