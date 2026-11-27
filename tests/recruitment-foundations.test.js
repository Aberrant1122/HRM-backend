'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const delivery=require('../services/recruitment/indeedDelivery'),{allowed}=require('../services/recruitment/access');
const body={id:'synthetic-apply',job:{jobId:'synthetic-job'},applicant:{fullName:'Synthetic Applicant',email:'person@example.invalid'},futureSchemaField:{retained:true}};
test('signature covers exact unmodified UTF8 body; invalid signatures do not parse',()=>{
 const raw=Buffer.from(JSON.stringify(body)),secret='synthetic-secret',signature=crypto.createHmac('sha1',secret).update(raw).digest('base64');
 delivery.verify(raw,signature,secret);assert.deepEqual(delivery.parse(raw),body);
 assert.throws(()=>delivery.verify(Buffer.concat([raw,Buffer.from(' ')]),signature,secret),e=>e.code==='DELIVERY_SIGNATURE');
 for(const malformed of ['',null,'a'.repeat(28),signature+'='])assert.throws(()=>delivery.verify(raw,malformed,secret),e=>e.code==='DELIVERY_SIGNATURE');
 assert.throws(()=>delivery.parse(Buffer.from('{bad')),e=>e.code==='DELIVERY_JSON');assert.throws(()=>delivery.parse(Buffer.from('{}')),e=>e.code==='DELIVERY_REQUIRED_FIELD');
});
test('all five required resume formats stay separate from malware approval',()=>{
 for(const [format,bytes]of [['pdf',Buffer.from('%PDF-1.7 synthetic')],['txt',Buffer.from('Synthetic résumé')],['doc',Buffer.from('d0cf11e0a1b11ae10000','hex')],['docx',Buffer.from('504b03040000','hex')],['rtf',Buffer.from('{\\rtf1 synthetic}')]]){
  const r=delivery.resume({applicant:{resume:{file:{fileName:'fixture.'+format,data:bytes.toString('base64'),contentType:'untrusted/type'}}}});assert.equal(r.format,format);assert.deepEqual(r.bytes,bytes);
 }
 for(const file of [{fileName:'x.pdf',data:Buffer.from('<script>bad</script>').toString('base64')},{fileName:'x.exe',data:'AAAA'},{fileName:'x.pdf',data:'!!!!'}])assert.equal(delivery.resume({applicant:{resume:{file}}}).reviewCode,'RESUME_REQUIRES_REVIEW');
 assert.equal(delivery.resume(body),null);
});
test('scoped manager grants do not become organization or offer approval authority',()=>{
 const manager={id:7,role:'manager',status:'active'},grant={userId:7,scopeKey:'vacancy:4',active:true,capabilities:['readCV','viewApplications','approveOffer']};
 assert.equal(allowed(manager,[grant],'readCV',4),true);assert.equal(allowed(manager,[grant],'readCV',5),false);assert.equal(allowed(manager,[grant],'approveOffer',4),false);
 assert.equal(allowed(manager,[{...grant,scopeKey:'organization'}],'readCV',4),false);
 assert.equal(allowed({...manager,status:'inactive'},[grant],'readCV',4),false);assert.equal(allowed({...manager,role:'employee'},[grant],'readCV',4),false);
 assert.equal(allowed(manager,[{...grant,active:false}],'readCV',4),false);
 assert.equal(allowed({id:7,role:'hr',status:'active'},[{...grant,scopeKey:'organization'}],'approveOffer',5),true);
});
test('recruitment composition cannot be enabled in production, staging or Railway',()=>{
 const {enabled}=require('../services/recruitment/localComposition');assert.equal(enabled({NODE_ENV:'production'}),false);assert.equal(enabled({RECRUITMENT_LOCAL_ENABLED:'false'}),false);
 assert.equal(enabled({RECRUITMENT_LOCAL_ENABLED:'true',NODE_ENV:'development',APP_ENV:'local'}),true);
 for(const env of [{RECRUITMENT_LOCAL_ENABLED:'true',NODE_ENV:'production',APP_ENV:'local'},{RECRUITMENT_LOCAL_ENABLED:'true',NODE_ENV:'development',APP_ENV:'staging'},{RECRUITMENT_LOCAL_ENABLED:'true',NODE_ENV:'development',APP_ENV:'local',RAILWAY_ENVIRONMENT_ID:'fixture'}])assert.throws(()=>enabled(env),/restricted/);
});
test('local private storage encrypts bytes, verifies GCM, refuses mutation and traversal',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hrm-recruitment-synthetic-')),key=crypto.randomBytes(32),store=require('../services/recruitment/encryptedLocalStore')({root,key});
 const bytes=Buffer.from('synthetic private CV bytes'),objectKey='recruitment/cv/1/'+crypto.createHash('sha256').update(bytes).digest('hex');
 await store.putImmutable(objectKey,bytes);await store.putImmutable(objectKey,bytes);assert.deepEqual(await store.read(objectKey),bytes);
 const file=path.join(root,...objectKey.split('/'))+'.enc',encrypted=await fs.readFile(file);assert.equal(encrypted.includes(bytes),false);
 await assert.rejects(store.putImmutable(objectKey,Buffer.from('changed')),/conflict/);await assert.rejects(store.putImmutable('../outside',bytes),/Invalid private object key/);
 encrypted[encrypted.length-1]^=1;await fs.writeFile(file,encrypted);await assert.rejects(store.read(objectKey),/integrity/);
});
test('interrupted private write leaves no committed partial object and identical retry succeeds',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hrm-recruitment-interrupted-synthetic-')),store=require('../services/recruitment/encryptedLocalStore')({root,key:crypto.randomBytes(32)}),bytes=Buffer.from('Synthetic interrupted CV'),objectKey='recruitment/cv/1/'+crypto.createHash('sha256').update(bytes).digest('hex');
 const originalOpen=fs.open;let injected=false;
 fs.open=async(...args)=>{const handle=await originalOpen(...args);if(String(args[0]).includes('.pending-')&&!injected){injected=true;const originalWrite=handle.writeFile.bind(handle);handle.writeFile=async payload=>{await originalWrite(payload.subarray(0,10));throw Object.assign(Error('Synthetic EIO'),{code:'EIO'});};}return handle;};
 try{await assert.rejects(store.putImmutable(objectKey,bytes),/Synthetic EIO/);}finally{fs.open=originalOpen;}
 const final=path.join(root,...objectKey.split('/'))+'.enc';await assert.rejects(fs.stat(final),e=>e.code==='ENOENT');
 await store.putImmutable(objectKey,bytes);assert.deepEqual(await store.read(objectKey),bytes);
 assert.equal((await fs.readdir(path.dirname(final))).filter(n=>n.includes('.pending-')).length,0);
});
test('concurrent private writers publish one valid immutable object without replacing it',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hrm-recruitment-concurrent-synthetic-')),store=require('../services/recruitment/encryptedLocalStore')({root,key:crypto.randomBytes(32)}),bytes=Buffer.from('Synthetic concurrent CV'),objectKey='recruitment/cv/1/'+crypto.createHash('sha256').update(bytes).digest('hex');
 const result=await Promise.all(Array.from({length:8},()=>store.putImmutable(objectKey,bytes)));assert.equal(new Set(result).size,1);assert.deepEqual(await store.read(objectKey),bytes);
 const final=path.join(root,...objectKey.split('/'))+'.enc',before=await fs.readFile(final);await assert.rejects(store.putImmutable(objectKey,Buffer.from('Other content')),/conflict/);assert.deepEqual(await fs.readFile(final),before);
 assert.equal((await fs.readdir(path.dirname(final))).filter(n=>n.includes('.pending-')).length,0);
});
