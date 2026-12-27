import test from 'node:test';import assert from 'node:assert/strict';
import {SOP_CSP,assertStaticSop} from '../scripts/static-sop-policy.mjs';
const site='https://machine-logbook-beta.vercel.app/',meta='<meta http-equiv="Content-Security-Policy" content="'+SOP_CSP+'">';
const html='<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">'+meta+'<meta name="viewport" content="width=device-width,initial-scale=1"><title>Guide</title><link rel="stylesheet" href="style.css"></head><body><main><a href="'+site+'">Tool</a><section id="step"><a href="#step">Step</a><figure><img src="images/01-mobile.png" alt="Step"></figure></section></main></body></html>';
test('inert policy is mandatory in actual served source, not an injected test header',()=>{
 assert.equal(assertStaticSop(html,'@media (max-width:400px){main{color:#222}}',site),true);
 for(const broken of [html.replace(meta,''),html.replace('<main>','<main><script src="app.mjs"></script>'),html.replace('<main>','<main onload="alert(1)">'),html.replace('images/01-mobile.png','https://foreign.invalid/image.png'),html.replace('href="#step"','href="javascript:alert(1)"'),html.replace('href="#step"','href="&#x2f;api/shared/state"'),html.replace('<main>','<main><meta http-equiv="refresh" content="0;url=https://foreign.invalid">'),html.replace('<main>','<main><form action="/api/shared/state"></form>')])assert.throws(()=>assertStaticSop(broken,'main{color:#222}',site),/SOP inert policy/);
 for(const css of ['@import "https://foreign.invalid/a.css";','main{background:url(/api/shared/state)}','main{background:u\\rl(/api/shared/state)}','main{background:image-set("https://foreign.invalid/x" 1x)}'])assert.throws(()=>assertStaticSop(html,css,site),/SOP inert policy/);
});
