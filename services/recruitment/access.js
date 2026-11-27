'use strict';
const capabilities=new Set(['createVacancy','manageVacancy','configurePipeline','viewApplications','moveApplication','readCV','draftOffer','viewOffers','approveOffer','manageGrants']);
function allowed(actor,grants,capability,vacancyId){
 if(!actor||actor.status!=='active'||!capabilities.has(capability)||!['admin','hr','manager'].includes(actor.role))return false;
 if(['approveOffer','configurePipeline'].includes(capability)&&actor.role==='manager')return false;
 if(capability==='manageGrants'&&actor.role!=='admin')return false;
 if(actor.role==='admin')return true;
 return grants.some(g=>g.active&&g.userId===actor.id&&Array.isArray(g.capabilities)&&g.capabilities.includes(capability)&&(
  actor.role==='hr'&&g.scopeKey==='organization'||
  capability==='createVacancy'&&g.scopeKey==='create'||
  vacancyId&&g.scopeKey==='vacancy:'+vacancyId
 ));
}
module.exports={allowed,capabilities};
