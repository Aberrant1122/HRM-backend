const router=require('express').Router();
router.use((req,res,next)=>{res.setHeader('Cache-Control','private, no-store');next();});
router.use(require('../middleware/authMiddleware').isAdmin);
router.get('/',require('../controllers/payrollRecordReportController')(require('../models')));
router.get('/compensation',require('../controllers/compensationSummaryController')(require('../models')));
const statement=require('../controllers/payrollStatementController')(require('../models'));
router.get('/periods/:periodId',statement);
router.get('/periods/:periodId/payslips/:rowId',statement);
module.exports=router;
