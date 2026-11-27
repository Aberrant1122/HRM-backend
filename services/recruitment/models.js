'use strict';
// Deliberately initialized only by the local recruitment composition, not server startup.
module.exports=(s,D)=>{
 const define=(name,table,fields)=>s.define(name,fields,{tableName:table});
 const required=type=>({type,allowNull:false});
 return {
 Vacancy:define('RecruitmentVacancy','recruitment_vacancies',{title:required(D.STRING),description:required(D.TEXT),state:required(D.STRING),version:required(D.INTEGER),createdBy:required(D.INTEGER),pipeline:D.JSON}),
 Grant:define('RecruitmentGrant','recruitment_grants',{userId:required(D.INTEGER),scopeKey:required(D.STRING),capabilities:required(D.JSON),active:required(D.BOOLEAN),version:required(D.INTEGER),grantedBy:required(D.INTEGER)}),
 Connection:define('RecruitmentConnection','recruitment_connections',{provider:required(D.STRING),name:required(D.STRING),active:required(D.BOOLEAN)}),
 Mapping:define('RecruitmentJobMapping','recruitment_job_mappings',{connectionId:required(D.INTEGER),externalJobId:required(D.STRING),vacancyId:required(D.INTEGER),active:required(D.BOOLEAN)}),
 Receipt:define('RecruitmentReceipt','recruitment_receipts',{connectionId:required(D.INTEGER),externalApplicationId:required(D.STRING),externalJobId:required(D.STRING),payloadHash:required(D.STRING),privatePayloadKey:required(D.STRING(1024)),state:required(D.STRING),reviewCode:D.STRING}),
 Conflict:define('RecruitmentReceiptConflict','recruitment_receipt_conflicts',{receiptId:required(D.INTEGER),payloadHash:required(D.STRING),privatePayloadKey:required(D.STRING(1024))}),
 Candidate:define('RecruitmentCandidate','recruitment_candidates',{fullName:required(D.STRING),email:required(D.STRING),phone:D.STRING(100)}),
 Application:define('RecruitmentApplication','recruitment_applications',{candidateId:required(D.INTEGER),vacancyId:required(D.INTEGER),receiptId:required(D.INTEGER),stage:required(D.STRING),version:required(D.INTEGER),reviewCode:D.STRING}),
 Document:define('RecruitmentDocument','recruitment_documents',{applicationId:required(D.INTEGER),privateKey:required(D.STRING(1024)),originalName:required(D.STRING),sha256:required(D.STRING),byteLength:required(D.INTEGER),format:required(D.STRING),state:required(D.STRING)}),
 Event:define('RecruitmentEvent','recruitment_events',{subjectKind:required(D.STRING),subjectId:required(D.INTEGER),action:required(D.STRING),actorId:D.INTEGER,reason:required(D.TEXT),details:required(D.JSON)}),
 Command:define('RecruitmentCommand','recruitment_commands',{commandKey:required(D.STRING(36)),actorId:required(D.INTEGER),payloadHash:required(D.STRING(64)),result:required(D.JSON)}),
 Offer:define('RecruitmentOffer','recruitment_offers',{applicationId:required(D.INTEGER),state:required(D.STRING),version:required(D.INTEGER),currentRevision:required(D.INTEGER),createdBy:required(D.INTEGER)}),
 OfferRevision:define('RecruitmentOfferRevision','recruitment_offer_revisions',{offerId:required(D.INTEGER),revision:required(D.INTEGER),amount:required(D.DECIMAL(18,2)),currency:required(D.STRING(3)),payPeriod:required(D.STRING(20)),terms:required(D.TEXT),authorId:required(D.INTEGER)})
 };
};
