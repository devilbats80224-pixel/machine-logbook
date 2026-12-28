import {createHash} from 'node:crypto';
export const sharedLaunchHashes=Object.freeze({"icon-180.png": "e82c9643e4bccc05b3333004433dd0364126844c74de429a5b5ba2fe51955abd", "icon-192.png": "38b6f499999edd16a42153fe89c000423b88da9cfca95218438daed64061def0", "icon-512.png": "8e00a269f779dc9432860f513a4aa0544f5d654e3ecb0cacd9d9f181a6febe37", "manifest.webmanifest": "97be0383aba4be24b26e1b99282000b96223ad0c511cd47d5c3a99394b7a4087"});
export const sharedLaunchNames=Object.freeze(Object.keys(sharedLaunchHashes));
export const sharedLaunchHead='<meta name="apple-mobile-web-app-title" content="機台日誌"><link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png"><link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png"><link rel="manifest" href="./manifest.webmanifest">';
export function sharedLaunchHtml(html){
 if(typeof html!=='string'||html.split('</head>').length!==2||html.includes('rel="manifest"')||!html.includes('content="shared"'))throw Error('Exact shared app head required');
 return html.replace('</head>',sharedLaunchHead+'</head>');
}
export function sharedLaunchBytes(read){
 return new Map(sharedLaunchNames.map(name=>{const raw=read(name);if(!Buffer.isBuffer(raw)||createHash('sha256').update(raw).digest('hex')!==sharedLaunchHashes[name])throw Error('Launch asset hash mismatch: '+name);return [name,raw];}));
}
