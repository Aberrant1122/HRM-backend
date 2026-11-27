'use strict';
const crypto=require('node:crypto'),access=require('./access');
const fail=(code,status=409)=>{throw Object.assign(Error(code),{code,status});};
const positive=n=>Number.isSafeInteger(n)&&n>0;
const canonical=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
function fields(body,names){if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['commandKey','reason',...names].includes(k)))fail('COMMAND_FIELDS',400);if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>2000||typeof body.commandKey!=='string'||body.commandKey.length!==36||!/^\b[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b$/.test(body.commandKey))fail('COMMAND_ENVELOPE',400);}
const text=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max;
module.exports=({sequelize,models:m,User,authorize})=>{
 const opt=t=>({transaction:t,lock:t.LOCK.UPDATE});
 const version=(row,expected)=>{if(!positive(expected)||row.version!==expected)fail('STALE_RECRUITMENT_VERSION');};
 const audit=(t,kind,id,action,actor,reason,details)=>m.Event.create({subjectKind:kind,subjectId:id,action,actorId:actor.id,reason,details},{transaction:t});
 async function run(session,capability,vacancyId,body,action,apply){
  return sequelize.transaction(async t=>{
   const actor=await authorize(session,capability,vacancyId,t);
   const vacancy=vacancyId?await m.Vacancy.findByPk(vacancyId,opt(t)):null;if(vacancyId&&!vacancy)fail('VACANCY_MISSING',404);
   const hash=crypto.createHash('sha256').update(canonical({action,vacancyId,body})).digest('hex');
   const prior=await m.Command.findOne({where:{commandKey:body.commandKey},...opt(t)});
   if(prior){if(prior.actorId!==actor.id||prior.payloadHash!==hash)fail('COMMAND_KEY_CONFLICT');return {...prior.result,replayed:true};}
   const result=await apply(t,actor,vacancy);await m.Command.create({commandKey:body.commandKey,actorId:actor.id,payloadHash:hash,result},{transaction:t});return {...result,replayed:false};
  });
 }
 async function createVacancy(session,body){
  fields(body,['title','description']);if(!text(body.title,255)||!text(body.description,50000))fail('VACANCY_FIELDS',400);
  return run(session,'createVacancy',null,body,'create_vacancy',async(t,actor)=>{const row=await m.Vacancy.create({title:body.title.trim(),description:body.description,state:'draft',version:1,createdBy:actor.id,pipeline:null},{transaction:t});await audit(t,'vacancy',row.id,'vacancy_draft_created',actor,body.reason,{});return {vacancyId:row.id,version:1};});
 }
 async function configurePipeline(session,vacancyId,body){
  fields(body,['expectedVersion','stages']);if(!positive(vacancyId)||!Array.isArray(body.stages)||body.stages.length<1||body.stages.length>30||body.stages[0]?.key!=='received'||body.stages.some(s=>!s||typeof s!=='object'||Object.keys(s).some(k=>!['key','label'].includes(k))||typeof s.key!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(s.key)||!text(s.label,100))||new Set(body.stages.map(s=>s.key)).size!==body.stages.length)fail('PIPELINE_FIELDS',400);
  return run(session,'configurePipeline',vacancyId,body,'configure_pipeline',async(t,actor,row)=>{version(row,body.expectedVersion);const apps=await m.Application.findAll({where:{vacancyId},...opt(t)});if(apps.some(a=>!body.stages.some(s=>s.key===a.stage)))fail('PIPELINE_STAGE_IN_USE');const before=row.pipeline;await row.update({pipeline:body.stages,version:row.version+1},{transaction:t});await audit(t,'vacancy',row.id,'pipeline_configured',actor,body.reason,{before,after:body.stages,version:row.version});return {vacancyId,version:row.version};});
 }
 async function changeVacancyState(session,vacancyId,body){
  fields(body,['expectedVersion','state']);if(!positive(vacancyId)||!['draft','open','closed'].includes(body.state))fail('VACANCY_STATE',400);
  return run(session,'manageVacancy',vacancyId,body,'vacancy_state',async(t,actor,row)=>{version(row,body.expectedVersion);if(row.state===body.state)fail('VACANCY_STATE_UNCHANGED');const before=row.state;await row.update({state:body.state,version:row.version+1},{transaction:t});await audit(t,'vacancy',row.id,'vacancy_state_recorded',actor,body.reason,{before,after:row.state,version:row.version});return {vacancyId,version:row.version,state:row.state};});
 }
 async function moveApplication(session,applicationId,body){
  fields(body,['expectedVersion','stage']);if(!positive(applicationId)||!text(body.stage,40))fail('APPLICATION_STAGE',400);
  const peek=await m.Application.findByPk(applicationId);if(!peek)fail('APPLICATION_MISSING',404);
  return run(session,'moveApplication',peek.vacancyId,body,'move_application:'+applicationId,async(t,actor,vacancy)=>{const app=await m.Application.findByPk(applicationId,opt(t));version(app,body.expectedVersion);if(!Array.isArray(vacancy.pipeline)||!vacancy.pipeline.some(s=>s.key===body.stage))fail('CONFIGURED_PIPELINE_REQUIRED');if(app.stage===body.stage)fail('STAGE_UNCHANGED');const before=app.stage;await app.update({stage:body.stage,version:app.version+1},{transaction:t});await audit(t,'application',app.id,'stage_recorded',actor,body.reason,{before,after:app.stage,version:app.version});return {applicationId,version:app.version,stage:app.stage};});
 }
 function terms(body){if(typeof body.amount!=='string'||!/^(0|[1-9]\d{0,15})\.\d{2}$/.test(body.amount)||typeof body.currency!=='string'||!(/^[A-Z]{3}$/).test(body.currency)||!['hour','day','week','month','year','one_time'].includes(body.payPeriod)||!text(body.terms,20000))fail('OFFER_TERMS',400);return {amount:body.amount,currency:body.currency,payPeriod:body.payPeriod,terms:body.terms};}
 async function draftOffer(session,applicationId,body){
  fields(body,['expectedApplicationVersion','amount','currency','payPeriod','terms']);if(!positive(applicationId))fail('APPLICATION_ID',400);const proposed=terms(body),peek=await m.Application.findByPk(applicationId);if(!peek)fail('APPLICATION_MISSING',404);
  return run(session,'draftOffer',peek.vacancyId,body,'draft_offer:'+applicationId,async(t,actor)=>{const app=await m.Application.findByPk(applicationId,opt(t));version(app,body.expectedApplicationVersion);const offer=await m.Offer.create({applicationId,state:'draft',version:1,currentRevision:1,createdBy:actor.id},{transaction:t});await m.OfferRevision.create({offerId:offer.id,revision:1,...proposed,authorId:actor.id},{transaction:t});await audit(t,'offer',offer.id,'offer_drafted',actor,body.reason,{applicationId,revision:1});return {offerId:offer.id,version:1,revision:1,state:'draft'};});
 }
 async function offerContext(offerId){if(!positive(offerId))fail('OFFER_ID',400);const offer=await m.Offer.findByPk(offerId);if(!offer)fail('OFFER_MISSING',404);const app=await m.Application.findByPk(offer.applicationId);if(!app)fail('APPLICATION_MISSING',404);return {offer,app};}
 async function reviseOffer(session,offerId,body){
  fields(body,['expectedVersion','amount','currency','payPeriod','terms']);const proposed=terms(body),{app}=await offerContext(offerId);
  return run(session,'draftOffer',app.vacancyId,body,'revise_offer:'+offerId,async(t,actor)=>{const row=await m.Offer.findByPk(offerId,opt(t));version(row,body.expectedVersion);const revision=row.currentRevision+1;await m.OfferRevision.create({offerId,revision,...proposed,authorId:actor.id},{transaction:t});await row.update({state:'draft',version:row.version+1,currentRevision:revision},{transaction:t});await audit(t,'offer',offerId,'offer_revision_drafted',actor,body.reason,{revision,version:row.version});return {offerId,revision,version:row.version,state:'draft'};});
 }
 async function approveOffer(session,offerId,body){
  fields(body,['expectedVersion','expectedRevision']);const {app}=await offerContext(offerId);
  return run(session,'approveOffer',app.vacancyId,body,'approve_offer:'+offerId,async(t,actor)=>{const row=await m.Offer.findByPk(offerId,opt(t));version(row,body.expectedVersion);if(row.currentRevision!==body.expectedRevision||row.state!=='draft')fail('OFFER_REVISION_CONFLICT');const revision=await m.OfferRevision.findOne({where:{offerId,revision:row.currentRevision},transaction:t});if(!revision)fail('OFFER_REVISION_MISSING');await row.update({state:'approved',version:row.version+1},{transaction:t});await audit(t,'offer',offerId,'offer_approved',actor,body.reason,{revision:revision.revision,authorId:revision.authorId,version:row.version,authorApprovalAllowed:true});return {offerId,revision:revision.revision,version:row.version,state:'approved'};});
 }
 async function readOffer(session,offerId){const {app}=await offerContext(offerId);return sequelize.transaction(async t=>{await authorize(session,'viewOffers',app.vacancyId,t);await m.Vacancy.findByPk(app.vacancyId,opt(t));const offer=await m.Offer.findByPk(offerId,opt(t)),revisions=await m.OfferRevision.findAll({where:{offerId},order:[['revision','ASC']],transaction:t});await audit(t,'offer',offerId,'offer_read',session,'Authorized offer terms review',{});return {offerId,state:offer.state,version:offer.version,currentRevision:offer.currentRevision,revisions:revisions.map(r=>({revision:r.revision,amount:r.amount,currency:r.currency,payPeriod:r.payPeriod,terms:r.terms,authorId:r.authorId}))};});}
 async function configureGrant(session,body){
  fields(body,['userId','scopeKey','capabilities','active','expectedVersion']);
  if(!positive(body.userId)||typeof body.active!=='boolean'||!Array.isArray(body.capabilities)||new Set(body.capabilities).size!==body.capabilities.length||body.capabilities.some(c=>!access.capabilities.has(c)||c==='manageGrants')||!text(body.scopeKey,80))fail('GRANT_FIELDS',400);
  return run(session,'manageGrants',null,body,'configure_grant',async(t,actor)=>{
   const target=await User.findByPk(body.userId,opt(t));if(!target)fail('GRANT_TARGET',400);
   const prior=await m.Grant.findOne({where:{userId:body.userId,scopeKey:body.scopeKey},...opt(t)});
   if(body.active){
    if(target.status!=='active'||!['hr','manager'].includes(target.role))fail('GRANT_TARGET',400);
    const match=/^vacancy:([1-9]\d*)$/.exec(body.scopeKey);
    if(body.scopeKey==='organization'){if(target.role!=='hr')fail('MANAGER_ORGANIZATION_SCOPE',400);}
    else if(body.scopeKey==='create'){if(body.capabilities.some(c=>c!=='createVacancy'))fail('CREATE_ONLY_SCOPE',400);}
    else if(!match||!positive(Number(match[1]))||!await m.Vacancy.findByPk(Number(match[1]),opt(t)))fail('GRANT_SCOPE',400);
    if(target.role==='manager'&&body.capabilities.some(c=>['configurePipeline','approveOffer'].includes(c)))fail('HR_ADMIN_AUTHORITY_REQUIRED',400);
   }else if(!prior)fail('GRANT_MISSING',404);
   const before=prior?{active:prior.active,version:prior.version,capabilities:prior.capabilities}:null;let row;
   if(prior){version(prior,body.expectedVersion);row=await prior.update({active:body.active,capabilities:body.capabilities,version:prior.version+1,grantedBy:actor.id},{transaction:t});}
   else{if(body.expectedVersion!==null)fail('GRANT_EXPECTED_VERSION',400);row=await m.Grant.create({userId:body.userId,scopeKey:body.scopeKey,active:body.active,capabilities:body.capabilities,version:1,grantedBy:actor.id},{transaction:t});}
   await audit(t,'grant',row.id,'capability_grant_recorded',actor,body.reason,{userId:body.userId,scopeKey:body.scopeKey,before,after:{active:row.active,version:row.version,capabilities:row.capabilities}});return {grantId:row.id,version:row.version};
  });
 }
 return {createVacancy,configurePipeline,changeVacancyState,moveApplication,draftOffer,reviseOffer,approveOffer,readOffer,configureGrant};
};
