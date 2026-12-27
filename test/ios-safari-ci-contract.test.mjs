import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

test('CI requires native Simulator Safari and does not substitute desktop mobile emulation',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8');
 assert.match(workflow,/^  ios-simulator-safari:\s*$/m,
  'Missing the native iOS Simulator Safari lifecycle job');
 const job=workflow.split(/^  ios-simulator-safari:\s*$/m)[1].split(/^  [\w-]+:\s*$/m)[0];
 assert.match(job,/runs-on: macos-26\b/);
 assert.match(job,/scripts\/ci-ios-safari.sh/);
 assert.doesNotMatch(job,/continue-on-error/);
 const driver=readFileSync(new URL('./ios-safari-lifecycle.integration.mjs',import.meta.url),'utf8');
 assert.match(driver,/'safari:useSimulator':true/);
 assert.match(driver,/platformName:'iOS'/);
 assert.match(driver,/iPhone.*useSimulator|safari:deviceUDID/s);
});

test('native Safari failure reporting identifies session creation, navigation, and iPhone identity independently',()=>{
 const driver=readFileSync(new URL('./ios-safari-lifecycle.integration.mjs',import.meta.url),'utf8');
 assert.match(driver,/phase='create real Safari WebDriver session on the pinned iPhone simulator';\s*const started=await startNativeSafariSession\(\{\s*start:\(\)=>webdriver\('POST','\/session'/);
 assert.match(driver,/execFileSync\('xcrun',\['simctl','launch','--terminate-running-process',udid,'com\.apple\.mobilesafari'\]/);
 assert.match(driver,/phase='navigate the real iPhone Safari session to the synthetic portal';\s*await go\(portal\)/);
 assert.match(driver,/phase='verify the real iPhone Safari user agent';\s*assert.match\(await page\('return navigator.userAgent;'\)/);
 assert.match(driver,/signal:AbortSignal.timeout\(45000\)/);
 assert.match(driver,/First failing phase: '\+phase\+'; '\+detail/);
});
