const {QueryTypes}=require('sequelize');
const access=require('../utils/probationDecisionAccess');
module.exports=m=>{
 const router=require('express').Router();
 const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
 const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='1000-01-01'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 const select=(sql,t,replacements)=>m.sequelize.query(sql,{transaction:t,replacements,type:QueryTypes.SELECT});
 function action(fn){return async(req,res)=>{try{const data=await m.sequelize.transaction({isolationLevel:'REPEATABLE READ'},t=>fn(req,t));res.json({data});}catch(e){res.status(Number.isInteger(e.code)?e.code:500).json({message:Number.isInteger(e.code)?e.message:'Confirmation plans unavailable'});}};}
 async function getCase(req,t,write){const employeeId=Number(req.params.employeeId);if(!Number.isSafeInteger(employeeId)||employeeId<1)fail(400,'Invalid employee');await access.authorize(m,req,employeeId,t,write);const record=await m.ProbationCase.findOne({where:{employeeId},transaction:t,lock:t.LOCK.UPDATE});if(!record)fail(404,'No probation case');return record;}
 const latest=(id,t)=>select("SELECT p.*,IF(EXISTS(SELECT 1 FROM probation_events e WHERE e.caseId=p.caseId AND e.action='reopen' AND e.version>p.caseVersion),NULL,p.expectedDate) currentDateValue FROM probation_confirmation_plans p WHERE p.caseId = ? ORDER BY p.sequenceNo DESC LIMIT 1",t,[id]).then(rows=>rows.length?{...rows[0],expectedDate:rows[0].currentDateValue}:null);
 router.get('/employee/:employeeId/plan',action(async(req,t)=>latest((await getCase(req,t,false)).id,t)));
 router.post('/employee/:employeeId/plan',action(async(req,t)=>{
   const record=await getCase(req,t,true),{expectedDate,reason,commandKey,expectedVersion,caseVersion}=req.body;
   if(expectedDate!==null&&!date(expectedDate)||typeof reason!=='string'||!reason.trim()||reason.length>500||!Number.isSafeInteger(expectedVersion)||!Number.isSafeInteger(caseVersion)||typeof commandKey!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(commandKey))fail(400,'Provide a date or clear it, a reason, versions and request ID');
   const [prior]=await select('SELECT * FROM probation_confirmation_plans WHERE commandKey = ?',t,[commandKey]);
   if(prior){if(prior.actorId!==req.user.id||prior.caseId!==record.id||prior.expectedDate!==expectedDate||prior.caseVersion!==caseVersion||prior.sequenceNo!==expectedVersion+1||prior.reason!==reason.trim())fail(409,'Request already used');return prior;}
   const last=await latest(record.id,t);
   if(record.status!=='active'||record.version!==caseVersion||(last?.sequenceNo||0)!==expectedVersion)fail(409,'Case or plan changed. Reload before editing');
   if(expectedDate!==null&&expectedDate<record.startDate)fail(400,'Expected confirmation precedes case start');
   if((last?.expectedDate??null)===expectedDate)fail(409,'Plan already has this date');
   await m.sequelize.query('INSERT INTO probation_confirmation_plans (caseId,sequenceNo,expectedDate,actorId,reason,commandKey,caseVersion) VALUES (?,?,?,?,?,?,?)',{transaction:t,replacements:[record.id,expectedVersion+1,expectedDate,req.user.id,reason.trim(),commandKey,caseVersion]});return latest(record.id,t);
 }));
 router.get('/upcoming',action(async(req,t)=>{
   const users=await access.actor(m,req,t);if(users.get(req.user.id).role!=='admin')fail(403,'Administrator report access required');
   const {from,to,before}=req.query;if(!date(from)||!date(to)||from>to||before!==undefined&&!/^[1-9]\d*$/.test(before))fail(400,'Choose a valid inclusive reporting window');
   const source=' FROM probation_cases c JOIN users u ON u.id=c.employeeId LEFT JOIN probation_confirmation_plans p ON p.caseId=c.id AND p.sequenceNo=(SELECT MAX(x.sequenceNo) FROM probation_confirmation_plans x WHERE x.caseId=c.id) AND NOT EXISTS(SELECT 1 FROM probation_events e WHERE e.caseId=c.id AND e.action=\'reopen\' AND e.version>p.caseVersion)';
   const [[coverage],rows]=await Promise.all([select("SELECT COUNT(*) cases,COALESCE(SUM(c.status='active' AND p.expectedDate IS NULL),0) unscheduled,COALESCE(SUM(c.status<>'active'),0) closed,COALESCE(SUM(c.status='active' AND p.expectedDate BETWEEN ? AND ?),0) matching"+source,t,[from,to]),select("SELECT c.id,c.employeeId,u.fullName,p.expectedDate,p.sequenceNo FROM probation_cases c JOIN users u ON u.id=c.employeeId JOIN probation_confirmation_plans p ON p.caseId=c.id AND p.sequenceNo=(SELECT MAX(x.sequenceNo) FROM probation_confirmation_plans x WHERE x.caseId=c.id) WHERE NOT EXISTS(SELECT 1 FROM probation_events e WHERE e.caseId=c.id AND e.action='reopen' AND e.version>p.caseVersion) AND c.status='active' AND p.expectedDate BETWEEN ? AND ? AND c.id < ? ORDER BY c.id DESC LIMIT 51",t,[from,to,Number(before)||2147483648])]);return {coverage,rows:rows.slice(0,50),hasMore:rows.length>50};
 }));return router;
};
