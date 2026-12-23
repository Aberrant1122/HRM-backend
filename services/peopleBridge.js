'use strict'
// Operational projection only. Never serialize a user, policy, document or leave model.
const {Op}=require('sequelize')
const endpoint='https://fhoxaogfjszftoqtnbav.supabase.co/rest/v1/rpc/anka_people_exchange'
const day=at=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(at)
async function snapshot(m, ids, now=new Date()) {
 if(!ids.length)return {people:[],tasks:[]}
 const today=day(now)
 return m.sequelize.transaction({isolationLevel:'REPEATABLE READ'},async transaction=>{
  const read=(model,attributes,where={})=>model.findAll({attributes,where,raw:true,transaction})
  const users=await read(m.User,['id','status'],{id:{[Op.in]:ids},role:{[Op.in]:['admin','manager','employee','hr']}})
  const byId=new Map(users.map(u=>[u.id,{id:String(u.id),status:u.status,employment:'unknown',away:[]}]))
  const employees={employeeId:{[Op.in]:ids}}
  for(const p of await read(m.EmploymentPeriod,['employeeId','startDate','endDate'],{...employees,voided:false})){
    const row=byId.get(p.employeeId)
    if(!row||row.employment==='active')continue
    if(p.startDate<=today&&(!p.endDate||p.endDate>=today)){
      row.employment='active'
      row.start=p.startDate
      row.end=p.endDate
    }else row.employment='outside'
  }
  for(const a of await read(m.OrganizationAssignment,['employeeId','managerId'],employees)){
    const row=byId.get(a.employeeId)
    if(row&&byId.has(a.managerId))row.manager=String(a.managerId)
  }
  for(const a of await read(m.LeaveRequest,['userId','startDate','endDate','leaveMode'],{userId:{[Op.in]:ids},status:'approved',endDate:{[Op.gte]:today},startDate:{[Op.lte]:day(new Date(+now+30*86400000))}})){
    byId.get(a.userId)?.away.push([a.startDate<today?today:a.startDate,a.endDate,a.leaveMode==='half-day'?'partial':'full'])
  }
  for(const [key,model] of [['joining',m.OnboardingCase],['leaving',m.OffboardingCase]]){
    for(const c of await read(model,['employeeId','status'],employees)){
      const row=byId.get(c.employeeId)
      if(row)row[key]=c.status
    }
  }
  return {people:[...byId.values()],tasks:[]}
 })
}
function bridge(models, env=process.env, send=fetch){
 let snapshotAt=0,totals=new Map(),running=false
 const configured=env.APP_ENV!=='staging'&&env.RAILWAY_ENVIRONMENT_NAME==='production'&&env.ANKA_PEOPLE_KEY?.length===64&&env.ANKA_PUBLISHABLE_KEY
 async function request(data,observed=new Date()){
   const result=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
     headers:{apikey:env.ANKA_PUBLISHABLE_KEY,'x-anka-people':env.ANKA_PEOPLE_KEY,'content-type':'application/json'},
     body:JSON.stringify({p_source:'hrm',p_observed:observed.toISOString(),p_data:data})})
   if(!result.ok)throw Error('Sync refused')
   return result.json()
 }
 async function pair(req,res){
   if(req.user.role!=='admin')return res.sendStatus(403)
   if(!configured)return res.sendStatus(503)
   const id=Number(req.body?.id),code=String(req.body?.code||'')
   if(!Number.isSafeInteger(id)||id<1||!/^[a-f0-9-]{36}$/.test(code))return res.sendStatus(400)
   try{
    const user=await models.User.findByPk(id,{attributes:['id','role','status']})
    if(!user||user.role==='client'||user.status!=='active')return res.sendStatus(409)
    await request({code,id:String(id),kind:'account'})
    void sync()
    return res.json({linked:true})
   }catch{return res.sendStatus(409)}
 }
 async function sync(){
  if(!configured||running)return
  running=true
  try{
   const {ids}=await request({})
   const observed=new Date()
   const payload=await snapshot(models,ids.map(Number),observed)
   const {rows}=await request(payload,observed)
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
 function start(){if(configured){require('./peopleAccess').startReview(models);void sync();setInterval(sync,300000).unref()}}
 return {start,sync,mine,pair}
}
module.exports={bridge,snapshot}
