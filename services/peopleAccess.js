'use strict'
// Match only within HRM. Never return the roster or identifiers to a browser or log.
const {fn,col,where}=require('sequelize')
const jwt=require('jsonwebtoken')
const crypto=require('node:crypto')
const base='https://fhoxaogfjszftoqtnbav.supabase.co'
const normalize=v=>String(v||'').trim().toLowerCase()
const sales=v=>/^(sales|business development|sales (and|&) business development)$/i.test(String(v||'').trim())
function match(rows,address){
 if(!rows.length)return 'missing'
 const u=rows[0]
 if(rows.length!==1||!normalize(address)||normalize(u.email)!==normalize(address))return 'conflict'
 if(u.status!=='active'||u.role!=='employee'||(!u.lastLogin&&!u.passwordChangedAt))return 'review'
 return sales(u.userInfo?.department)?'verified':'review'
}
const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(new Date())
async function eligible(m,id,transaction){
 const periods=await m.EmploymentPeriod.findAll({where:{employeeId:id,voided:false},attributes:['startDate','endDate'],transaction})
 const today=day()
 if(periods.length&&!periods.some(p=>p.startDate<=today&&(!p.endDate||p.endDate>=today)))return false
 return !await m.OffboardingCase.findOne({where:{employeeId:id,status:'completed'},attributes:['employeeId'],transaction})
}
async function review(m,ask){
 const {enabled,candidates}=await ask('review')
 const summary={checked:0,verified:0,missing:0,review:0,conflict:0,paired:0}
 for(const c of candidates){
  summary.checked++
  try{
   const rows=await m.User.findAll({where:where(fn('lower',fn('trim',col('User.email'))),normalize(c.address)),
    attributes:['id','email','status','role','lastLogin','passwordChangedAt'],
    include:[{model:m.UserInfo,as:'userInfo',attributes:['department'],required:false}],limit:2})
   let result=match(rows,c.address)
   if(result==='verified'){
    const id=rows[0].id
    const org=await m.OrganizationAssignment.findOne({where:{employeeId:id},attributes:['departmentId']})
    if((org?.departmentId&&!sales((await m.Department.findByPk(org.departmentId,{attributes:['name']}))?.name))||
      !await eligible(m,id))result='review'
    else if(enabled===true&&c.ticket){
     const out=await ask('pair',{target:c.target,ticket:c.ticket,id:String(id)})
     if(out.ok===true)summary.paired++
     else result='conflict'
    }
   }
   summary[result]++
  }catch{summary.conflict++}
 }
 return summary
}
function connector(env=process.env,send=fetch){
 const configured=env.APP_ENV!=='staging'&&env.RAILWAY_ENVIRONMENT_NAME==='production'&&env.ANKA_PEOPLE_KEY?.length===64&&env.ANKA_PUBLISHABLE_KEY
 return async (op,data={})=>{
  if(!configured)throw Error('Connector unavailable')
  const path=op==='invite'?'/functions/v1/people-sales-invite':'/rest/v1/rpc/'+(op==='review'?'people_sales_review':'people_sales_command')
  const r=await send(base+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{apikey:env.ANKA_PUBLISHABLE_KEY,'x-anka-people':env.ANKA_PEOPLE_KEY,'content-type':'application/json'},
   body:JSON.stringify(op==='review'?{}:op==='invite'?data:{op,p:data})})
  if(!r.ok)throw Error('Action not confirmed')
  return r.json()
 }
}
function startReview(m,ask=connector()){
 let done=false
 async function run(){
  if(done)return
  try{
   const result=await review(m,ask)
   console.info('People Sales review counts',JSON.stringify(result))
   done=!result.conflict&&result.paired>0
  }catch{console.warn('People Sales review unavailable')}
 }
 void run()
 const timer=setInterval(()=>{if(done)clearInterval(timer);else void run()},300000)
 timer.unref()
}
module.exports={review,match,eligible,connector,startReview}

// Only a new HRM invitation may activate an inactive account. Changing its reset
// token, status, role or session version invalidates the original receipt.
function binding(user,key){
 return crypto.createHmac('sha256',key).update(JSON.stringify([String(user.id),normalize(user.email),user.resetToken,Number(user.sessionVersion||0)])).digest('hex')
}
// HRM signs the current identity only after an admin has checked the separate
// owner pairing and the exact work address. Email and session changes revoke it.
function confirmation(u,address,key){
 return crypto.createHmac('sha256',key).update(JSON.stringify(['work-address',String(u.id),normalize(u.email),normalize(address),u.role,u.sessionVersion])).digest('hex')
}
async function enter(m,receipt,key){
 const deny=()=>{throw Error('Sign in through HRM')}
 if(!receipt?.id||!receipt.address||!key)deny()
 return m.User.sequelize.transaction(async transaction=>{
  const u=await m.User.scope('withSensitiveData').findByPk(receipt.id,{transaction,lock:transaction.LOCK.UPDATE})
  if(!u||u.role!=='employee')deny()
  if(normalize(u.email)!==normalize(receipt.address)&&
     (u.status!=='active'||receipt.confirmation!==confirmation(u,receipt.address,key)))deny()
  if(u.status!=='active'){
   if(u.status!=='inactive'||u.lastLogin||u.passwordChangedAt||!u.resetToken||
     !(new Date(u.resetTokenExpiry).getTime()>Date.now())||binding(u,key)!==receipt.proof)deny()
   if(!await eligible(m,u.id,transaction))deny()
   await u.update({status:'active',resetToken:null,resetTokenExpiry:null,lastLogin:new Date()},{transaction})
   await u.reload({transaction})
  }else if(!await eligible(m,u.id,transaction))deny()
  if(u.status!=='active'||u.role!=='employee')deny()
  const user={id:u.id,role:u.role,email:u.email,fullName:u.fullName}
  const token=jwt.sign({id:u.id,role:u.role,email:u.email,sessionVersion:u.sessionVersion},key,{expiresIn:'30m'})
  return {user,token}
 })
}
function routes(m,refresh,ask=connector()){
 const key=require('../config/jwtSecret')
 const session=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store')
  const code=req.body?.code
  if(!/^[0-9a-f]{64}$/.test(String(code||''))||typeof code!=='string')return res.sendStatus(400)
  try{
   const receipt=await ask('consume',{code})
   const session=await enter(m,receipt,key)
   await ask('accepted',{receipt:receipt.receipt})
   void refresh()
   return res.json(session)
  }catch{return res.sendStatus(403)}
 }
 async function access(req,res){
  res.setHeader('Cache-Control','private, no-store')
  if(req.user.role!=='admin')return res.sendStatus(403)
  const id=Number(req.params.id)
  if(!Number.isSafeInteger(id)||id<1)return res.sendStatus(400)
  try{
   if(req.method==='GET')return res.json(await ask('status',{id:String(id)}))
   const user=await m.User.findByPk(id,{attributes:['id','email','role','status','lastLogin','passwordChangedAt','sessionVersion'],
    include:[{model:m.UserInfo,as:'userInfo',attributes:['department'],required:false}]})
   if(!user||match([user],user.email)!=='verified'||!await eligible(m,id))return res.sendStatus(409)
   if(req.body?.action==='verify'){
    const address=normalize(req.body.address)
    if(!address||address.length>254)return res.sendStatus(400)
    const result=await ask('verify',{id:String(id),address,actor:String(req.user.id),confirmation:confirmation(user,address,key)})
    return res.json({result:result.result})
   }
   if(req.body?.action!=='invite')return res.sendStatus(400)
   const result=await ask('invite',{id:String(id),address:normalize(user.email),actor:String(req.user.id)})
   void refresh()
   return res.json({result:result.result})
  }catch{return res.sendStatus(409)}
 }
 return {session,access}
}
async function ready(ask=connector()){
 try{return (await ask('ready')).enabled===true}catch{return false}
}
async function onboard(id,email,resetToken,actor,ask=connector()){
 try{
  const proof=binding({id,email,resetToken},require('../config/jwtSecret'))
  const result=await ask('invite',{id:String(id),address:normalize(email),actor:String(actor),proof})
  return result.result==='invited'?'sales_invited':'sales_review'
 }catch{return 'sales_review'}
}
Object.assign(module.exports,{enter,routes,onboard,binding,sales,ready,confirmation})
