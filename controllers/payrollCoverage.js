// A reconciliation aid only. Employment overlap is not a decision to pay someone.
const {Op}=require('sequelize')
module.exports=m=>async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 const id=Number(req.params.id)
 if(req.user.role!=='admin')return res.sendStatus(403)
 if(!Number.isSafeInteger(id)||id<1)return res.sendStatus(400)
 try{
  const result=await m.sequelize.transaction({isolationLevel:'REPEATABLE READ'},async transaction=>{
   const period=await m.PayrollPeriod.findByPk(id,{attributes:['start_date','end_date'],transaction})
   if(!period)return null
   const periods=await m.EmploymentPeriod.findAll({attributes:['employeeId'],where:{voided:false,startDate:{[Op.lte]:period.end_date},
    [Op.or]:[{endDate:null},{endDate:{[Op.gte]:period.start_date}}]},raw:true,transaction})
   const rows=await m.EmployeePayroll.findAll({attributes:['employee_id'],where:{payroll_period_id:id},raw:true,transaction})
   const expected=new Set(periods.map(x=>x.employeeId)),included=new Set(rows.map(x=>x.employee_id))
   return {recorded:expected.size,included:included.size,missing:[...expected].filter(x=>!included.has(x)),
    unmatched:[...included].filter(x=>!expected.has(x)),duplicates:rows.length-included.size}
  })
  return result?res.json(result):res.sendStatus(404)
 }catch{return res.sendStatus(503)}
}
