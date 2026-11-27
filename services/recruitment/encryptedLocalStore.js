'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
// Local/synthetic composition only. A hosted adapter must enforce the same private,
// immutable contract and supply independent key custody before any real delivery.
module.exports=({root,key})=>{
 if(!Buffer.isBuffer(key)||key.length!==32||!path.isAbsolute(root))throw Error('Private root and32-byte storage key required');
 root=path.resolve(root);
 const file=objectKey=>{if(!/^recruitment\/(receipts|cv)\/[1-9]\d*\/[a-f0-9]{64}$/.test(objectKey))throw Error('Invalid private object key');return path.join(root,...objectKey.split('/'))+'.enc';};
 function decrypt(payload){if(payload.subarray(0,5).toString()!=='HRMR1')throw Error('Invalid encrypted object');const decipher=crypto.createDecipheriv('aes-256-gcm',key,payload.subarray(5,17));decipher.setAuthTag(payload.subarray(17,33));return Buffer.concat([decipher.update(payload.subarray(33)),decipher.final()]);}
 return {
  async putImmutable(objectKey,bytes){
   if(!Buffer.isBuffer(bytes))throw Error('Object bytes required');const destination=file(objectKey);
   const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv),encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
   const payload=Buffer.concat([Buffer.from('HRMR1'),iv,cipher.getAuthTag(),encrypted]);
   await fs.mkdir(path.dirname(destination),{recursive:true,mode:0o700});
   // Publish only a complete, synchronized ciphertext. The unique temp is on the
   // same filesystem so link() atomically creates the final name without replacing it.
   const temporary=destination+'.pending-'+crypto.randomUUID();let owned=false;
   try{
    const handle=await fs.open(temporary,'wx',0o600);owned=true;
    try{await handle.writeFile(payload);await handle.sync();}finally{await handle.close();}
    try{await fs.link(temporary,destination);}
    catch(error){if(error.code!=='EEXIST')throw Error('Private object publication failed');const prior=decrypt(await fs.readFile(destination));if(!prior.equals(bytes))throw Error('Immutable private object conflict');}
   }finally{
    // Only this invocation's unpublished temporary name is removed. A committed
    // final object, concurrent writer's temp, and historical orphans are never deleted.
    if(owned)await fs.unlink(temporary).catch(()=>{});
   }
   return objectKey;
  },
  async read(objectKey){try{return decrypt(await fs.readFile(file(objectKey)));}catch{throw Error('Private object unavailable or integrity check failed');}}
 };
};
