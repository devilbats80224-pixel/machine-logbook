// Fixture-only recovery: no alternate browser, no app retry, and no
// retry when a WebDriver session may already exist.
export async function startNativeSafariSession({start,status,relaunch,onRecovery=()=>{}}){
 try{return await start();}
 catch(error){
  const message=String(error?.message??'');
  if(!/Safari WebDriver POST \/session returned 500 session not created /u.test(message)||!message.includes('The session timed out while connecting to a Safari instance'))throw error;
  const readiness=await status();
  if(readiness?.ready!==true)throw error;
  onRecovery(error);
  await relaunch();
  const ready=await status();
  if(ready?.ready!==true)throw error;
  return start(); // exactly one recovery after proven initial startup failure
 }
}

// Only after the driver proved no successful session exists. Reuse the same
// disposable simulator/CA/runtime; never substitute another browser or device.
export async function recoverNativeSafariProcess({udid,run,delay,log}){
 if(!/^[0-9A-F-]{36}$/.test(udid))throw Error('Expected pinned disposable simulator UDID');
 const safari='com.apple.mobilesafari';
 const step=async(phase,args,limit)=>{
  try{await run(['simctl',...args],limit);log('Native Safari fixture: '+phase+' succeeded');}
  catch(error){const wrapped=Error(phase+'; '+String(error?.message??error),{cause:error});wrapped.code=error?.code;wrapped.stderr=error?.stderr;throw wrapped;}
 };
 try{
  try{await step('terminate prior Safari process',['terminate',udid,safari],20000);}
  catch(error){if(error.code==='ETIMEDOUT'||!/(application is not running|found nothing to terminate)/i.test(String(error.stderr??'')))throw error;log('Native Safari fixture: prior Safari already stopped');}
  await step('launch fresh Safari process',['launch',udid,safari],25000);
 }catch(error){
  if(error.code!=='ETIMEDOUT')throw error;
  log('Native Safari fixture: '+String(error.message)+'; switching once to warm reboot of the same simulator (no app session yet)');
  await step('warm reboot shutdown',['shutdown',udid],30000);
  await step('warm reboot readiness',['bootstatus',udid,'-b'],120000);
  await step('launch Safari after warm reboot',['launch',udid,safari],25000);
 }
 await delay(1500);
}
