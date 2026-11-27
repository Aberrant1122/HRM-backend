'use strict';
const crypto=require('node:crypto'),delivery=require('./indeedDelivery'),access=require('./access');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const fail=(code,status=409)=>{throw Object.assign(Error(code),{code,status});};
const positive=v=>Number.isSafeInteger(v)&&v>0;
module.exports=({sequelize,models:m,User,privateStore,resolveIndeedSecret})=>{
 if(!privateStore?.putImmutable||!privateStore?.read)throw Error('Private recruitment store required');
 if(typeof resolveIndeedSecret!=='function')throw Error('Server-owned Indeed secret resolver required');
 const options=t=>({transaction:t,lock:t.LOCK.UPDATE});
 const event=(t,subjectKind,subjectId,action,actorId,reason,details={})=>m.Event.create({subjectKind,subjectId,action,actorId,reason,details},{transaction:t});
 async function authorize(session,capability,vacancyId,t){
  const actor=await User.findByPk(session?.id,options(t));
  if(!actor||actor.role!==session.role||actor.status!=='active'||Number(actor.sessionVersion)!==Number(session.sessionVersion??0))fail('RECRUITMENT_ACCESS',403);
  const grants=await m.Grant.findAll({where:{userId:actor.id},...options(t)});
  if(!access.allowed(actor,grants,capability,vacancyId))fail('RECRUITMENT_ACCESS',403);
  return actor;
 }
 async function put(key,bytes){
  const result=await privateStore.putImmutable(key,bytes);
  if(result!==key)fail('PRIVATE_STORE_CONTRACT',503);
  return key;
 }
 async function acceptIndeed({connectionId,raw,signature}){
  if(!positive(connectionId))fail('DELIVERY_CONNECTION',400);
  delivery.verify(raw,signature,await resolveIndeedSecret(connectionId));const body=delivery.parse(raw),hash=digest(raw);
  return sequelize.transaction(async t=>{
   // Serialize deliveries per connection, including concurrent retries and conflicting bodies.
   const connection=await m.Connection.findByPk(connectionId,options(t));
   if(!connection?.active||connection.provider!=='indeed')fail('DELIVERY_CONNECTION',503);
   let receipt=await m.Receipt.findOne({where:{connectionId,externalApplicationId:body.id},...options(t)});
   if(receipt?.payloadHash===hash)return {httpStatus:200,receiptId:receipt.id,replayed:true};
   const key=await put(`recruitment/receipts/${connectionId}/${hash}`,raw);
   if(receipt){
    const existing=await m.Conflict.findOne({where:{receiptId:receipt.id,payloadHash:hash},transaction:t});
    if(!existing){await m.Conflict.create({receiptId:receipt.id,payloadHash:hash,privatePayloadKey:key},{transaction:t});await event(t,'receipt',receipt.id,'conflicting_delivery',null,'Provider reused application ID with different bytes',{payloadHash:hash});}
    // Durable acknowledgement prevents endless provider retries; never overwrite first delivery.
    return {httpStatus:202,receiptId:receipt.id,replayed:!!existing,reviewRequired:true};
   }
   receipt=await m.Receipt.create({connectionId,externalApplicationId:body.id,externalJobId:body.job.jobId,payloadHash:hash,privatePayloadKey:key,state:'pending',reviewCode:null},{transaction:t});
   await event(t,'receipt',receipt.id,'delivery_received',null,'Authenticated provider delivery retained',{payloadHash:hash});
   return {httpStatus:202,receiptId:receipt.id,replayed:false};
  });
 }
 async function materialize(receiptId){
  if(!positive(receiptId))fail('RECEIPT_ID',400);
  return sequelize.transaction(async t=>{
   const receipt=await m.Receipt.findByPk(receiptId,options(t));if(!receipt)fail('RECEIPT_MISSING',404);
   const existing=await m.Application.findOne({where:{receiptId},transaction:t});if(existing)return {applicationId:existing.id,replayed:true};
   const mapping=await m.Mapping.findOne({where:{connectionId:receipt.connectionId,externalJobId:receipt.externalJobId,active:true},...options(t)});
   if(!mapping){await receipt.update({state:'needs_mapping',reviewCode:'JOB_MAPPING_REQUIRED'},{transaction:t});return {receiptId,reviewRequired:true,code:'JOB_MAPPING_REQUIRED'};}
   const vacancy=await m.Vacancy.findByPk(mapping.vacancyId,options(t));if(!vacancy)fail('MAPPED_VACANCY_MISSING');
   const raw=await privateStore.read(receipt.privatePayloadKey);if(!Buffer.isBuffer(raw)||digest(raw)!==receipt.payloadHash)fail('PRIVATE_PAYLOAD_INTEGRITY',503);
   const body=delivery.parse(raw),file=delivery.resume(body);
   let reviewCode=vacancy.state==='closed'?'VACANCY_CLOSED_ON_DELIVERY':file?.reviewCode||null;
   // No email-based identity merge: a matching email never silently combines two people.
   const candidate=await m.Candidate.create({fullName:body.applicant.fullName,email:body.applicant.email,phone:typeof body.applicant.phoneNumber==='string'?body.applicant.phoneNumber.slice(0,100):null},{transaction:t});
   const application=await m.Application.create({candidateId:candidate.id,vacancyId:vacancy.id,receiptId,stage:'received',version:1,reviewCode},{transaction:t});
   if(file?.bytes){const key=await put(`recruitment/cv/${receiptId}/${file.sha256}`,file.bytes);await m.Document.create({applicationId:application.id,privateKey:key,originalName:file.originalName,sha256:file.sha256,byteLength:file.bytes.length,format:file.format,state:'quarantined'},{transaction:t});}
   await receipt.update({state:'processed',reviewCode},{transaction:t});
   await event(t,'application',application.id,'application_received',null,'Retained provider application linked through explicit job mapping',{receiptId,vacancyId:vacancy.id,reviewCode});
   return {applicationId:application.id,replayed:false,reviewRequired:!!reviewCode};
  });
 }
 async function createVacancy(session,{title,description,reason}){
  if(typeof title!=='string'||!title.trim()||title.length>255||typeof description!=='string'||!description.trim()||description.length>50000||typeof reason!=='string'||!reason.trim()||reason.length>2000)fail('VACANCY_FIELDS',400);
  return sequelize.transaction(async t=>{const actor=await authorize(session,'createVacancy',null,t);const row=await m.Vacancy.create({title:title.trim(),description,state:'draft',version:1,createdBy:actor.id},{transaction:t});await event(t,'vacancy',row.id,'vacancy_draft_created',actor.id,reason);return {vacancyId:row.id,version:1};});
 }
 async function readApplication(session,applicationId){
  if(!positive(applicationId))fail('APPLICATION_ID',400);
  return sequelize.transaction(async t=>{const row=await m.Application.findByPk(applicationId,options(t));if(!row)fail('APPLICATION_MISSING',404);await authorize(session,'viewApplications',row.vacancyId,t);const candidate=await m.Candidate.findByPk(row.candidateId,{transaction:t});const documents=await m.Document.findAll({where:{applicationId:row.id},transaction:t});await event(t,'application',row.id,'application_read',session.id,'Authorized recruitment review');return {id:row.id,vacancyId:row.vacancyId,stage:row.stage,version:row.version,reviewCode:row.reviewCode,candidate:{id:candidate.id,fullName:candidate.fullName,email:candidate.email,phone:candidate.phone},documents:documents.map(d=>({id:d.id,originalName:d.originalName,format:d.format,byteLength:d.byteLength,state:d.state}))};});
 }
 async function readCV(session,documentId){
  if(!positive(documentId))fail('DOCUMENT_ID',400);
  return sequelize.transaction(async t=>{const doc=await m.Document.findByPk(documentId,options(t));if(!doc)fail('DOCUMENT_MISSING',404);const app=await m.Application.findByPk(doc.applicationId,{transaction:t});await authorize(session,'readCV',app.vacancyId,t);if(doc.state!=='clean')fail('DOCUMENT_QUARANTINED',423);const bytes=await privateStore.read(doc.privateKey);if(!Buffer.isBuffer(bytes)||digest(bytes)!==doc.sha256||bytes.length!==doc.byteLength)fail('DOCUMENT_INTEGRITY',503);await event(t,'document',doc.id,'document_read',session.id,'Authorized private CV review');return {bytes,format:doc.format,originalName:doc.originalName};});
 }
 return {acceptIndeed,materialize,createVacancy,readApplication,readCV,authorize};
};
