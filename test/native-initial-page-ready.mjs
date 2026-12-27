// The initial native session already exists. Probe exactly once through its
// actual WebDriver execute command; no new browser, session or navigation.
export async function verifyNativeInitialPageReady(inspect){
 const q=await inspect();
 if(q?.nativeIphone!==true||!['interactive','complete'].includes(q.readyState))throw Error('Expected actual responsive native iPhone Safari initial document');
 return true;
}
