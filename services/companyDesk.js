'use strict'
// One-use authorization from Anka. The browser never receives HRM credentials.
const {createHash}=require('node:crypto')
const endpoint='https://fhoxaogfjszftoqtnbav.supabase.co/rest/v1/rpc/company_exchange'
module.exports=function companyDesk(models, workflow, env=process.env, send=fetch){
 return async function desk(req,res){
  res.setHeader('Cache-Control','private, no-store')
  const {ticket,payload}=req.body||{}
  if(env.APP_ENV==='staging'||env.RAILWAY_ENVIRONMENT_NAME!=='production'||!env.ANKA_PUBLISHABLE_KEY||
    !/^[a-f0-9]{64}$/.test(env.ANKA_PEOPLE_KEY||'')||!req.is('application/json')||
    typeof ticket!=='string'||!/^[-a-f0-9]{36}$/.test(ticket)||typeof payload!=='string'||Buffer.byteLength(payload)>16000)return res.sendStatus(403)
  try{
   const input=JSON.parse(payload)
   const response=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{apikey:env.ANKA_PUBLISHABLE_KEY,'x-anka-people':env.ANKA_PEOPLE_KEY,'content-type':'application/json'},
    body:JSON.stringify({p_source:'hrm',p_ticket:ticket,p_hash:createHash('sha256').update(payload).digest('hex')})})
   if(!response.ok)return res.sendStatus(403)
   const {remote}=await response.json()
   if(!/^[1-9][0-9]{0,9}$/.test(remote))return res.sendStatus(403)
   const user=await models.User.findByPk(Number(remote),{attributes:['id','role','status','sessionVersion'],raw:true})
   if(!user||user.status!=='active'||!['admin','hr','manager','employee'].includes(user.role))return res.sendStatus(403)
   if(input.op==='overview'){
    const fields=['id','startDate','endDate','status','version','leaveTypeId','leaveMode']
    const [attendance,leave,types,pending]=await Promise.all([
      models.Attendance.findAll({where:{userId:user.id},attributes:['date','status','clockIn','clockOut'],order:[['date','DESC']],limit:7,raw:true}),
      models.LeaveRequest.findAll({where:{userId:user.id},attributes:fields,order:[['id','DESC']],limit:20,raw:true}),
      models.LeaveType.findAll({where:{status:'active'},attributes:['id','name'],order:[['name','ASC']],raw:true}),
      user.role==='admin'?models.LeaveRequest.findAll({where:{status:'pending'},attributes:[...fields,'userId','reason'],order:[['id','ASC']],limit:50,raw:true}):[]
    ])
    const reviews=pending.filter(r=>r.userId!==user.id)
    const names=reviews.length?await models.User.findAll({where:{id:reviews.map(r=>r.userId)},attributes:['id','fullName'],raw:true}):[]
    return res.json({attendance,leave,types,reviews:reviews.map(({userId,...r})=>({...r,person:names.find(u=>u.id===userId)?.fullName||'Check identity in HRM'}))})
   }
   if(!['apply','approve','reject'].includes(input.op))return res.sendStatus(400)
   if(input.op!=='apply'){
    if(user.role!=='admin'||!Number.isSafeInteger(input.id))return res.sendStatus(403)
    const leave=await models.LeaveRequest.findByPk(input.id,{attributes:['userId'],raw:true})
    if(!leave||leave.userId===user.id)return res.sendStatus(403)
   }
   // Reuse the transactional leave workflow, its version checks and command receipts.
   return await workflow[input.op]({user,params:{id:String(input.id)},body:input.command},res)
  }catch{return res.status(503).json({message:'Could not confirm the HR action. Refresh before retrying.'})}
 }
}
