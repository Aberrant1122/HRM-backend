const {test}=require('node:test'),assert=require('node:assert/strict')
const {load,response}=require('./helpers/controller')
test('mail failure is distinct from account creation and does not disclose activation secrets',async()=>{
 let profile,created=0,tokenChanged=false
 const account={id:7,role:'employee',status:'inactive',email:'example@example.invalid',fullName:'Example',createdAt:new Date(),resetToken:'synthetic',resetTokenExpiry:new Date(Date.now()+100000),update:async v=>{tokenChanged=v.resetToken!=='synthetic'}}
 const tx={LOCK:{UPDATE:'UPDATE'},commit:async()=>{},rollback:async()=>{}}
 const User={findOne:async()=>null,create:async()=>{created++;return account},scope:()=>({findByPk:async()=>account}),sequelize:{transaction:async cb=>cb?cb(tx):tx}}
 let failed=true
 const controller=load('controllers/authController.js',{
  bcryptjs:require('bcryptjs'),jsonwebtoken:require('jsonwebtoken'),crypto:require('node:crypto'),sequelize:require('sequelize'),
  '../models':{User,UserInfo:{create:async x=>{profile=x}}},'express-validator':require('express-validator'),
  nodemailer:{createTransport:()=>({sendMail:async()=>{if(failed)throw Error('offline');return {accepted:['synthetic']}}})},
  '../config/jwtSecret':'synthetic','../middleware/authMiddleware':{},'../config/runtimeSafety':{mailOptions:()=>({})}
 })
 const req={user:{role:'admin'},params:{id:7},body:{fullName:account.fullName,email:account.email,role:'employee'}}
 const res=response();await controller.inviteEmployee(req,res)
 assert.equal(res.code,201);assert.equal(res.body.delivery,'failed');assert.equal(profile.dob,null);assert.equal(profile.salary,null)
 assert.equal('resetToken' in res.body,false)
 failed=false;await controller.resendInvitation(req,res);assert.equal(res.body.delivery,'accepted');assert(tokenChanged);assert.equal(created,1)
 account.status='active';await controller.resendInvitation(req,res);assert.equal(res.code,409)
})
test('task status is applied before counting and pagination with manager scope intact',async()=>{
 let opts
 const c=load('controllers/attendanceController.js',{'../models':{DailyWorkRecord:{findAndCountAll:async o=>{opts=o;return {rows:[],count:0}}}},sequelize:{},'../utils/pagination':require('../utils/pagination'),'../utils/s3Helper':{}})
 for(const role of ['manager','admin']){
  const r=response();await c.getDailyWorkRecords({user:{role,id:5},query:{taskStatus:'blocked'}},r)
  assert.equal(r.code,200);assert.equal(opts.where.taskStatus,'blocked')
  assert.equal(opts.include[1].required,role==='manager')
  if(role==='manager')assert.equal(opts.include[1].include[0].where.managerId,5)
 }
})
