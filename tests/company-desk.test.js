'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const create=require('../services/companyDesk')
async function run(input,role='employee',active=true,valid=true){
 const calls=[]
 const db={User:{findByPk:async id=>({id,status:active?'active':'inactive',role,sessionVersion:1}),findAll:async()=>[]},
 Attendance:{findAll:async q=>{assert.equal(q.where.userId,42);return []}},
 LeaveRequest:{findByPk:async id=>({userId:id}),findAll:async()=>[]},LeaveType:{findAll:async()=>[]}}
 const handler=async(req,res)=>{calls.push(req);return res.json({ok:true})}
 const desk=create(db,{apply:handler,approve:handler,reject:handler},
 {RAILWAY_ENVIRONMENT_NAME:'production',ANKA_PEOPLE_KEY:'f'.repeat(64),ANKA_PUBLISHABLE_KEY:'test'},
 async(_,init)=>{const b=JSON.parse(init.body);assert.equal(b.p_source,'hrm');assert.equal(b.p_hash.length,64)
 return {ok:valid,json:async()=>({remote:'42'})}})
 const res={code:200,setHeader(){},status(c){this.code=c;return this},sendStatus(c){this.code=c},json(data){this.data=data}}
 await desk({is:()=>true,body:{ticket:'a'.repeat(36),payload:JSON.stringify(input)}},res)
 return {...res,calls}
}
test('identity comes from a fresh remote link and current HR account',async()=>{
 assert.equal((await run({op:'overview'},'admin',true,false)).code,403)
 assert.equal((await run({op:'overview'},'admin',false)).code,403)
 assert.equal((await run({op:'overview'},'client')).code,403)
 assert.deepEqual((await run({op:'overview',userId:2})).data.reviews,[])
 const apply=await run({op:'apply',userId:6,command:{commandKey:'same'}})
 assert.equal(apply.calls[0].user.id,42);assert.equal(apply.calls[0].body.commandKey,'same')
})
test('admin only, no self-review, no payroll surface',async()=>{
 for(const op of ['approve','reject']){
  assert.equal((await run({op,id:8})).code,403)
  assert.equal((await run({op,id:42},'admin')).code,403)
  assert.equal((await run({op,id:8},'admin')).calls.length,1)
 }
 assert.equal((await run({op:'payroll'},'admin')).code,400)
})