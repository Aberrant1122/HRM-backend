'use strict';
const crypto=require('node:crypto');
const fail=(code,status)=>{throw Object.assign(Error(code),{code,status});};
function verify(raw,signature,secret){
 if(!Buffer.isBuffer(raw)||typeof secret!=='string'||!secret)fail('DELIVERY_CONFIGURATION',503);
 if(typeof signature!=='string'||!/^[A-Za-z0-9+/]{27}=$/.test(signature))fail('DELIVERY_SIGNATURE',401);
 const expected=crypto.createHmac('sha1',secret).update(raw).digest(),given=Buffer.from(signature,'base64');
 if(given.length!==expected.length||!crypto.timingSafeEqual(expected,given))fail('DELIVERY_SIGNATURE',401);
}
function parse(raw){
 let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{fail('DELIVERY_JSON',400);}
 const text=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max;
 if(!body||typeof body!=='object'||Array.isArray(body)||!text(body.id,255)||!text(body.job?.jobId,255)||!text(body.applicant?.fullName,255)||!text(body.applicant?.email,255))fail('DELIVERY_REQUIRED_FIELD',400);
 return body;
}
function resume(body){
 const f=body.applicant?.resume?.file;if(!f)return null;
 const format=typeof f.fileName==='string'?f.fileName.toLowerCase().split('.').pop():'';
 if(!['txt','pdf','doc','docx','rtf'].includes(format)||typeof f.data!=='string'||!f.data||f.data.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.data))return {reviewCode:'RESUME_REQUIRES_REVIEW'};
 const bytes=Buffer.from(f.data,'base64');
 if(bytes.toString('base64')!==f.data||!bytes.length)return {reviewCode:'RESUME_REQUIRES_REVIEW'};
 // MIME labels from the provider are not trusted as file validation or malware clearance.
 let valid=false;
 if(format==='pdf')valid=bytes.subarray(0,5).toString()==='%PDF-';
 if(format==='doc')valid=bytes.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex'));
 if(format==='docx')valid=bytes.subarray(0,4).equals(Buffer.from('504b0304','hex'));
 if(format==='rtf')valid=bytes.subarray(0,5).toString()==='{\\rtf';
 if(format==='txt')try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);valid=!bytes.includes(0);}catch{}
 if(!valid)return {reviewCode:'RESUME_REQUIRES_REVIEW'};
 const originalName=f.fileName.replace(/[\\/\x00-\x1f]/g,'_').slice(0,255);
 return {format,bytes,originalName,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
}
module.exports={verify,parse,resume};
