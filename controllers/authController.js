const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { Sequelize } = require("sequelize");
const { User, UserInfo } = require("../models");
const { body, validationResult } = require("express-validator");
const nodemailer = require("nodemailer");

// Load environment variables
const JWT_SECRET_KEY = require("../config/jwtSecret");
const EMAIL_USER = process.env.EMAIL_USER || "";
const APP_URL = process.env.APP_URL || "http://localhost:3000";

const getAppUrl = (req) => {
  const envUrl =
    process.env.APP_URL ||
    process.env.FRONTEND_URL ||
    process.env.WEB_APP_URL ||
    APP_URL;
  if (envUrl) return String(envUrl).replace(/\/+$/, "");
  const origin = req.headers.origin;
  if (origin) return String(origin).replace(/\/+$/, "");
  const proto =
    req.headers["x-forwarded-proto"] ||
    (req.socket && req.socket.encrypted ? "https" : "http");
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (host) return `${proto}://${host}`;
  return "http://localhost:3000";
};

// Email transporter
const transporter = nodemailer.createTransport(require("../config/runtimeSafety").mailOptions());

// Middleware for validation rules
const validateInviteEmployee = [
  body("fullName").notEmpty().withMessage("Full name is required"),
  body("email").isEmail().withMessage("Valid email is required"),
  body("role").isIn(["employee", "manager", "client"]).withMessage("Invalid role"),
];

const validateLogin = [
  body("email").isEmail().withMessage("Valid email is required"),
  body("password").notEmpty().withMessage("Password is required"),
];

const validateSetPassword = [
  body("token").notEmpty().withMessage("Token is required"),
  body("newPassword")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters long"),
  body("confirmPassword")
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) {
        throw new Error("Passwords do not match");
      }
      return true;
    })
    .withMessage("Passwords do not match"),
];

const validateRegister = [
  body("fullName").trim().notEmpty().withMessage("Full name is required"),
  body("email").isEmail().withMessage("Valid email is required"),
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters long"),
  body("role")
    .optional()
    .isIn(["admin", "employee", "client", "manager"])
    .withMessage("Invalid role"),
];

async function createInvitedAccount(fields, transaction) {
  const {fullName, email, role, cnic, contactNumber} = fields;
  // Generate a random password reset token
  const resetToken = crypto.randomBytes(32).toString("hex");
  const resetTokenExpiry = Date.now() + 24 * 60 * 60 * 1000; // 24 hours

  // Create new user
  const tempPassword = crypto.randomBytes(8).toString("hex");
  const hashedPassword = await bcrypt.hash(tempPassword, 10);

  const newUser = await User.create(
    {
      fullName,
      email,
      password: hashedPassword,
      role,
      resetToken,
      resetTokenExpiry,
      status: "inactive",
    },
    { transaction }
  );

  // Create UserInfo for the new user
  await UserInfo.create(
    {
      userId: newUser.id,
      cnic: cnic || null,
      contactNumber: contactNumber,
      address: fields.address || null,
      department: fields.department || "development",
      probationEndDate: fields.probationEndDate
        ? new Date(fields.probationEndDate)
        : null,
      employmentStatus: fields.employmentStatus || "permanent",
      salary: fields.salary === "" ? null : fields.salary ?? null,
      position: fields.position || fields.designation || "Developer",
      team: fields.team || null,
      reportingManager: fields.reportingManager || null,
      dob: fields.dob ? new Date(fields.dob) : null,
      startDate: fields.startDate ? new Date(fields.startDate) : null,
    },
    { transaction }
  );

  return {newUser, resetToken};
}

async function sendInvitation(req, fields, resetToken) {
  const {role, email} = fields;
  const fullName = String(fields.fullName).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const baseUrl = getAppUrl(req);
  const resetUrl = `${baseUrl}/set-password?token=${resetToken}`;
  const receipt = await transporter.sendMail({
    to: email,
    subject: "Welcome to our HRM System - Account Invitation",
    html: `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #2563eb; padding: 25px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 24px;">Account Invitation</h1>
        </div>
        <div style="padding: 30px;">
          <p>Hello <strong>${fullName}</strong>,</p>
          <p>You have been officially invited to join our HRM system as a <strong>${role}</strong>.</p>
          <p>To get started and activate your account, please set your password by clicking the button below:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}" style="background-color: #2563eb; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block;">Set Your Password</a>
          </div>
          <p style="font-size: 0.9em; color: #666;"><strong>Note:</strong> This invitation link will expire in 24 hours.</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 25px 0;" />
          <p style="font-size: 0.9em;">Once your password is set, you can access your dashboard anytime at:</p>
          <p style="background-color: #f3f4f6; padding: 10px; border-radius: 4px; text-align: center;">
            <a href="${baseUrl}/" style="color: #2563eb; text-decoration: none; font-weight: 500;">Go to Portal</a>
          </p>
        </div>
        <div style="background-color: #f9fafb; padding: 15px; text-align: center; font-size: 0.8em; color: #9ca3af;">
          &copy; ${new Date().getFullYear()} HRM System. All rights reserved.
        </div>
      </div>
    `,
  });
  if (receipt?.rejected?.length || (Array.isArray(receipt?.accepted) && !receipt.accepted.length)) {
    throw new Error("Invitation was rejected");
  }
}

async function inviteReceipt(req, fields, userId, token, res, created) {
  let delivery = "accepted";
  try { await sendInvitation(req, fields, token); }
  catch { delivery = "failed"; }
  return res.status(created ? 201 : 200).json({
    userId, delivery, message: delivery === "accepted"
      ? "Invitation accepted by the mail service" : "Account saved. Invitation email failed."
  });
}

// A retry is bound to a recent unactivated invitation. Never re-enable a former employee.
async function resendInvitation(req, res) {
  const id = Number(req.params.id);
  if (req.user.role !== "admin" || !Number.isSafeInteger(id) || id < 1)
    return res.status(403).json({message:"Administrator and employee ID required"});
  try {
    const pending = await User.sequelize.transaction(async transaction => {
      const user = await User.scope("withSensitiveData").findByPk(id, { transaction, lock:transaction.LOCK.UPDATE });
      if (!user || user.status !== "inactive" || user.lastLogin || user.passwordChangedAt ||
          !user.resetToken || !user.resetTokenExpiry || +new Date(user.resetTokenExpiry) <= Date.now() ||
          !(+new Date(user.createdAt) > Date.now()-86400000) || user.role !== "employee") return null;
      const token = crypto.randomBytes(32).toString("hex");
      await user.update({resetToken:token,resetTokenExpiry:new Date(Date.now()+86400000)}, {transaction});
      return {fullName:user.fullName,email:user.email,role:user.role,token};
    });
    if (!pending) return res.status(409).json({message:"Review account status before issuing a new invitation."});
    return inviteReceipt(req, pending, id, pending.token, res, false);
  } catch { return res.status(503).json({message:"Invitation status unavailable"}); }
}

// Controller for inviting a new employee (Admin only)
const inviteEmployee = async (req, res) => {
  // Check if user is admin
  if (req.user.role !== "admin") {
    return res
      .status(403)
      .json({ message: "Only admins can invite employees" });
  }

  // Validate request
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { fullName, email, role, password, cnic, contactNumber } = req.body;

  const salesHire = req.body.salesAccess === true;
  if (salesHire && (role !== 'employee' || !require('../services/peopleAccess').sales(req.body.department))) {
    return res.status(400).json({message:"Sales access requires an employee in Sales or Business Development."});
  }
  if (salesHire && !await require('../services/peopleAccess').ready()) {
    return res.status(503).json({message:"Anka Sales setup is not available. No employee was created."});
  }
  const salary = req.body.salary;
  if (salary != null && salary !== "" && !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(salary)))
    return res.status(400).json({message:"Enter a non-negative amount with up to two decimal places."});
  // Start a transaction
  const transaction = await User.sequelize.transaction();

  try {
    // Check if user already exists
    const existingUser = await User.findOne({
      where: { email },
      transaction,
    });

    if (existingUser) {
      await transaction.rollback();
      return res
        .status(400)
        .json({ message: "User with this email already exists" });
    }

    const {newUser, resetToken} = await createInvitedAccount(req.body, transaction);
    // If we got here, commit the transaction
    await transaction.commit();

    if (salesHire) {
      const delivery = await require('../services/peopleAccess').onboard(newUser.id,email,resetToken,req.user.id);
      return res.status(201).json({userId:newUser.id,delivery,message:"HRM account saved. Check Sales activation status."});
    }
    return inviteReceipt(req, req.body, newUser.id, resetToken, res, true);
  } catch (error) {
    // Rollback the transaction in case of error
    if (transaction && transaction.finished !== "commit") {
      await transaction.rollback();
    }

    console.error("Error in inviteEmployee:", error);

    // Handle validation errors
    if (
      error.name === "SequelizeValidationError" ||
      error.name === "SequelizeUniqueConstraintError"
    ) {
      const errors = error.errors.map((err) => ({
        field: err.path,
        message: err.message,
        type: err.type,
        value: err.value,
      }));

      return res.status(400).json({
        message: "Validation Error",
        errors: errors,
      });
    }

    // For other types of errors
    return res.status(500).json({
      message: "Internal Server Error",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : "Something went wrong",
      ...(process.env.NODE_ENV === "development" && { stack: error.stack }),
    });
  }
};

// Controller for user login
const login = async (req, res) => {
  // Validate request
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { email, password } = req.body;

  try {
    // Find user by email with password included
    const user = await User.scope("withSensitiveData").findOne({
      where: { email },
    });

    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Check if password is set
    if (!user.password) {
      return res.status(401).json({
        message: "No password set. Please use the password reset function.",
      });
    }

    // Check if password is correct
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Check if account is active
    if (user.status !== "active") {
      return res.status(403).json({
        message: "Account is not active. Please contact an administrator.",
      });
    }

    // Generate JWT token
    const token = jwt.sign(
      {
        id: user.id,
        role: user.role,
        email: user.email,
        sessionVersion: user.sessionVersion,
      },
      JWT_SECRET_KEY,
      { expiresIn: "8h" }
    );

    // Update last login time
    user.lastLogin = new Date();
    await user.save();

    // Send token and user info (without sensitive data)
    const userData = user.get({ plain: true });
    delete userData.password;
    delete userData.resetToken;
    delete userData.resetTokenExpiry;

    res.json({
      token,
      user: userData,
      expiresIn: 28800, // 8 hours in seconds
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error during login" });
  }
};

// Middleware to check if user is authenticated
const { authenticate: isAuthenticated } = require("../middleware/authMiddleware");

// Middleware to check if user has admin role
const isAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res
      .status(403)
      .json({ message: "Access denied. Admin privileges required." });
  }
  next();
};

// Register a new user
const register = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { fullName, email, password, role = "employee" } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    // Create new user
    const user = await User.create({
      fullName,
      email,
      password,
      role,
      status: "active",
      emailVerified: true,
    });

    // Remove sensitive data before sending response
    const userJson = user.toJSON();
    delete userJson.password;
    delete userJson.resetToken;
    delete userJson.resetTokenExpiry;

    res.status(201).json({
      message: "User registered successfully",
      user: userJson,
    });
  } catch (error) {
    console.error("Registration error:", error);
    res
      .status(500)
      .json({ message: "Error registering user", error: error.message });
  }
};

const isEmployee = (req, res, next) => {
  if (req.user.role !== "employee") {
    return res
      .status(403)
      .json({ message: "Access denied. Employee privileges required." });
  }
  next();
};

const isClient = (req, res, next) => {
  if (req.user.role !== "client") {
    return res
      .status(403)
      .json({ message: "Access denied. Client privileges required." });
  }
  next();
};

// Controller for setting a new password
const setPassword = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { token, newPassword } = req.body;

    // Find user by reset token and check if it's not expired
    const user = await User.findOne({
      where: {
        resetToken: token,
        resetTokenExpiry: { [Sequelize.Op.gt]: Date.now() },
      },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired token" });
    }

    if (user.status === "inactive") {
      user.status = "active";
    }

    // Hash the new password before saving
    // const salt = await bcrypt.genSalt(10);
    user.password = newPassword;
    user.resetToken = null;
    user.resetTokenExpiry = null;
    await user.save();

    return res.status(200).json({ message: "Password updated successfully" });
  } catch (error) {
    console.error("Error setting password:", error);
    return res.status(500).json({ message: "Error setting password" });
  }
};

// Controller for requesting a password reset
const requestPasswordReset = async (req, res) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ where: { email } });
    if (!user) {
      // Don't reveal that the email doesn't exist for security
      return res.status(200).json({
        message:
          "If your email is registered, you will receive a password reset link",
      });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetTokenExpiry = Date.now() + 3600000; // 1 hour from now

    // Save token to user
    user.resetToken = resetToken;
    user.resetTokenExpiry = new Date(resetTokenExpiry);
    await user.save();

    // Send email with reset link
    const baseUrl = getAppUrl(req);
    const resetUrl = `${baseUrl}/set-password?token=${resetToken}`;

    await transporter.sendMail({
      from: `"HRM System" <${EMAIL_USER}>`,
      to: user.email,
      subject: "Password Reset Request",
      html: `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #2563eb; padding: 20px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 24px;">Password Reset Request</h1>
          </div>
          <div style="padding: 30px;">
            <p>Hello <strong>${user.fullName}</strong>,</p>
            <p>We received a request to reset the password for your account associated with this email address.</p>
            <p>Please click the button below to set a new password:</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" style="background-color: #2563eb; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block;">Reset Password</a>
            </div>
            <p style="font-size: 0.9em; color: #666;"><strong>Note:</strong> This link will expire in 1 hour for security purposes.</p>
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
            <p style="font-size: 0.85em; color: #666;">If you did not request a password reset, please ignore this email or contact support if you have concerns. No changes will be made to your account.</p>
          </div>
          <div style="background-color: #f9fafb; padding: 15px; text-align: center; font-size: 0.8em; color: #9ca3af;">
            &copy; ${new Date().getFullYear()} HRM System. All rights reserved.
          </div>
        </div>
      `,
    });

    res.status(200).json({ message: "Password reset link sent to your email" });
  } catch (error) {
    console.error("Error requesting password reset:", error);
    res.status(500).json({ message: "Error processing your request" });
  }
};

// Controller for validating invite token and returning user data
const validateInviteToken = async (req, res) => {
  try {
    const { token } = req.query;

    if (!token) {
      return res.status(400).json({ message: "Token is required" });
    }

    // Find user by reset token and check if it's not expired
    const user = await User.findOne({
      where: {
        resetToken: token,
        resetTokenExpiry: { [Sequelize.Op.gt]: Date.now() },
      },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired token" });
    }

    // Return user data needed for the set password form
    return res.status(200).json({
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      companyName: process.env.COMPANY_NAME || "HRM System", // You can add this to your .env or get from a company settings table
    });
  } catch (error) {
    console.error("Error validating invite token:", error);
    return res.status(500).json({ message: "Error validating token" });
  }
};

// Check if user is a project manager
const checkIsProjectManager = async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role?.toLowerCase?.() || req.user.role;
    if (userRole === 'hr') return res.json({ success: true, isProjectManager: false, role: userRole, managedProject: null });

    // If user already has manager or admin role, return true
    if (userRole === "manager" || userRole === "admin") {
      return res.status(200).json({
        success: true,
        isProjectManager: true,
        role: userRole,
      });
    }

    // Check if user is assigned as a manager to any project that is NOT completed or cancelled
    const { Project } = require("../models");
    const managedProject = await Project.findOne({
      where: {
        managerId: userId,
        isActive: true,
        status: {
          [Sequelize.Op.notIn]: ["completed", "cancelled"]
        }
      },
      attributes: ["id", "name"],
    });

    return res.status(200).json({
      success: true,
      isProjectManager: !!managedProject,
      role: userRole,
      managedProject: managedProject ? { id: managedProject.id, name: managedProject.name } : null,
    });
  } catch (error) {
    console.error("Error checking project manager status:", error);
    return res.status(500).json({
      success: false,
      message: "Error checking manager status",
      error: error.message,
    });
  }
};

module.exports = {
  createInvitedAccount,
  sendInvitation,
  inviteEmployee,
  resendInvitation,
  login,
  setPassword,
  requestPasswordReset,
  validateInviteToken,
  validateInviteEmployee,
  validateRegister,
  register,
  validateLogin,
  validateSetPassword,
  isAuthenticated,
  isAdmin,
  isEmployee,
  isClient,
  checkIsProjectManager,
  // For testing only
  _test: {
    transporter,
  },
};
