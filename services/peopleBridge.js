'use strict'
// Operational projection only. Never serialize a user, policy, document or leave model.
const {Op}=require('sequelize')
const endpoint='https://fhoxaogfjszftoqtnbav.supabase.co/rest/v1/rpc/anka_people_exchange'
const day=at=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(at)
async function snapshot(m, now=new Date()) {
 const today=day(now)
 return m.sequelize.transaction({isolationLevel:'REPEATABLE READ'},async transaction=>{
  const read=(model,attributes,where={})=>model.findAll({attributes,where,raw:true,transaction})
  const users=await read(m.User,['id','fullName','email','status','role'],{role:{[Op.in]:['admin','manager','employee','hr']}})
  const byId=new Map(users.map(u=>[u.id,{id:String(u.id),name:u.fullName,email:u.email,status:u.status,role:u.role,periods:[],away:[]}]))
  for(const p of await read(m.EmploymentPeriod,['employeeId','startDate','endDate'],{voided:false})){
    byId.get(p.employeeId)?.periods.push([p.startDate,p.endDate])
  }
  for(const a of await read(m.LeaveRequest,['userId','startDate','endDate','leaveMode'],{status:'approved',endDate:{[Op.gte]:today}})){
    byId.get(a.userId)?.away.push([a.startDate,a.endDate,a.leaveMode==='half-day'?'partial':'full'])
  }
  for(const link of await read(m.OrganizationAssignment,['employeeId','departmentId','managerId'])){
    const row=byId.get(link.employeeId)
    if(row){row.department=link.departmentId;row.manager=link.managerId==null?null:String(link.managerId)}
  }
  for(const [key,model] of [['joining',m.OnboardingCase],['leaving',m.OffboardingCase]]){
    for(const c of await read(model,['employeeId','status',...(key==='leaving'?['lastWorkingDate']:[])])){
      const row=byId.get(c.employeeId)
      if(row){row[key]=c.status;if(key==='leaving')row.lastDay=c.lastWorkingDate}
    }
  }
  return {people:[...byId.values()],tasks:[]}
 })
}
function bridge(models, env=process.env, send=fetch){
 let snapshotAt=0,totals=new Map(),running=false
 const configured=env.APP_ENV!=='staging'&&env.RAILWAY_ENVIRONMENT_NAME==='production'&&env.ANKA_PEOPLE_KEY?.length===64&&env.ANKA_PUBLISHABLE_KEY
 async function sync(){
  if(!configured||running)return
  running=true
  try{
   const observed=new Date()
   const payload=await snapshot(models,observed)
   const result=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
     headers:{apikey:env.ANKA_PUBLISHABLE_KEY,'x-anka-people':env.ANKA_PEOPLE_KEY,'content-type':'application/json'},
     body:JSON.stringify({p_source:'hrm',p_observed:observed.toISOString(),p_data:payload})})
   if(!result.ok)throw Error('Sync refused')
   const {rows}=await result.json()
   if(!Array.isArray(rows))throw Error('Unexpected response')
   totals=new Map(rows.map(r=>[String(r.id),{sphere:r.sphere,sales:r.sales,closed:r.closed,meetings:r.meetings}]))
   snapshotAt=observed.getTime()
  }catch{console.warn('Anka People sync unavailable. Will retry.')}
  finally{running=false}
 }
 function mine(req,res){
  res.setHeader('Cache-Control','private, no-store')
  const fresh=snapshotAt>0&&Date.now()-snapshotAt<1200000
  res.json({asOf:snapshotAt||null,state:!fresh?'unavailable':totals.has(String(req.user.id))?'linked':'unlinked',
            totals:fresh?totals.get(String(req.user.id)):undefined})
 }
 function start(){if(configured){void sync();setInterval(sync,300000).unref()}}
 return {start,sync,mine}
}
module.exports={bridge,snapshot}
