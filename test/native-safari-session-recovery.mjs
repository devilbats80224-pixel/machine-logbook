// Fixture-only recovery: no alternate browser, no app retry, and no
// retry when a WebDriver session may already exist.
export async function startNativeSafariSession({start,status,relaunch}){
 try{return await start();}
 catch(error){
  const message=String(error?.message??'');
  if(!/Safari WebDriver POST \/session returned 500 session not created /u.test(message)||!message.includes('The session timed out while connecting to a Safari instance'))throw error;
  const readiness=await status();
  if(readiness?.ready!==true)throw error;
  await relaunch();
  const ready=await status();
  if(ready?.ready!==true)throw error;
  return start(); // exactly one recovery after proven initial startup failure
 }
}
