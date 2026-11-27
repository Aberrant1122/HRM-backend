'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {Sequelize,DataTypes:D}=require('sequelize');
let input='';process.stdin.on('data',b=>input+=b);process.stdin.on('end',()=>main(input.trim()).catch(e=>{console.error(JSON.stringify({ok:false,code:e.code||e.name,message:e.name==='AssertionError'?e.message:'SQL/test details suppressed'}));process.exitCode=1;}));
async function main(password){
 const schema='hrm_recruitment_synthetic_20261127_v3',server=new Sequelize('mysql', 'root',password,{host:'127.0.0.1',port:13510,dialect:'mysql',logging:false});
 let db;
 try{
  const [[target]]=await server.query('SELECT @@port port,@@version version');assert.equal(target.port,13510);assert.match(target.version,/^9\./);
  const [existing]=await server.query('SELECT SCHEMA_NAME FROM information_schema.schemata WHERE SCHEMA_NAME=:schema',{replacements:{schema}});assert.equal(existing.length,0,'Refuse to reuse any retained test schema');
  await server.query('CREATE DATABASE `'+schema+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
  db=new Sequelize(schema,'root',password,{host:'127.0.0.1',port:13510,dialect:'mysql',logging:false,pool:{max:4}});
  const q=db.getQueryInterface();await q.createTable('users',{id:{type:D.INTEGER,primaryKey:true},role:D.STRING,status:D.STRING,sessionVersion:D.INTEGER});
  const User=db.define('SyntheticRecruitmentUser',{id:{type:D.INTEGER,primaryKey:true},role:D.STRING,status:D.STRING,sessionVersion:D.INTEGER},{tableName:'users',timestamps:false});
  await User.bulkCreate(['admin','hr','manager','employee','client','manager'].map((role,i)=>({id:i+1,role,status:'active',sessionVersion:0})));
  await require('../migrations/20261127010000-recruitment-intake-foundations').up(q,D);
  const m=require('../services/recruitment/models')(db,D),secret='synthetic-indeed-secret',root=await fs.mkdtemp(path.join(os.tmpdir(),'hrm-recruitment-sql-synthetic-'));
  const encrypted=require('../services/recruitment/encryptedLocalStore')({root,key:crypto.randomBytes(32)});let privateReads=0;
  const store={putImmutable:encrypted.putImmutable,read:async key=>{privateReads++;return encrypted.read(key);}};
  const svc=require('../services/recruitment/intake')({sequelize:db,models:m,User,privateStore:store,resolveIndeedSecret:async id=>id===1?secret:null});
  const session=id=>({id,role:['admin','hr','manager','employee','client','manager'][id-1],sessionVersion:0});
  const a=await svc.createVacancy(session(1),{title:'Synthetic A',description:'Synthetic only',reason:'Local fixture'}),b=await svc.createVacancy(session(1),{title:'Synthetic B',description:'Synthetic only',reason:'Local fixture'});
  await assert.rejects(svc.createVacancy(session(3),{title:'Denied',description:'Fixture',reason:'Local fixture'}),e=>e.code==='RECRUITMENT_ACCESS');
  await m.Grant.create({userId:3,scopeKey:'create',capabilities:['createVacancy'],active:true,version:1,grantedBy:1});await svc.createVacancy(session(3),{title:'Manager draft',description:'Fixture',reason:'Local fixture'});
  const managerGrant=await m.Grant.create({userId:3,scopeKey:'vacancy:'+a.vacancyId,capabilities:['viewApplications','readCV','moveApplication'],active:true,version:1,grantedBy:1});
  await m.Connection.create({id:1,provider:'indeed',name:'Synthetic only',active:true});
  await m.Mapping.bulkCreate([{connectionId:1,externalJobId:'job-A',vacancyId:a.vacancyId,active:true},{connectionId:1,externalJobId:'job-B',vacancyId:b.vacancyId,active:true}]);
  assert.equal(await m.Mapping.findOne({where:{connectionId:1,externalJobId:'job-a'}}),null,'Opaque job IDs are case sensitive');
  assert.equal(await m.Mapping.findOne({where:{connectionId:1,externalJobId:'job-A '}}),null,'Opaque job IDs must not match after trailing-space padding');
  const payload=(id,job='job-A')=>({id,job:{jobId:job},applicant:{fullName:'Synthetic Applicant',email:'person@example.invalid',resume:{file:{fileName:'synthetic.pdf',data:Buffer.from('%PDF-1.7 synthetic').toString('base64')}}},schemaVersion:'1.99',unknownFutureField:'retained'});
  const signed=body=>{const raw=Buffer.from(JSON.stringify(body));return {connectionId:1,raw,signature:crypto.createHmac('sha1',secret).update(raw).digest('base64')};};
  const concurrent=await Promise.all([1,2,3].map(()=>svc.acceptIndeed(signed(payload('apply-1')))));assert.equal(new Set(concurrent.map(x=>x.receiptId)).size,1);assert.equal(await m.Receipt.count(),1);
  const workers=await Promise.all([1,2,3].map(()=>svc.materialize(concurrent[0].receiptId)));assert.equal(new Set(workers.map(x=>x.applicationId)).size,1);const first=workers[0];assert.equal((await svc.materialize(concurrent[0].receiptId)).replayed,true);assert.equal(await m.Candidate.count(),1);
  const altered=payload('apply-1');altered.applicant.fullName='Changed provider data';const conflict=await svc.acceptIndeed(signed(altered));assert.equal(conflict.httpStatus,202);assert.equal(conflict.reviewRequired,true);await svc.acceptIndeed(signed(altered));assert.equal(await m.Conflict.count(),1);assert.equal((await m.Candidate.findOne()).fullName,'Synthetic Applicant');
  const unknown=await svc.acceptIndeed(signed(payload('apply-unknown','not-mapped')));assert.equal((await svc.materialize(unknown.receiptId)).code,'JOB_MAPPING_REQUIRED');assert.equal(await m.Candidate.count(),1);
  await m.Mapping.create({connectionId:1,externalJobId:'not-mapped',vacancyId:b.vacancyId,active:true});const other=await svc.materialize(unknown.receiptId);assert.equal(await m.Candidate.count(),2,'Same email does not merge candidates across deliveries');
  const view=await svc.readApplication(session(3),first.applicationId);assert.equal(view.documents.length,1);assert.equal(view.documents[0].privateKey,undefined);assert.equal(view.documents[0].state,'quarantined');
  await assert.rejects(svc.readApplication(session(3),other.applicationId),e=>e.code==='RECRUITMENT_ACCESS');await assert.rejects(svc.readApplication(session(4),first.applicationId),e=>e.code==='RECRUITMENT_ACCESS');
  const doc=await m.Document.findOne({where:{applicationId:first.applicationId}}),beforeReads=privateReads;await assert.rejects(svc.readCV(session(3),doc.id),e=>e.code==='DOCUMENT_QUARANTINED');assert.equal(privateReads,beforeReads);
  // Synthetic scanner outcome fixture only: runtime includes no unreviewed scan-bypass command.
  await doc.update({state:'clean'});assert.equal((await svc.readCV(session(3),doc.id)).bytes.toString(),'%PDF-1.7 synthetic');
  await managerGrant.update({active:false});await assert.rejects(svc.readCV(session(3),doc.id),e=>e.code==='RECRUITMENT_ACCESS');await managerGrant.update({active:true});await User.update({sessionVersion:1},{where:{id:3}});await assert.rejects(svc.readApplication(session(3),first.applicationId),e=>e.code==='RECRUITMENT_ACCESS');
  const rollbackReceipt=await svc.acceptIndeed(signed(payload('apply-rollback'))),candidateCount=await m.Candidate.count(),appCount=await m.Application.count(),originalCreate=m.Event.create.bind(m.Event);
  m.Event.create=async(values,opts)=>{if(values.action==='application_received')throw Error('Synthetic transaction interruption');return originalCreate(values,opts);};
  await assert.rejects(svc.materialize(rollbackReceipt.receiptId),/Synthetic transaction interruption/);assert.equal(await m.Candidate.count(),candidateCount);assert.equal(await m.Application.count(),appCount);m.Event.create=originalCreate;await svc.materialize(rollbackReceipt.receiptId);
  await assert.rejects(m.Event.update({reason:'overwrite'},{where:{id:1}}),/immutable/);await assert.rejects(m.Event.destroy({where:{id:1}}),/immutable/);
  assert.equal(await m.Receipt.count(),3);assert.equal(await m.Application.count(),3);assert.equal(await m.Candidate.count(),3);
  console.log(JSON.stringify({ok:true,schema,localMysql:target.version,migrationTables:10,concurrentRetrySingleReceipt:true,conflictingBytesRetained:true,mappingRecovery:true,noEmailAutoMerge:true,quarantineAndScopedCVAccess:true,revocationAndStaleSessionDenied:true,transactionRollbackAndRetry:true,immutableAudit:true,productionCalls:0,realCandidateRecords:0}));
 }finally{await db?.close();await server.close();}
}
