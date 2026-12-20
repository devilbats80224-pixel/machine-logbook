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
