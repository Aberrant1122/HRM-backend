'use strict';
function enabled(env){if(env.RECRUITMENT_LOCAL_ENABLED===undefined||env.RECRUITMENT_LOCAL_ENABLED==='false')return false;if(env.RECRUITMENT_LOCAL_ENABLED!=='true'||env.NODE_ENV!=='development'||env.APP_ENV!=='local'||env.RAILWAY_ENVIRONMENT_ID)throw Error('Recruitment composition is restricted to explicit local development');return true;}
module.exports={enabled,compose(db,env=process.env){
 if(!enabled(env))return null;
 if(!/^[a-f0-9]{64}$/i.test(env.RECRUITMENT_LOCAL_STORAGE_KEY||'')||!env.RECRUITMENT_LOCAL_STORAGE_ROOT)throw Error('Explicit private local storage configuration required');
 const models=require('./models')(db.sequelize,require('sequelize').DataTypes),privateStore=require('./encryptedLocalStore')({root:env.RECRUITMENT_LOCAL_STORAGE_ROOT,key:Buffer.from(env.RECRUITMENT_LOCAL_STORAGE_KEY,'hex')});
 const core=require('./intake')({sequelize:db.sequelize,models,User:db.User,privateStore,resolveIndeedSecret:async()=>null});
 const queries=require('./queries')({sequelize:db.sequelize,models,User:db.User,core});
 return require('../../routes/recruitmentRoutes')({core,queries});
}};
