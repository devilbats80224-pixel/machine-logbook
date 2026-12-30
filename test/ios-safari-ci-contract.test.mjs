import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

test('CI requires native Simulator Safari and does not substitute desktop mobile emulation',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8');
 assert.match(workflow,/^  ios-simulator-safari:\s*$/m,
  'Missing the native iOS Simulator Safari lifecycle job');
 const job=workflow.split(/^  ios-simulator-safari:\s*$/m)[1].split(/^  [\w-]+:\s*$/m)[0];
 assert.match(job,/^\s*runs-on: macos-26-intel\s*$/m);
 assert.match(job,/scripts\/ci-ios-safari.sh/);
 assert.doesNotMatch(job,/continue-on-error/);
 const native=readFileSync(new URL('../scripts/ci-ios-safari.sh',import.meta.url),'utf8');
 assert.match(native,/uname -m.*x86_64/);
 assert.doesNotMatch(native,/brew install postgresql/);assert.ok(native.includes('pg17_prepare "$tmp"'));assert.match(native,/pg17_unmount/);assert.ok(native.indexOf('Xcode 26.6')<native.indexOf('pg17_prepare'));const pg17=readFileSync(new URL('../scripts/ci-ios-pg17.sh',import.meta.url),'utf8');assert.match(pg17,/e1f45cf63f2dfc4120e9ef3caae7ffe70dade56d54b9f0e00235dce347f847c9/);assert.match(pg17,/119766608/);assert.match(pg17,/hdiutil attach -readonly -nobrowse/);assert.match(pg17,/codesign --verify --deep --strict/);assert.match(pg17,/lipo .* -verify_arch x86_64/);assert.match(pg17,/hdiutil detach/);
 assert.match(native,/grep -qx 'Xcode 26\.6'/);
 assert.match(native,/grep -qx 'Build version 17F113'/);
 assert.match(native,/x\.isAvailable===true&&x\.identifier==="com\.apple\.CoreSimulator\.SimRuntime\.iOS-26-5"&&x\.version==="26\.5"/);
 assert.match(native,/devices\.length!==1/);
 assert.match(native,/ios\.length!==1/);
 assert.doesNotMatch(native,/ios\.sort/);
 assert.match(native,/simctl create 'Logbook CI iPhone' com\.apple\.CoreSimulator\.SimDeviceType\.iPhone-17 "\$runtime"/);

 const driver=readFileSync(new URL('./ios-safari-lifecycle.integration.mjs',import.meta.url),'utf8');
 assert.match(driver,/'safari:useSimulator':true/);
 assert.match(driver,/platformName:'iOS'/);
 assert.match(driver,/iPhone.*useSimulator|safari:deviceUDID/s);
});

test('native Safari failure reporting identifies session creation, navigation, and iPhone identity independently',()=>{
 const driver=readFileSync(new URL('./ios-safari-lifecycle.integration.mjs',import.meta.url),'utf8');
 assert.match(driver,/phase='create real Safari WebDriver session on the pinned iPhone simulator';\s*const started=await startNativeSafariSession\(\{\s*start:\(\)=>webdriver\('POST','\/session'/);
 assert.match(driver,/execFile\('xcrun',args,\{timeout,maxBuffer:16384\}/);
 assert.match(driver,/await recoverNativeSafariProcess\(\{udid,run,delay,log:/);
 const recovery=readFileSync(new URL('./native-safari-session-recovery.mjs',import.meta.url),'utf8');
 assert.match(recovery,/\['terminate',udid,safari\],20000/);assert.match(recovery,/\['launch',udid,safari\],25000/);
 assert.match(recovery,/\['shutdown',udid\],30000/);assert.match(recovery,/\['bootstatus',udid,'-b'\],120000/);
 assert.doesNotMatch(recovery,/--terminate-running-process/);
 assert.match(driver,/phase='verify the same native initial Safari document is responsive';\s*await verifyNativeInitialPageReady/);
 assert.match(driver,/phase='navigate the real iPhone Safari session to the synthetic portal';\s*await go\(portal\)/);
 assert.match(driver,/initialPortal\.requests\.some\(q=>q\.nativeIphone&&q\.finished!==undefined&&q\.status===200\)/);
 assert.match(driver,/phase='verify the real iPhone Safari user agent';\s*assert.match\(await page\('return navigator.userAgent;'\)/);
 assert.match(driver,/signal:AbortSignal.timeout\(45000\)/);
 assert.match(driver,/First failing phase: '\+phase\+'; '\+detail/);
});
