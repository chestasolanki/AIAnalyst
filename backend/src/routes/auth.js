const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { JWT_SECRET, requireAuth } = require('../middleware/auth');
const { logAudit } = require('../utils/helpers');
const { generateAndSendOtp, verifyOtp } = require('../services/emailService');

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(6).max(100),
});

const verifyRegistrationSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const resendOtpSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  type: z.enum(['REGISTER_VERIFY', 'PASSWORD_RESET']).default('REGISTER_VERIFY'),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  newPassword: z.string().min(6).max(100),
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
  portal: z.enum(['USER', 'ADMIN']).optional(),
});

// Step 1 of Registration: create/update unverified account & send 6-digit OTP via Resend
router.post('/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid registration input', details: parsed.error.flatten() });
    }
    const { name, email, password } = parsed.data;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.emailVerified) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: { name, passwordHash, emailVerified: false },
        })
      : await prisma.user.create({
          data: {
            name,
            email,
            passwordHash,
            role: 'USER',
            status: 'ACTIVE',
            emailVerified: false,
          },
        });

    const otpMeta = await generateAndSendOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      type: 'REGISTER_VERIFY',
    });

    await logAudit({
      userId: user.id,
      actorEmail: user.email,
      action: 'USER_REGISTER_OTP_SENT',
      resourceType: 'User',
      resourceId: user.id,
      details: { delivery: otpMeta.delivery },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      requiresOtp: true,
      email: user.email,
      message: 'Confirmation OTP sent to your email. Enter the 6-digit code to complete registration.',
      ...otpMeta,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Registration failed', message: err.message });
  }
});

// Step 2 of Registration: verify OTP & sign in
router.post('/verify-registration-otp', async (req, res) => {
  try {
    const parsed = verifyRegistrationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid email and 6-digit OTP code' });
    }
    const { email, otp } = parsed.data;

    const check = await verifyOtp({ email, type: 'REGISTER_VERIFY', otp });
    if (!check.valid) {
      return res.status(400).json({ error: check.error });
    }

    const user = await prisma.user.update({
      where: { email },
      data: { emailVerified: true, lastActiveAt: new Date() },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerified: true,
        datasetQuota: true,
        dailyQueryQuota: true,
      },
    });

    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    });

    await logAudit({
      userId: user.id,
      actorEmail: user.email,
      action: 'USER_EMAIL_VERIFIED',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: req.ip,
    });

    return res.json({ token, user });
  } catch (err) {
    return res.status(500).json({ error: 'OTP verification failed', message: err.message });
  }
});

router.post('/resend-otp', async (req, res) => {
  try {
    const parsed = resendOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email and OTP type required' });
    }
    const { email, type } = parsed.data;
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.json({ message: 'If an account exists for that email, a fresh OTP has been sent.' });
    }
    if (type === 'REGISTER_VERIFY' && user.emailVerified) {
      return res.status(400).json({ error: 'This email is already verified. Please sign in.' });
    }

    const otpMeta = await generateAndSendOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      type,
    });

    return res.json({
      message: 'A new 6-digit OTP code has been sent to your email.',
      ...otpMeta,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to resend OTP', message: err.message });
  }
});

// Forgot password Step 1: send OTP via Resend
router.post('/forgot-password', async (req, res) => {
  try {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    const { email } = parsed.data;
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.json({
        message: 'If an account exists for that email, a 6-digit password reset OTP has been sent.',
      });
    }

    const otpMeta = await generateAndSendOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      type: 'PASSWORD_RESET',
    });

    await logAudit({
      userId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_RESET_OTP_SENT',
      resourceType: 'User',
      resourceId: user.id,
      details: { delivery: otpMeta.delivery },
      ipAddress: req.ip,
    });

    return res.json({
      message: 'If an account exists for that email, a 6-digit password reset OTP has been sent.',
      ...otpMeta,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to initiate password reset', message: err.message });
  }
});

// Forgot password Step 2: verify OTP & set new password
router.post('/reset-password', async (req, res) => {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email, 6-digit OTP, and password (min 6 chars) required' });
    }
    const { email, otp, newPassword } = parsed.data;

    const check = await verifyOtp({ email, type: 'PASSWORD_RESET', otp });
    if (!check.valid) {
      return res.status(400).json({ error: check.error });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const user = await prisma.user.update({
      where: { email },
      data: { passwordHash, emailVerified: true },
    });

    await logAudit({
      userId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: req.ip,
    });

    return res.json({ message: 'Password reset successful. You can now sign in with your new password.' });
  } catch (err) {
    return res.status(500).json({ error: 'Password reset failed', message: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid login credentials format' });
    }
    const { email, password, portal } = parsed.data;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (user.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is deactivated. Please contact an administrator.' });
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (portal === 'ADMIN' && user.role !== 'ADMIN') {
      return res.status(403).json({
        error: 'This account does not have Admin privileges. Please use "Sign In as User".',
      });
    }
    if (!user.emailVerified) {
      return res.status(403).json({
        error: 'Email verification required. Please enter the 6-digit OTP sent to your email.',
        requiresVerification: true,
        email: user.email,
      });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastActiveAt: new Date() },
    });

    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    });

    await logAudit({
      userId: user.id,
      actorEmail: user.email,
      action: 'USER_LOGIN',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: req.ip,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        emailVerified: user.emailVerified,
        datasetQuota: user.datasetQuota,
        dailyQueryQuota: user.dailyQueryQuota,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Login failed', message: err.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  return res.json({ user: req.user });
});

module.exports = router;
