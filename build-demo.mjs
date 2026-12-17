import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
const read=name=>readFileSync('web/'+name,'utf8');
const core=read('core.mjs').replace(/^export /gm,'');
const app=read('app.mjs').replace(/^import .*\n/,'');
mkdirSync('dist',{recursive:true});
writeFileSync('dist/index.html',read('index.html').replace('<link rel="stylesheet" href="./style.css">','<style>'+read('style.css')+'</style>').replace('<script type="module" src="./app.mjs"></script>','<script>globalThis.STANDALONE_LOGBOOK=true;\n'+core+'\n'+app+'</script>'));
