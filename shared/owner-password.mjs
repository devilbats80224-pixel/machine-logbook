import {createHash,timingSafeEqual} from 'node:crypto';
// Same entropy as the existing invite token. Only a SHA-256 digest is configured
// in the server environment; never use a human-chosen short password here.
const codeRx=/^[A-Za-z0-9_-]{43}$/;
export function ownerPasswordVerifier(configuredHash){
 if(typeof configuredHash!=='string'||! /^[0-9a-f]{64}$/.test(configuredHash))return null;
 const expected=Buffer.from(configuredHash,'hex');
 return value=>{
  if(typeof value!=='string'||!codeRx.test(value))return false;
  return timingSafeEqual(createHash('sha256').update(value,'utf8').digest(),expected);
 };
}
