const crypto = require('crypto');
const { Resend } = require('resend');
const prisma = require('../config/prisma');
const { logSystemError } = require('../utils/helpers');

const OTP_EXPIRY_MINUTES = 10;
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(otp) {
  return crypto.createHash('sha256').update(String(otp).trim()).digest('hex');
}

function buildOtpEmailContent({ name, otp, type }) {
  const isReset = type === 'PASSWORD_RESET';
  const subject = isReset
    ? 'Ask Your Data – AI Analytics — Password Reset Code'
    : 'Ask Your Data – AI Analytics — Confirm Your Registration';
  const headline = isReset ? 'Reset your password' : 'Verify your email address';
  const intro = isReset
    ? `Hi ${name || 'there'}, we received a request to reset your Ask Your Data – AI Analytics password.`
    : `Hi ${name || 'there'}, welcome to Ask Your Data – AI Analytics! Enter the confirmation code below to activate your account.`;

  const html = `
    <div style="font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <h2 style="margin: 0 0 12px; color: #4f46e5;">Ask Your Data – AI Analytics</h2>
      <h3 style="margin: 0 0 10px;">${headline}</h3>
      <p style="margin: 0 0 18px; color: #475569; line-height: 1.5;">${intro}</p>
      <div style="background: #f1f5f9; border-radius: 10px; padding: 18px; text-align: center; margin: 20px 0;">
        <span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #1e293b;">${otp}</span>
      </div>
      <p style="margin: 0; font-size: 13px; color: #64748b;">
        This code expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, you can safely ignore this email.
      </p>
    </div>
  `;

  const text = `${headline}\n\n${intro}\n\nYour 6-digit OTP code: ${otp}\n\nThis code expires in ${OTP_EXPIRY_MINUTES} minutes.`;
  return { subject, html, text };
}

async function sendEmailViaResend({ to, subject, html, text }) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim().replace(/^["']+|["']+$/g, '');
  const rawFrom = (process.env.RESEND_FROM_EMAIL || '').trim().replace(/^["']+|["']+$/g, '');
  const fallbackFrom = 'Ask Your Data <onboarding@resend.dev>';
  const configuredFrom = rawFrom || fallbackFrom;

  if (!apiKey) {
    console.log(`[Resend Dev Fallback] To: ${to} | Subject: ${subject}\n${text}`);
    return { delivery: 'console-dev', id: null };
  }

  const resend = new Resend(apiKey);
  let result = await resend.emails.send({
    from: configuredFrom,
    to: [to],
    subject,
    html,
    text,
  });

  // If custom domain isn't verified or `from` format is invalid (e.g. accidental quotes), retry with Resend's onboarding sender
  if (
    result.error &&
    /domain is not verified|invalid.*from/i.test(result.error.message || '') &&
    configuredFrom !== fallbackFrom
  ) {
    await logSystemError({
      source: 'resend',
      severity: 'WARN',
      message: `Sender "${configuredFrom}" rejected by Resend; retrying with "${fallbackFrom}". (${result.error.message})`,
    });
    result = await resend.emails.send({
      from: fallbackFrom,
      to: [to],
      subject,
      html,
      text,
    });
  }

  if (result.error) {
    await logSystemError({
      source: 'resend',
      severity: 'ERROR',
      message: `Resend email delivery failed for ${to}: ${result.error.message || JSON.stringify(result.error)}`,
    });
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[Resend Error Dev Fallback] To: ${to} | Reason: ${result.error.message}\n${text}`);
      return { delivery: 'console-dev-fallback', id: null, warning: result.error.message };
    }
    throw new Error(result.error.message || 'Failed to send verification email via Resend');
  }

  return { delivery: 'resend', id: result.data?.id || null };
}

async function generateAndSendOtp({ userId, email, name, type }) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const otp = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashOtp(otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  // Invalidate any prior active OTPs of the same type for this user
  await prisma.otpCode.updateMany({
    where: { userId, type, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  await prisma.otpCode.create({
    data: {
      userId,
      email: normalizedEmail,
      type,
      codeHash,
      expiresAt,
    },
  });

  const { subject, html, text } = buildOtpEmailContent({ name, otp, type });
  const sendResult = await sendEmailViaResend({ to: normalizedEmail, subject, html, text });

  return {
    delivery: sendResult.delivery,
    emailId: sendResult.id,
    expiresInMinutes: OTP_EXPIRY_MINUTES,
    ...(sendResult.warning ? { warning: sendResult.warning } : {}),
    ...(sendResult.delivery !== 'resend' && process.env.NODE_ENV !== 'production' ? { devOtp: otp } : {}),
  };
}

async function verifyOtp({ email, type, otp }) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const record = await prisma.otpCode.findFirst({
    where: {
      email: normalizedEmail,
      type,
      consumedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!record) {
    return { valid: false, error: 'No active OTP found. Please request a new code.' };
  }
  if (new Date() > record.expiresAt) {
    await prisma.otpCode.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
    return { valid: false, error: 'OTP code has expired. Please request a new code.' };
  }
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await prisma.otpCode.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
    return { valid: false, error: 'Too many invalid attempts. Please request a new OTP code.' };
  }

  const incomingHash = Buffer.from(hashOtp(otp), 'hex');
  const storedHash = Buffer.from(record.codeHash, 'hex');
  const isMatch = incomingHash.length === storedHash.length && crypto.timingSafeEqual(incomingHash, storedHash);

  if (!isMatch) {
    await prisma.otpCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    return { valid: false, error: 'Invalid OTP verification code.' };
  }

  await prisma.otpCode.update({
    where: { id: record.id },
    data: { consumedAt: new Date() },
  });

  return { valid: true, record };
}

module.exports = {
  generateAndSendOtp,
  verifyOtp,
  sendEmailViaResend,
};
