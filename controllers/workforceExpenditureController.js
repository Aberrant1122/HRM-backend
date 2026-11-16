const {QueryTypes}=require("sequelize");
const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&x>="1000-01-01"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
module.exports=({sequelize,User})=>async(req,res)=>{
 try{
  const {from,to,before}=req.query;
  if(!date(from)||!date(to)||from>to||before!==undefined&&(typeof before!=="string"||!/^[1-9]\d*$/.test(before)||!Number.isSafeInteger(Number(before))))return res.status(400).json({message:"Choose a valid inclusive period-end date range and cursor"});
  const data=await sequelize.transaction({isolationLevel:"REPEATABLE READ"},async transaction=>{
   const actor=await User.findByPk(req.user.id,{attributes:["role","status","sessionVersion"],transaction,lock:transaction.LOCK.UPDATE});
   if(!actor||actor.status!=="active"||actor.role!=="admin"||Number(actor.sessionVersion)!==Number(req.user.sessionVersion??0))throw Object.assign(Error("Current administrator access required"),{code:403});
   const options={type:QueryTypes.SELECT,transaction,replacements:{from,to,before:Number(before)||2147483648}};
   const source=" FROM payroll_periods p JOIN employee_payrolls e ON e.payroll_period_id=p.id JOIN users u ON u.id=e.employee_id WHERE p.end_date BETWEEN :from AND :to";
   const sums="COUNT(*) AS payrollRows,COUNT(DISTINCT p.id) AS periods,CAST(SUM(e.gross_salary) AS CHAR) gross,CAST(SUM(e.total_deductions) AS CHAR) deductions,CAST(SUM(e.net_salary) AS CHAR) net";
   const [summary]=await sequelize.query("SELECT COUNT(DISTINCT e.employee_id) AS employees,"+sums+source+" AND e.status='paid'",options);
   const [coverage]=await sequelize.query("SELECT COUNT(*) AS notMarkedPaid"+source+" AND e.status<>'paid'",options);
   const rows=await sequelize.query("SELECT e.employee_id AS employeeId,u.fullName,"+sums+source+" AND e.status='paid' AND e.employee_id < :before GROUP BY e.employee_id,u.fullName ORDER BY e.employee_id DESC LIMIT 26",options);
   return {from,to,summary:{...summary,...coverage},rows:rows.slice(0,25),hasMore:rows.length>25};
  });res.json(data);
 }catch(e){res.status(e.code===403?403:500).json({message:e.code===403?e.message:"Payroll expenditure unavailable"});}
};
