const test=require('node:test'),assert=require('node:assert/strict')
const {bridge,snapshot}=require('../services/peopleBridge')
const read=rows=>({findAll:async()=>rows})
const models={sequelize:{transaction:async(_,fn)=>fn({})},User:read([{id:11,email:'staff@example.invalid',role:'employee',status:'active',salary:999,cnic:'PRIVATE'}]),
 LeaveRequest:read([{userId:11,startDate:'2030-03-20',endDate:'2030-03-22',leaveMode:'full-day',reason:'PRIVATE'}]),
 EmploymentPeriod:read([{employeeId:11,startDate:'2025-01-01',endDate:null}]),OrganizationAssignment:read([]),OnboardingCase:read([]),OffboardingCase:read([])}
test('only operational fields leave HRM',async()=>{
 const data=await snapshot(models,[11],new Date("2030-03-11"))
 assert.doesNotMatch(JSON.stringify(data),/salary|cnic|reason|email|role|name|PRIVATE/)
 assert.equal(data.people[0].away[0][2],'full')
})
test('staging stays offline and aggregate work is restricted to the current HR account',async()=>{
 const env={RAILWAY_ENVIRONMENT_NAME:'production',ANKA_PEOPLE_KEY:'x'.repeat(64),ANKA_PUBLISHABLE_KEY:'synthetic'}
 let sent=0
 const send=async()=>{sent++;return {ok:true,json:async()=>({ids:["11"],rows:[{id:11,sales:3,sphere:1,secret:'PRIVATE'}]})}}
 await bridge(models,{...env,APP_ENV:'staging'},send).sync();assert.equal(sent,0)
 const b=bridge(models,env,send);await b.sync();assert.equal(sent,2)
 const mine=id=>{let d;b.mine({user:{id}},{setHeader(){},json(x){d=x}});return d}
 assert.equal(mine(11).totals.sales,3);assert.equal(mine(12).totals,undefined);assert.doesNotMatch(JSON.stringify(mine(11)),/PRIVATE/)
})
test('coverage compares distinct recorded periods without exposing or modifying amounts',async()=>{
 const fn=require('../controllers/payrollCoverage')({...models,PayrollPeriod:{findByPk:async()=>({start_date:'2030-01-01',end_date:'2030-01-31'})},EmploymentPeriod:read([{employeeId:2},{employeeId:2},{employeeId:3}]),EmployeePayroll:read([{employee_id:2},{employee_id:4}])})
 let output;const res={setHeader(){},sendStatus:n=>output=n,json:x=>output=x}
 await fn({user:{role:'employee'},params:{id:1}},res);assert.equal(output,403)
 await fn({user:{role:'admin'},params:{id:1}},res);assert.deepEqual(output,{recorded:2,included:2,missing:[3],unmatched:[4],duplicates:0})
})
test('empty connector publishes a valid heartbeat and a manager must also be linked',async()=>{
 assert.deepEqual(await snapshot({},[]),{people:[],tasks:[]})
 const d=await snapshot({...models,OrganizationAssignment:read([{employeeId:11,managerId:12}])},[11])
 assert.equal(d.people[0].manager,undefined)
 assert.equal(d.people[0].start,'2025-01-01')
})
