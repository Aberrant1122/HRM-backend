'use strict';
module.exports={async up(q,D){
 await q.addColumn('recruitment_vacancies','pipeline',{type:D.JSON,allowNull:true});
 const id=()=>({type:D.INTEGER,primaryKey:true,autoIncrement:true});
 const fk=table=>({type:D.INTEGER,allowNull:false,references:{model:table,key:'id'},onDelete:'RESTRICT'});
 const dates=()=>({createdAt:{type:D.DATE,allowNull:false},updatedAt:{type:D.DATE,allowNull:false}});
 await q.createTable('recruitment_commands',{id:id(),commandKey:{type:D.STRING(36),allowNull:false,unique:true},actorId:fk('users'),payloadHash:{type:D.STRING(64),allowNull:false},result:{type:D.JSON,allowNull:false},...dates()},{collate:'utf8mb4_0900_bin'});
 await q.createTable('recruitment_offers',{id:id(),applicationId:fk('recruitment_applications'),state:{type:D.STRING(20),allowNull:false},version:{type:D.INTEGER,allowNull:false},currentRevision:{type:D.INTEGER,allowNull:false},createdBy:fk('users'),...dates()});
 await q.createTable('recruitment_offer_revisions',{id:id(),offerId:fk('recruitment_offers'),revision:{type:D.INTEGER,allowNull:false},amount:{type:D.DECIMAL(18,2),allowNull:false},currency:{type:D.STRING(3),allowNull:false},payPeriod:{type:D.STRING(20),allowNull:false},terms:{type:D.TEXT,allowNull:false},authorId:fk('users'),...dates()});
 await q.addIndex('recruitment_offer_revisions',['offerId','revision'],{unique:true,name:'recruitment_offer_revision'});
 for(const table of ['recruitment_commands','recruitment_offer_revisions'])for(const action of ['UPDATE','DELETE'])await q.sequelize.query(`CREATE TRIGGER ${table}_no_${action.toLowerCase()} BEFORE ${action} ON ${table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Recruitment command and offer revisions are immutable'`);
},async down(){throw Error('Retain recruitment decisions and offer revisions; roll forward');}};
