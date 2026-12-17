const express = require('express');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const analyticsClient = require('../services/analyticsClient');
const { generateAndSendOtp } = require('../services/emailService');
const { getServerMetrics } = require('../middleware/metrics');
const {
  safeJsonParse,
  safeJsonStringify,
  logAudit,
  getPlatformSettings,
  DEFAULT_PERMISSIONS,
} = require('../utils/helpers');

const router = express.Router();

router.use(requireAuth, requireAdmin);

// A. Admin Overview
router.get('/overview', async (req, res) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [
      totalUsers,
      activeUsers,
      totalDatasets,
      totalQueries,
      failedQueries,
      aiAggregate,
      recentQueries,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: 'ACTIVE', lastActiveAt: { gte: sevenDaysAgo } } }),
      prisma.dataset.count(),
      prisma.queryHistory.count(),
      prisma.queryHistory.count({ where: { status: 'FAILED' } }),
      prisma.queryHistory.aggregate({
        _sum: { totalTokens: true, estimatedCostUsd: true },
        _avg: { executionTimeMs: true },
      }),
      prisma.queryHistory.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { createdAt: true, status: true, totalTokens: true, estimatedCostUsd: true, aiProvider: true },
      }),
    ]);

    const groqCalls = await prisma.queryHistory.count({
      where: { aiProvider: { contains: 'groq' } },
    });

    // Group recent queries by day for overview chart
    const dailyMap = new Map();
    for (const q of recentQueries) {
      const day = new Date(q.createdAt).toISOString().slice(0, 10);
      if (!dailyMap.has(day)) dailyMap.set(day, { date: day, queries: 0, failed: 0, tokens: 0 });
      const entry = dailyMap.get(day);
      entry.queries += 1;
      if (q.status === 'FAILED') entry.failed += 1;
      entry.tokens += q.totalTokens || 0;
    }
    const dailyActivity = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    return res.json({
      stats: {
        totalUsers,
        activeUsers,
        totalDatasets,
        totalQueries,
        failedQueries,
        groqCalls,
        geminiCalls: groqCalls,
        totalTokens: aiAggregate._sum.totalTokens || 0,
        estimatedCostUsd: Math.round((aiAggregate._sum.estimatedCostUsd || 0) * 10000) / 10000,
        avgExecutionTimeMs: Math.round(aiAggregate._avg.executionTimeMs || 0),
      },
      dailyActivity,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load admin overview', message: err.message });
  }
});

// B. User Management
router.get('/users', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const role = req.query.role ? String(req.query.role) : null;
    const status = req.query.status ? String(req.query.status) : null;

    const users = await prisma.user.findMany({
      where: {
        ...(role && role !== 'ALL' ? { role } : {}),
        ...(status && status !== 'ALL' ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerified: true,
        datasetQuota: true,
        dailyQueryQuota: true,
        lastActiveAt: true,
        createdAt: true,
        _count: {
          select: { datasets: true, queries: true, reports: true },
        },
      },
    });

    const filtered = search
      ? users.filter((u) => u.name.toLowerCase().includes(search) || u.email.toLowerCase().includes(search))
      : users;

    return res.json({ users: filtered });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load users', message: err.message });
  }
});

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(6).max(100),
  role: z.enum(['USER', 'ADMIN']).default('USER'),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  requireEmailOtp: z.boolean().optional().default(false),
  datasetQuota: z.number().int().min(0).max(1000).nullable().optional(),
  dailyQueryQuota: z.number().int().min(0).max(10000).nullable().optional(),
});

router.post('/users', async (req, res) => {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      const issueMsg = parsed.error.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; ');
      return res.status(400).json({ error: `Invalid user creation input (${issueMsg})`, details: parsed.error.flatten() });
    }
    const { name, email, password, role, status, requireEmailOtp, datasetQuota, dailyQueryQuota } = parsed.data;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ error: 'A user with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role,
        status,
        emailVerified: !requireEmailOtp,
        datasetQuota: datasetQuota && datasetQuota > 0 ? datasetQuota : null,
        dailyQueryQuota: dailyQueryQuota && dailyQueryQuota > 0 ? dailyQueryQuota : null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerified: true,
        datasetQuota: true,
        dailyQueryQuota: true,
        lastActiveAt: true,
        createdAt: true,
        _count: { select: { datasets: true, queries: true, reports: true } },
      },
    });

    let otpMeta = null;
    if (requireEmailOtp) {
      otpMeta = await generateAndSendOtp({
        userId: created.id,
        email: created.email,
        name: created.name,
        type: 'REGISTER_VERIFY',
      });
    }

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'ADMIN_USER_CREATE',
      resourceType: 'User',
      resourceId: created.id,
      details: { email: created.email, role: created.role, requireEmailOtp },
      ipAddress: req.ip,
    });

    return res.status(201).json({ user: created, otpMeta });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create user', message: err.message });
  }
});

const updateUserSchema = z.object({
  role: z.enum(['USER', 'ADMIN']).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  datasetQuota: z.number().int().min(0).max(1000).nullable().optional(),
  dailyQueryQuota: z.number().int().min(0).max(10000).nullable().optional(),
});

router.patch('/users/:id', async (req, res) => {
  try {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid user update payload' });
    }
    if (req.params.id === req.user.id && parsed.data.status === 'INACTIVE') {
      return res.status(400).json({ error: 'You cannot deactivate your own admin account' });
    }

    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: parsed.data,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerified: true,
        datasetQuota: true,
        dailyQueryQuota: true,
        lastActiveAt: true,
      },
    });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'ADMIN_USER_UPDATE',
      resourceType: 'User',
      resourceId: updated.id,
      details: parsed.data,
      ipAddress: req.ip,
    });

    return res.json({ user: updated });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update user', message: err.message });
  }
});

// C. Dataset Monitoring
router.get('/datasets', async (req, res) => {
  try {
    const datasets = await prisma.dataset.findMany({
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const totalStorageBytes = datasets.reduce((sum, d) => sum + (d.fileSizeBytes || 0), 0);
    const failedUploads = datasets.filter((d) => d.status === 'FAILED');
    const settings = await getPlatformSettings();

    return res.json({
      summary: {
        totalDatasets: datasets.length,
        totalStorageBytes,
        totalStorageMb: Math.round((totalStorageBytes / (1024 * 1024)) * 100) / 100,
        readyCount: datasets.filter((d) => d.status === 'READY').length,
        processingCount: datasets.filter((d) => d.status === 'PROCESSING').length,
        failedCount: failedUploads.length,
        defaultRetentionDays: settings.defaultRetentionDays,
      },
      datasets: datasets.map((d) => ({
        id: d.id,
        name: d.name,
        originalFileName: d.originalFileName,
        fileFormat: d.fileFormat,
        fileSizeBytes: d.fileSizeBytes,
        status: d.status,
        errorMessage: d.errorMessage,
        rowCount: d.rowCount,
        columnCount: d.columnCount,
        retentionDays: d.retentionDays,
        ownerName: d.user?.name,
        ownerEmail: d.user?.email,
        createdAt: d.createdAt,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to monitor datasets', message: err.message });
  }
});

router.delete('/datasets/:id', async (req, res) => {
  try {
    const ds = await prisma.dataset.findUnique({ where: { id: req.params.id } });
    if (!ds) return res.status(404).json({ error: 'Dataset not found' });
    if (ds.storagePath && fs.existsSync(ds.storagePath)) {
      fs.unlinkSync(ds.storagePath);
    }
    await prisma.dataset.delete({ where: { id: ds.id } });
    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'ADMIN_DATASET_DELETE',
      resourceType: 'Dataset',
      resourceId: ds.id,
      details: { name: ds.name },
      ipAddress: req.ip,
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete dataset', message: err.message });
  }
});

router.post('/datasets/retention-cleanup', async (req, res) => {
  try {
    const settings = await getPlatformSettings();
    const days = Number(req.body?.retentionDays || settings.defaultRetentionDays || 90);
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const expired = await prisma.dataset.findMany({
      where: { createdAt: { lt: cutoff } },
    });
    for (const ds of expired) {
      if (ds.storagePath && fs.existsSync(ds.storagePath)) {
        fs.unlinkSync(ds.storagePath);
      }
      await prisma.dataset.delete({ where: { id: ds.id } });
    }

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'ADMIN_RETENTION_CLEANUP',
      details: { retentionDays: days, deletedCount: expired.length },
      ipAddress: req.ip,
    });

    return res.json({ deletedCount: expired.length, retentionDays: days });
  } catch (err) {
    return res.status(500).json({ error: 'Retention cleanup failed', message: err.message });
  }
});

// D. AI Usage Monitoring
router.get('/ai-usage', async (req, res) => {
  try {
    const queries = await prisma.queryHistory.findMany({
      include: {
        user: { select: { name: true, email: true } },
        dataset: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });

    const groqQueries = queries.filter((q) => (q.aiProvider || '').includes('groq'));
    const failedQueries = queries.filter((q) => q.status === 'FAILED');
    const promptTokens = queries.reduce((s, q) => s + (q.promptTokens || 0), 0);
    const completionTokens = queries.reduce((s, q) => s + (q.completionTokens || 0), 0);
    const totalTokens = queries.reduce((s, q) => s + (q.totalTokens || 0), 0);
    const estimatedCostUsd = queries.reduce((s, q) => s + (q.estimatedCostUsd || 0), 0);
    const avgExecutionTimeMs = queries.length
      ? Math.round(queries.reduce((s, q) => s + (q.executionTimeMs || 0), 0) / queries.length)
      : 0;

    return res.json({
      summary: {
        totalRequests: queries.length,
        groqApiCalls: groqQueries.length,
        geminiApiCalls: groqQueries.length,
        localAnalyticsCalls: queries.length - groqQueries.length,
        failedRequests: failedQueries.length,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
        avgExecutionTimeMs,
        groqConfigured: Boolean((process.env.GROQ_API_KEY || '').trim()),
      },
      recentRequests: queries.slice(0, 30).map((q) => ({
        id: q.id,
        userEmail: q.user?.email,
        datasetName: q.dataset?.name,
        question: q.question,
        aiProvider: q.aiProvider,
        status: q.status,
        errorMessage: q.errorMessage,
        executionTimeMs: q.executionTimeMs,
        promptTokens: q.promptTokens,
        completionTokens: q.completionTokens,
        totalTokens: q.totalTokens,
        estimatedCostUsd: q.estimatedCostUsd,
        createdAt: q.createdAt,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load AI usage metrics', message: err.message });
  }
});

// E. System Monitoring
router.get('/system-health', async (req, res) => {
  try {
    const dbStart = Date.now();
    let dbHealthy = true;
    let dbError = null;
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (e) {
      dbHealthy = false;
      dbError = e.message;
    }
    const dbLatencyMs = Date.now() - dbStart;

    const [pythonHealth, errorLogs, fileFailures] = await Promise.all([
      analyticsClient.checkPythonHealth(),
      prisma.systemErrorLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.dataset.findMany({
        where: { status: 'FAILED' },
        include: { user: { select: { email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const serverMetrics = getServerMetrics();

    return res.json({
      backend: {
        status: 'HEALTHY',
        ...serverMetrics,
      },
      database: {
        status: dbHealthy ? 'CONNECTED' : 'ERROR',
        latencyMs: dbLatencyMs,
        provider: (process.env.DATABASE_URL || '').startsWith('mysql') ? 'MySQL' : 'SQLite (Dev)',
        error: dbError,
      },
      pythonAnalytics: {
        status: pythonHealth.healthy ? 'HEALTHY' : 'FALLBACK_MODE',
        latencyMs: pythonHealth.latencyMs,
        details: pythonHealth.details || null,
        error: pythonHealth.error || null,
      },
      errorLogs,
      fileProcessingFailures: fileFailures.map((f) => ({
        id: f.id,
        fileName: f.originalFileName,
        ownerEmail: f.user?.email,
        errorMessage: f.errorMessage,
        createdAt: f.createdAt,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load system health', message: err.message });
  }
});

// F. Security and Settings + Audit Logs
router.get('/settings', async (req, res) => {
  try {
    const settings = await getPlatformSettings();
    return res.json({ settings });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load settings', message: err.message });
  }
});

const updateSettingsSchema = z.object({
  maxFileSizeMb: z.number().int().min(1).max(1024).optional(),
  allowedFormats: z.string().min(3).optional(),
  defaultDatasetQuota: z.number().int().min(1).max(1000).optional(),
  defaultDailyQueryQuota: z.number().int().min(1).max(10000).optional(),
  defaultRetentionDays: z.number().int().min(1).max(3650).optional(),
  aiModelName: z.string().min(2).max(100).optional(),
  enableAiInsights: z.boolean().optional(),
  permissions: z.record(z.record(z.boolean())).optional(),
});

router.put('/settings', async (req, res) => {
  try {
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid settings payload', details: parsed.error.flatten() });
    }
    const { permissions, ...rest } = parsed.data;
    const data = {
      ...rest,
      ...(permissions ? { permissionsJson: safeJsonStringify(permissions, JSON.stringify(DEFAULT_PERMISSIONS)) } : {}),
    };

    const updated = await prisma.platformSetting.upsert({
      where: { id: 'global' },
      update: data,
      create: { id: 'global', ...data, permissionsJson: data.permissionsJson || JSON.stringify(DEFAULT_PERMISSIONS) },
    });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'ADMIN_SETTINGS_UPDATE',
      resourceType: 'PlatformSetting',
      resourceId: 'global',
      details: parsed.data,
      ipAddress: req.ip,
    });

    return res.json({
      settings: {
        ...updated,
        allowedFormatsList: updated.allowedFormats.split(',').map((s) => s.trim().toLowerCase()),
        permissions: safeJsonParse(updated.permissionsJson, DEFAULT_PERMISSIONS),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update settings', message: err.message });
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const action = req.query.action ? String(req.query.action) : null;
    const logs = await prisma.auditLog.findMany({
      where: action && action !== 'ALL' ? { action } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({
      logs: logs.map((l) => ({
        ...l,
        details: safeJsonParse(l.detailsJson, null),
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch audit logs', message: err.message });
  }
});

module.exports = router;
