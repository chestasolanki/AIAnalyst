const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { requireAuth } = require('../middleware/auth');
const analyticsClient = require('../services/analyticsClient');
const {
  safeJsonParse,
  safeJsonStringify,
  logAudit,
  logSystemError,
  getPlatformSettings,
} = require('../utils/helpers');
const { createRetailSalesCsv, createSaasMetricsCsv, createHrPeopleAnalyticsCsv } = require('../utils/sampleDatasets');

const router = express.Router();
const UPLOAD_DIR = path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userDir = path.join(UPLOAD_DIR, req.user.id);
    fs.mkdirSync(userDir, { recursive: true });
    cb(null, userDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1 GB hard safety cap; dynamic platform limit checked below
});

function uploadSingleFile(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'File too large: exceeds maximum 1024 MB upload cap.',
        });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    if (err) return next(err);
    return next();
  });
}

function formatDatasetRecord(ds) {
  return {
    id: ds.id,
    userId: ds.userId,
    name: ds.name,
    originalFileName: ds.originalFileName,
    fileFormat: ds.fileFormat,
    fileSizeBytes: ds.fileSizeBytes,
    status: ds.status,
    errorMessage: ds.errorMessage,
    rowCount: ds.rowCount,
    columnCount: ds.columnCount,
    duplicateRowCount: ds.duplicateRowCount,
    missingCellCount: ds.missingCellCount,
    columns: safeJsonParse(ds.columnsJson, []),
    preview: safeJsonParse(ds.previewJson, []),
    insights: safeJsonParse(ds.insightsJson, null),
    retentionDays: ds.retentionDays,
    createdAt: ds.createdAt,
    updatedAt: ds.updatedAt,
  };
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const datasets = await prisma.dataset.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ datasets: datasets.map(formatDatasetRecord) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load datasets', message: err.message });
  }
});

router.post('/upload', requireAuth, uploadSingleFile, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a CSV or Excel file to upload' });
    }

    const settings = await getPlatformSettings();
    const ext = path.extname(req.file.originalname).replace('.', '').toLowerCase();

    if (!settings.allowedFormatsList.includes(ext)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        error: `Format ".${ext}" is not allowed. Allowed formats: ${settings.allowedFormatsList.join(', ')}`,
      });
    }

    const maxBytes = settings.maxFileSizeMb * 1024 * 1024;
    if (req.file.size > maxBytes) {
      fs.unlinkSync(req.file.path);
      return res.status(413).json({
        error: `File too large (${(req.file.size / (1024 * 1024)).toFixed(1)} MB). Current platform limit is ${settings.maxFileSizeMb} MB — an admin can raise it up to 1024 MB in Security & Settings.`,
      });
    }

    const userQuota = req.user.datasetQuota ?? settings.defaultDatasetQuota;
    const currentCount = await prisma.dataset.count({ where: { userId: req.user.id } });
    if (currentCount >= userQuota) {
      fs.unlinkSync(req.file.path);
      return res.status(403).json({
        error: `Dataset quota reached (${currentCount}/${userQuota}). Delete an existing dataset or request a quota increase.`,
      });
    }

    const displayName =
      (req.body.name && String(req.body.name).trim()) ||
      path.basename(req.file.originalname, path.extname(req.file.originalname));

    const created = await prisma.dataset.create({
      data: {
        userId: req.user.id,
        name: displayName,
        originalFileName: req.file.originalname,
        fileFormat: ext,
        fileSizeBytes: req.file.size,
        storagePath: req.file.path,
        status: 'PROCESSING',
        columnsJson: '[]',
        previewJson: '[]',
        retentionDays: settings.defaultRetentionDays,
      },
    });

    try {
      const profile = await analyticsClient.profileDataset(req.file.path, ext);
      const updated = await prisma.dataset.update({
        where: { id: created.id },
        data: {
          status: 'READY',
          rowCount: profile.rowCount || 0,
          columnCount: profile.columnCount || 0,
          duplicateRowCount: profile.duplicateRowCount || 0,
          missingCellCount: profile.missingCellCount || 0,
          columnsJson: safeJsonStringify(profile.columns || [], '[]'),
          previewJson: safeJsonStringify(profile.preview || [], '[]'),
        },
      });

      await logAudit({
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'DATASET_UPLOAD',
        resourceType: 'Dataset',
        resourceId: updated.id,
        details: { name: updated.name, rowCount: updated.rowCount, fileFormat: ext },
        ipAddress: req.ip,
      });

      return res.status(201).json({ dataset: formatDatasetRecord(updated) });
    } catch (procErr) {
      await prisma.dataset.update({
        where: { id: created.id },
        data: { status: 'FAILED', errorMessage: procErr.message },
      });
      await logSystemError({
        source: 'upload',
        severity: 'ERROR',
        message: `Dataset processing failed for ${req.file.originalname}: ${procErr.message}`,
        stack: procErr.stack,
        metadata: { datasetId: created.id, userId: req.user.id },
      });
      return res.status(422).json({ error: `Failed to process dataset: ${procErr.message}` });
    }
  } catch (err) {
    return res.status(500).json({ error: 'Upload failed', message: err.message });
  }
});

router.post('/sample', requireAuth, async (req, res) => {
  try {
    const sampleType = req.body?.sampleType || 'hr';
    const userDir = path.join(UPLOAD_DIR, req.user.id);
    fs.mkdirSync(userDir, { recursive: true });

    let fileName = 'hr_people_analytics_sample.csv';
    let displayName = 'HR People Analytics (30 Employees)';
    if (sampleType === 'saas') {
      fileName = 'saas_metrics_sample.csv';
      displayName = 'SaaS Subscription Metrics';
    } else if (sampleType === 'retail') {
      fileName = 'global_retail_sales_sample.csv';
      displayName = 'Global Retail Sales 2025-2026';
    }
    const destPath = path.join(userDir, `${Date.now()}-${fileName}`);

    if (sampleType === 'saas') createSaasMetricsCsv(destPath);
    else if (sampleType === 'retail') createRetailSalesCsv(destPath);
    else createHrPeopleAnalyticsCsv(destPath);

    const stat = fs.statSync(destPath);
    const profile = await analyticsClient.profileDataset(destPath, 'csv');
    const insights = await analyticsClient.generateInsights(destPath, 'csv');
    const settings = await getPlatformSettings();

    const ds = await prisma.dataset.create({
      data: {
        userId: req.user.id,
        name: displayName,
        originalFileName: fileName,
        fileFormat: 'csv',
        fileSizeBytes: stat.size,
        storagePath: destPath,
        status: 'READY',
        rowCount: profile.rowCount || 0,
        columnCount: profile.columnCount || 0,
        duplicateRowCount: profile.duplicateRowCount || 0,
        missingCellCount: profile.missingCellCount || 0,
        columnsJson: safeJsonStringify(profile.columns || [], '[]'),
        previewJson: safeJsonStringify(profile.preview || [], '[]'),
        insightsJson: safeJsonStringify(insights, null),
        retentionDays: settings.defaultRetentionDays,
      },
    });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'DATASET_SAMPLE_LOAD',
      resourceType: 'Dataset',
      resourceId: ds.id,
      details: { sampleType, name: ds.name },
      ipAddress: req.ip,
    });

    return res.status(201).json({ dataset: formatDatasetRecord(ds) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load sample dataset', message: err.message });
  }
});

router.get('/:id', requireAuth, async (req, res) => {
  try {
    const ds = await prisma.dataset.findFirst({
      where: { id: req.params.id, ...(req.user.role === 'ADMIN' ? {} : { userId: req.user.id }) },
    });
    if (!ds) return res.status(404).json({ error: 'Dataset not found' });
    return res.json({ dataset: formatDatasetRecord(ds) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch dataset', message: err.message });
  }
});

const renameSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

router.patch('/:id', requireAuth, async (req, res) => {
  try {
    const parsed = renameSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid dataset name' });
    }
    const existing = await prisma.dataset.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!existing) return res.status(404).json({ error: 'Dataset not found' });

    const updated = await prisma.dataset.update({
      where: { id: existing.id },
      data: { name: parsed.data.name },
    });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'DATASET_RENAME',
      resourceType: 'Dataset',
      resourceId: updated.id,
      details: { oldName: existing.name, newName: updated.name },
      ipAddress: req.ip,
    });

    return res.json({ dataset: formatDatasetRecord(updated) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to rename dataset', message: err.message });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const existing = await prisma.dataset.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!existing) return res.status(404).json({ error: 'Dataset not found' });

    if (existing.storagePath && fs.existsSync(existing.storagePath)) {
      fs.unlinkSync(existing.storagePath);
    }
    await prisma.dataset.delete({ where: { id: existing.id } });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'DATASET_DELETE',
      resourceType: 'Dataset',
      resourceId: existing.id,
      details: { name: existing.name },
      ipAddress: req.ip,
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete dataset', message: err.message });
  }
});

router.get('/:id/insights', requireAuth, async (req, res) => {
  try {
    const ds = await prisma.dataset.findFirst({
      where: { id: req.params.id, ...(req.user.role === 'ADMIN' ? {} : { userId: req.user.id }) },
    });
    if (!ds) return res.status(404).json({ error: 'Dataset not found' });

    const forceRefresh = req.query.refresh === 'true';
    if (ds.insightsJson && !forceRefresh) {
      return res.json({ insights: safeJsonParse(ds.insightsJson, {}), cached: true });
    }

    const insights = await analyticsClient.generateInsights(ds.storagePath, ds.fileFormat);
    await prisma.dataset.update({
      where: { id: ds.id },
      data: { insightsJson: safeJsonStringify(insights, '{}') },
    });

    return res.json({ insights, cached: false });
  } catch (err) {
    await logSystemError({
      source: 'analytics-service',
      message: `Insights generation error: ${err.message}`,
      stack: err.stack,
    });
    return res.status(500).json({ error: 'Failed to generate insights', message: err.message });
  }
});

const visualizeSchema = z.object({
  chartType: z.enum(['bar', 'line', 'pie', 'scatter', 'table', 'kpi']),
  xColumn: z.string().optional().nullable(),
  yColumn: z.string().optional().nullable(),
  agg: z.enum(['sum', 'avg', 'mean', 'count', 'min', 'max', 'median']).optional().default('sum'),
  dateBucket: z.enum(['day', 'week', 'month', 'quarter', 'year']).optional().default('month'),
  limit: z.number().int().min(1).max(200).optional().default(20),
  filterColumn: z.string().optional().nullable(),
  filterValue: z.string().optional().nullable(),
});

router.post('/:id/visualize', requireAuth, async (req, res) => {
  try {
    const ds = await prisma.dataset.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!ds) return res.status(404).json({ error: 'Dataset not found' });

    const parsed = visualizeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid visualization config', details: parsed.error.flatten() });
    }
    const cfg = parsed.data;
    const columns = safeJsonParse(ds.columnsJson, []);
    const filters =
      cfg.filterColumn && cfg.filterValue
        ? [{ column: cfg.filterColumn, operator: 'contains', value: cfg.filterValue }]
        : [];

    let plan;
    if (cfg.chartType === 'scatter') {
      plan = {
        operation: 'correlation',
        filters,
        xColumn: cfg.xColumn,
        yColumn: cfg.yColumn,
        limit: Math.max(cfg.limit, 100),
        chartType: 'scatter',
        title: `${cfg.yColumn || 'Y'} vs ${cfg.xColumn || 'X'}`,
      };
    } else if (cfg.chartType === 'line') {
      const xColMeta = columns.find((c) => c.name === cfg.xColumn);
      if (xColMeta?.inferredType === 'datetime') {
        plan = {
          operation: 'trend',
          filters,
          dateColumn: cfg.xColumn,
          timeBucket: cfg.dateBucket,
          metrics: cfg.yColumn ? [{ column: cfg.yColumn, agg: cfg.agg, alias: cfg.yColumn }] : [],
          limit: cfg.limit,
          chartType: 'line',
          title: `${cfg.yColumn || 'Count'} over ${cfg.xColumn}`,
        };
      } else {
        plan = {
          operation: 'aggregate',
          filters,
          groupBy: cfg.xColumn ? [cfg.xColumn] : [],
          metrics: cfg.yColumn ? [{ column: cfg.yColumn, agg: cfg.agg, alias: cfg.yColumn }] : [],
          limit: cfg.limit,
          chartType: 'line',
          title: `${cfg.agg.toUpperCase()} of ${cfg.yColumn || 'Records'} by ${cfg.xColumn || 'All'}`,
        };
      }
    } else if (cfg.chartType === 'table') {
      plan = {
        operation: cfg.xColumn ? 'aggregate' : 'filter_rows',
        filters,
        groupBy: cfg.xColumn ? [cfg.xColumn] : [],
        metrics: cfg.yColumn ? [{ column: cfg.yColumn, agg: cfg.agg, alias: cfg.yColumn }] : [],
        limit: cfg.limit,
        chartType: 'table',
        title: cfg.xColumn ? `${cfg.yColumn || 'Count'} by ${cfg.xColumn}` : 'Dataset Records',
      };
    } else if (cfg.chartType === 'kpi') {
      plan = {
        operation: 'aggregate',
        filters,
        groupBy: [],
        metrics: cfg.yColumn
          ? [
              { column: cfg.yColumn, agg: 'sum', alias: `sum_${cfg.yColumn}` },
              { column: cfg.yColumn, agg: 'avg', alias: `avg_${cfg.yColumn}` },
              { column: cfg.yColumn, agg: 'min', alias: `min_${cfg.yColumn}` },
              { column: cfg.yColumn, agg: 'max', alias: `max_${cfg.yColumn}` },
            ]
          : [],
        chartType: 'kpi',
        title: `${cfg.yColumn || 'Dataset'} KPI Summary`,
      };
    } else {
      plan = {
        operation: 'aggregate',
        filters,
        groupBy: cfg.xColumn ? [cfg.xColumn] : [],
        metrics: cfg.yColumn ? [{ column: cfg.yColumn, agg: cfg.agg, alias: cfg.yColumn }] : [],
        limit: cfg.limit,
        chartType: cfg.chartType,
        title: `${cfg.agg.toUpperCase()} of ${cfg.yColumn || 'Records'} by ${cfg.xColumn || 'All'}`,
      };
    }

    const result = await analyticsClient.executePlan(ds.storagePath, ds.fileFormat, plan);
    return res.json({
      plan,
      result,
      chartConfig: {
        ...result.chartSuggestion,
        chartType: cfg.chartType,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Visualization execution failed', message: err.message });
  }
});

module.exports = router;
