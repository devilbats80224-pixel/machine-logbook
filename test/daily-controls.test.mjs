import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8');
test('daily screen has one sticky entry point and no redundant promotional navigation or status toggle',()=>{
 assert.equal((html.match(/\bdata-start\b/g)||[]).length,1,'Only one entry point belongs to the sticky header');
 assert.doesNotMatch(html,/class="hero"/);
 assert.doesNotMatch(html,/id="pending"/,'All statuses use the existing status facet');
 assert.doesNotMatch(app,/get\('pending'\)/);
 assert.match(app,/status:\['狀態',statuses\]/);
});
