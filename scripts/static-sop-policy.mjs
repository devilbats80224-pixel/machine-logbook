// Static same-origin SOP packages must themselves be inert; no test-only security overlay.
export const SOP_CSP="default-src 'none'; img-src 'self'; style-src 'self'; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const META='<meta http-equiv="Content-Security-Policy" content="'+SOP_CSP+'">';
const START='<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">'+META;
const VOID=new Set(['meta','link','br','img','input']);
const attrs=Object.freeze({html:['lang'],head:[],body:[],main:['class','data-guide-state'],header:['class'],section:['class','id','data-guide-section'],div:['class'],span:['class'],p:['class'],h1:[],h2:[],title:[],br:[],ol:[],ul:['class'],li:[],figure:['class'],figcaption:[],img:['alt','src'],input:['class','id','type'],label:['class','for'],a:['href','class'],link:['rel','href'],meta:['charset','http-equiv','content','name']});
const simple=/^[A-Za-z0-9_-]+(?: [A-Za-z0-9_-]+)*$/u;
const IMG=/^images\/[a-z0-9]+(?:-[a-z0-9]+)*\.png$/u;
export function assertStaticSop(html,css,official){
 if(typeof html!=='string'||typeof css!=='string'||!html.startsWith(START)||html.length>512*1024||css.length>128*1024)throw Error('SOP inert policy: exact early guide CSP required');
 if(!['https://machine-logbook-beta.vercel.app/','https://devilbats80224-pixel.github.io/offline-manual-translator/'].includes(official))throw Error('SOP inert policy: official destination');
 // CSS cannot load resources, use escaped identifiers, or add unknown directives.
 const checkedCss=css.replace(/\/\*[^]*?\*\//gu,'');
 if(/[\\]/u.test(checkedCss)||/\b(?:url|image-set|expression|paint|behavior|-moz-binding)\s*[:(]/iu.test(checkedCss)||/@(?!media\b|page\b)/iu.test(checkedCss)||/\/\*/u.test(checkedCss))throw Error('SOP inert policy: external or executable CSS');
 const safeFunctions=new Set(['media','linear-gradient','minmax','rgba','var','calc','min','max','clamp','rgb','hsl','hsla','repeat','radial-gradient','conic-gradient']);
 const safeSelectors=checkedCss.replace(/:has\(#guide-(desktop|mobile):target,#guide-\1 :target\)/gu,'');
 if([...safeSelectors.matchAll(/([a-z_-][a-z0-9_-]*)\s*\(/giu)].some(m=>!safeFunctions.has(m[1].toLowerCase())))throw Error('SOP inert policy: unsupported CSS function');
 const stack=[];let end='<!doctype html>'.length,metas=[],styles=0,main=0;const ids=new Set(),links=[],labels=[];
 for(const match of html.matchAll(/<\/?[a-z][a-z0-9]*(?: [a-z][a-z0-9-]*="[^"<>]*")*>/gu)){
  if(match.index<end)continue;if(html.slice(end,match.index).includes('<'))throw Error('SOP inert policy: malformed HTML');end=match.index+match[0].length;
  const [,name]=/^<\/?([a-z][a-z0-9]*)/u.exec(match[0]);if(!Object.hasOwn(attrs,name))throw Error('SOP inert policy: unexpected tag '+name);
  if(match[0].startsWith('</')){if(match[0]!=='</'+name+'>'||VOID.has(name)||stack.pop()!==name)throw Error('SOP inert policy: invalid nesting');continue;}
  const mapped=new Map();for(const a of match[0].matchAll(/ ([a-z][a-z0-9-]*)="([^"<>]*)"/gu)){if(!attrs[name].includes(a[1])||mapped.has(a[1]))throw Error('SOP inert policy: unexpected attribute');mapped.set(a[1],a[2]);}
  for(const [k,v] of mapped)if(['class','id','for','data-guide-state','data-guide-section'].includes(k)&&!simple.test(v))throw Error('SOP inert policy: invalid local attribute');
  if(mapped.has('id')){if(ids.has(mapped.get('id')))throw Error('SOP inert policy: duplicate id');ids.add(mapped.get('id'));}
  if(name==='html'&&(mapped.size!==1||mapped.get('lang')!=='zh-Hant'))throw Error('SOP inert policy: language');
  if(name==='main')main++;
  if(name==='meta'){metas.push(match[0]);}
  if(name==='link'){styles++;if(match[0]!=='<link rel="stylesheet" href="style.css">')throw Error('SOP inert policy: unapproved stylesheet');}
  if(name==='img'&&(mapped.size!==2||!mapped.has('alt')||!IMG.test(mapped.get('src')??'')))throw Error('SOP inert policy: image path');
  if(name==='input'&&(mapped.size!==3||mapped.get('type')!=='checkbox'||!mapped.has('id')))throw Error('SOP inert policy: non-inert input');
  if(name==='label'){if(!mapped.has('for'))throw Error('SOP inert policy: label');labels.push(mapped.get('for'));}
  if(name==='a'){const href=mapped.get('href');const mode=mapped.get('class'),modeLink=mapped.size===2&&((mode==='desktop-mode-link'&&href==='#guide-desktop')||(mode==='mobile-mode-link'&&href==='#guide-mobile'));if(!modeLink&&(mapped.size!==1||!(href===official||/^#[A-Za-z0-9_-]+$/u.test(href??''))))throw Error('SOP inert policy: unapproved link');links.push(href);}
  if(!VOID.has(name))stack.push(name);
 }
 if(stack.length||html.slice(end).trim()||styles!==1||main!==1||JSON.stringify(metas)!==JSON.stringify(['<meta charset="utf-8">',META,'<meta name="viewport" content="width=device-width,initial-scale=1">'])||
 !links.includes(official)||links.some(x=>x.startsWith('#')&&!ids.has(x.slice(1)))||labels.some(x=>!ids.has(x)))throw Error('SOP inert policy: incomplete static guide');
 return true;
}
