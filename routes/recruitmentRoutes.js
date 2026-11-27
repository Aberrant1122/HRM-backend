'use strict';
// Mount only after the existing session middleware. No public provider receiver.
module.exports=({core,queries})=>{
 const router=require('express').Router();
 router.use((req,res,next)=>{res.setHeader('Cache-Control','private, no-store');if(!req.user)return res.status(401).json({success:false,code:'SESSION_REQUIRED',message:'Sign in required'});next();});
 const id=v=>{if(typeof v!=='string'||!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<1)throw Object.assign(Error('RECORD_ID'),{status:400,code:'RECORD_ID'});return Number(v);};
 const known=new Set(['RECRUITMENT_ACCESS','PAGE_CURSOR','VACANCY_ID','VACANCY_MISSING','APPLICATION_ID','APPLICATION_MISSING','ACCOUNT_SEARCH_REQUIRED','ACCOUNT_ID','COMMAND_FIELDS','COMMAND_ENVELOPE','VACANCY_FIELDS','COMMAND_KEY_CONFLICT','STALE_RECRUITMENT_VERSION','PIPELINE_FIELDS','PIPELINE_STAGE_IN_USE','VACANCY_STATE','VACANCY_STATE_UNCHANGED','APPLICATION_STAGE','CONFIGURED_PIPELINE_REQUIRED','STAGE_UNCHANGED','OFFER_TERMS','OFFER_ID','OFFER_MISSING','OFFER_REVISION_CONFLICT','OFFER_REVISION_MISSING','GRANT_FIELDS','GRANT_MISSING','GRANT_TARGET','MANAGER_ORGANIZATION_SCOPE','CREATE_ONLY_SCOPE','GRANT_SCOPE','HR_ADMIN_AUTHORITY_REQUIRED','GRANT_EXPECTED_VERSION','DOCUMENT_ID','DOCUMENT_MISSING','DOCUMENT_QUARANTINED','DOCUMENT_INTEGRITY','RECORD_ID']);
 const wrap=fn=>async(req,res)=>{try{res.json({success:true,data:await fn(req)});}catch(e){const code=known.has(e.code)?e.code:'RECRUITMENT_UNAVAILABLE',status=known.has(e.code)&&[400,403,404,409,423,503].includes(e.status)?e.status:500;res.status(status).json({success:false,code,message:code==='RECRUITMENT_ACCESS'?'Your current recruitment permission does not allow this action.':code==='STALE_RECRUITMENT_VERSION'?'This record changed. Reload before making a new decision.':code==='DOCUMENT_QUARANTINED'?'This CV is quarantined pending file safety review.':code==='RECRUITMENT_UNAVAILABLE'?'Recruitment is unavailable. Your retained command can be retried.':code.replaceAll('_',' ').toLowerCase()});}};
 router.get('/workspace',wrap(r=>queries.workspace(r.user,r.query.after)));
 router.get('/vacancies/:id',wrap(r=>queries.vacancy(r.user,id(r.params.id))));
 router.get('/vacancies/:id/applications',wrap(r=>queries.applications(r.user,id(r.params.id),r.query.after)));
 router.post('/vacancies',wrap(r=>core.createVacancy(r.user,r.body)));
 router.post('/vacancies/:id/pipeline',wrap(r=>core.configurePipeline(r.user,id(r.params.id),r.body)));
 router.post('/vacancies/:id/state',wrap(r=>core.changeVacancyState(r.user,id(r.params.id),r.body)));
 router.get('/applications/:id',wrap(r=>core.readApplication(r.user,id(r.params.id))));
 router.post('/applications/:id/stage',wrap(r=>core.moveApplication(r.user,id(r.params.id),r.body)));
 router.get('/applications/:id/offers',wrap(r=>queries.offers(r.user,id(r.params.id),r.query.after)));
 router.post('/applications/:id/offers',wrap(r=>core.draftOffer(r.user,id(r.params.id),r.body)));
 router.get('/offers/:id',wrap(r=>core.readOffer(r.user,id(r.params.id))));
 router.post('/offers/:id/revisions',wrap(r=>core.reviseOffer(r.user,id(r.params.id),r.body)));
 router.post('/offers/:id/approve',wrap(r=>core.approveOffer(r.user,id(r.params.id),r.body)));
 router.get('/grant-users',wrap(r=>queries.grantUsers(r.user,r.query.search)));
 router.get('/grants/:id',wrap(r=>queries.grants(r.user,id(r.params.id),r.query.after)));
 router.post('/grants/commands',wrap(r=>core.configureGrant(r.user,r.body)));
 router.get('/documents/:id/content',async(req,res)=>{try{const file=await core.readCV(req.user,id(req.params.id));res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(file.originalName).replace(/['()*!]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()));res.setHeader('X-Content-Type-Options','nosniff');res.send(file.bytes);}catch(e){const code=known.has(e.code)?e.code:'RECRUITMENT_UNAVAILABLE';res.status(known.has(e.code)&&[400,403,404,409,423,503].includes(e.status)?e.status:500).json({success:false,code,message:code==='DOCUMENT_QUARANTINED'?'This CV is quarantined pending file safety review.':'Private CV unavailable for this account.'});}});
 return router;
};
