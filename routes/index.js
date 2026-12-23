const express = require("express");
const authRoutes = require("./authRoutes");
const employeeRoutes = require("./employeeRoutes");
const attendanceRoutes = require("./attendanceRoutes");
const taskRoutes = require("./taskRoutes");
const projectRoutes = require("./projectRoutes");
const notificationRoutes = require("./notificationRoutes");
const clientRoutes = require("./clientRoutes");
const departmentRoutes = require("./departmentRoutes");
const leaveRoutes = require("./leaveRoutes");
const payrollRoutes = require("./payrollRoutes");
const projectCommunicationRoutes = require("./projectCommunicationRoutes");
const dashboardRoutes = require("./dashboardRoutes");

const { authenticate } = require("../middleware/authMiddleware");

const router = express.Router();

// Public routes
router.use("/auth", authRoutes);

// Protected routes (require valid JWT)
const people = require('../services/peopleBridge').bridge(require('../models'));
const staffAccess = require('../services/peopleAccess').routes(require('../models'),people.sync);
router.post('/people/session',staffAccess.session);
router.use(authenticate);
router.get('/people/access/:id',staffAccess.access);
router.post('/people/access/:id',staffAccess.access);
router.get('/people/my-day', people.mine);
router.post('/people/link',people.pair);
router.startPeopleSync=people.start;
router.use(require('../middleware/hrDomainScope'));
router.use('/employee-documents', require('./employeeDocumentRoutes'));
router.use('/employment-records', require('./employmentRecordRoutes'));

router.use("/employee", employeeRoutes);
router.use("/attendance", attendanceRoutes);
router.use("/tasks", taskRoutes);
router.use("/projects", projectRoutes);
router.use("/notifications", notificationRoutes);
router.use("/clients", clientRoutes);
router.use("/departments", departmentRoutes);
router.use("/leaves", leaveRoutes);
router.use("/payroll-access", require("../controllers/payrollAccessRoutes")(require("../models")));
router.use("/payroll", payrollRoutes);
router.use("/project-communications", projectCommunicationRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/training", require('./trainingRoutes'));
router.use("/policies", require('./policyRoutes'));
router.use("/record-reports", require('./recordReportRoutes'));
router.use("/onboarding-record-report", require('./onboardingReportRoutes'));
router.use("/offboarding-record-report", require('./offboardingReportRoutes'));
router.use("/leave-request-report", require('./leaveRequestReportRoutes'));
router.use('/leave-utilization-report', require('./leaveUtilizationReportRoutes'));
router.use('/performance-results',require('./performanceResultReportRoutes'));
router.use("/first-recorded-joiners", require('./firstRecordedJoinersRoutes'));
router.use("/recorded-birthdays", require('./recordedBirthdaysRoutes'));
router.use("/department-workforce", require('./departmentWorkforceRoutes'));
router.use("/payroll-record-report", require('./payrollRecordReportRoutes'));
router.use("/approved-leave-calendar", require('./approvedLeaveCalendarRoutes'));
router.use("/population-review", require('./legacyPopulationRoutes'));
router.use("/hr-tasks", require('./hrTaskRoutes'));
router.use("/hr-letters", require('./hrLetterRoutes'));
router.use("/performance", require('./performanceRoutes'));
router.use("/improvement-plans", require('./improvementPlanRoutes'));
router.use("/performance-targets", require('./performanceTargetRoutes'));
router.use("/recorded-headcount", require('./recordedHeadcountRoutes'));
router.use("/offboarding", require('./offboardingRoutes'));
router.use("/onboarding", require('./onboardingRoutes'));
router.use("/probation", require('./probationRoutes'));
router.use('/probation-feedback',require('./probationFeedbackRoutes'));
router.use('/probation-decisions',require('./probationDecisionRoutes'));
router.use('/probation-reminders',require('./probationReminderRoutes'));
router.use("/organization", require('./organizationRoutes'));
router.use("/designations", require('./designationRoutes'));

router.use('/employee-recommendations', require('./employeeRecommendationRoutes'));
router.use('/employee-performance-actions', require('./employeePerformanceActionRoutes'));
router.use('/recorded-probation-coverage', require('./recordedProbationCoverageRoutes'));
router.use('/recorded-notice-coverage', require('./recordedNoticeCoverageRoutes'));
router.use('/recorded-leave-coverage', require('./recordedLeaveCoverageRoutes'));
router.use('/leave-category-drafts', require('./leaveCategoryDraftRoutes'));
module.exports = router;


