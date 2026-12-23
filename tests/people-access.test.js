const {test}=require('node:test')
const assert=require('node:assert/strict')
const {match,review,enter}=require('../services/peopleAccess')
const agent={id:7,role:'employee',email:'case@example.invalid',status:'active',lastLogin:new Date(),userInfo:{department:'Sales'}}
const address='Case@example.invalid'
test('HRM verifies a unique active Sales employee and refuses weak or conflicting identities',()=>{
 assert.equal(match([agent],address),'verified')
 for(const rows of [[],[agent,agent],[{...agent,status:'inactive'}],[{...agent,role:'admin'}],
  [{...agent,lastLogin:null}],[{...agent,userInfo:{department:'Design'}}],[{...agent,email:'other@example.invalid'}]])
  assert.notEqual(match(rows,address),'verified')
})
test('review returns counts only and skips ended employment without changing active work',async()=>{
 const calls=[]
 const models={User:{findAll:async()=>[agent]},UserInfo:{},OrganizationAssignment:{findOne:async()=>null},
 EmploymentPeriod:{findAll:async()=>[{startDate:'2000-01-01',endDate:'2001-01-01'}]},OffboardingCase:{findOne:async()=>null}}
 const ask=async(op,data)=>{calls.push(op);if(op==='review')return {candidates:[{address,target:'fictional',ticket:'test'}],enabled:true};return {ok:true}}
 const a=await review(models,ask)
 assert.equal(a.review,1);assert.equal(calls.includes('pair'),false)
 models.EmploymentPeriod.findAll=async()=>[]
 const b=await review(models,ask)
 assert.equal(b.paired,1);assert.doesNotMatch(JSON.stringify(b),/example|address|fictional/)
})
test('a Sales session cannot become an administrator, reactivate an existing inactive person or cross identities',async()=>{
 for(const row of [{...agent,role:'admin'},{...agent,email:'wrong@example.invalid'},{...agent,status:'inactive'}]){
  const models={User:{scope:()=>({findByPk:async()=>row}),sequelize:{transaction:async f=>f({LOCK:{UPDATE:true}})}}}
  await assert.rejects(()=>enter(models,{id:'7',address},'synthetic-key'))
 }
})
test('one verified pending hire can activate once, while a reset invalidates the receipt',async()=>{
 const {binding}=require('../services/peopleAccess')
 const row={...agent,status:'inactive',lastLogin:null,sessionVersion:0,resetToken:'original',resetTokenExpiry:new Date(Date.now()+30000),update:async p=>Object.assign(row,p),reload:async()=>{}}
 const m={User:{scope:()=>({findByPk:async()=>row}),sequelize:{transaction:async f=>f({LOCK:{UPDATE:true}})}},EmploymentPeriod:{findAll:async()=>[]},OffboardingCase:{findOne:async()=>null}}
 const key='synthetic-only-long-signing-key-1'
 const proof=binding(row,key)
 row.resetToken='rotated'
 await assert.rejects(()=>enter(m,{id:'7',address,proof},key))
 assert.equal(row.status,'inactive')
 const result=await enter(m,{id:'7',address,proof:binding(row,key)},key)
 assert.equal(result.user.role,'employee');assert.equal(row.resetToken,null);assert.equal(row.status,'active')
 assert.equal(require('jsonwebtoken').verify(result.token,key).id,7)
})
test('a separately confirmed work address is specific to the employee and current session version',async()=>{
 const {confirmation}=require('../services/peopleAccess')
 const row={...agent,sessionVersion:5},key='synthetic-long-test-only-sample-value'
 const m={User:{scope:()=>({findByPk:async()=>row}),sequelize:{transaction:async f=>f({LOCK:{UPDATE:true}})}},EmploymentPeriod:{findAll:async()=>[]},OffboardingCase:{findOne:async()=>null}}
 const r={id:'7',address:'alternate@example.invalid'}
 await assert.rejects(()=>enter(m,r,key))
 r.confirmation=confirmation(row,r.address,key)
 assert.equal((await enter(m,r,key)).user.id,7)
 row.sessionVersion++
 await assert.rejects(()=>enter(m,r,key))
})
