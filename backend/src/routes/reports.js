const express = require('express');
const PDFDocument = require('pdfkit');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { requireAuth } = require('../middleware/auth');
const { safeJsonParse, safeJsonStringify, logAudit } = require('../utils/helpers');

const router = express.Router();

function rowsToCsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 'No data\n';
  const headers = Object.keys(rows[0]);
  const escape = (val) => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escape).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escape(row[h])).join(','));
  }
  return lines.join('\n');
}

function formatReport(r) {
  return {
    id: r.id,
    datasetId: r.datasetId,
    datasetName: r.dataset?.name,
    queryHistoryId: r.queryHistoryId,
    title: r.title,
    description: r.description,
    reportType: r.reportType,
    chartConfig: safeJsonParse(r.chartConfigJson, null),
    content: safeJsonParse(r.contentJson, {}),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const reports = await prisma.savedReport.findMany({
      where: { userId: req.user.id },
      include: { dataset: { select: { name: true, rowCount: true, columnCount: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ reports: reports.map(formatReport) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load reports', message: err.message });
  }
});

const createReportSchema = z.object({
  datasetId: z.string().min(1),
  queryHistoryId: z.string().optional().nullable(),
  title: z.string().trim().min(2).max(150),
  description: z.string().max(500).optional().nullable(),
  reportType: z.enum(['VISUALIZATION', 'ANALYSIS_REPORT']).default('ANALYSIS_REPORT'),
  chartConfig: z.any().optional().nullable(),
  content: z.any().optional(),
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid report payload', details: parsed.error.flatten() });
    }
    const { datasetId, queryHistoryId, title, description, reportType, chartConfig, content } = parsed.data;
    const ds = await prisma.dataset.findFirst({ where: { id: datasetId, userId: req.user.id } });
    if (!ds) return res.status(404).json({ error: 'Dataset not found' });

    const created = await prisma.savedReport.create({
      data: {
        userId: req.user.id,
        datasetId,
        queryHistoryId: queryHistoryId || null,
        title,
        description: description || null,
        reportType,
        chartConfigJson: chartConfig ? safeJsonStringify(chartConfig, 'null') : null,
        contentJson: safeJsonStringify(content || {}, '{}'),
      },
      include: { dataset: { select: { name: true } } },
    });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'REPORT_SAVE',
      resourceType: 'SavedReport',
      resourceId: created.id,
      details: { title, reportType },
      ipAddress: req.ip,
    });

    return res.status(201).json({ report: formatReport(created) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to save report', message: err.message });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const existing = await prisma.savedReport.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!existing) return res.status(404).json({ error: 'Report not found' });
    await prisma.savedReport.delete({ where: { id: existing.id } });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete report', message: err.message });
  }
});

router.get('/:id/export/csv', requireAuth, async (req, res) => {
  try {
    const report = await prisma.savedReport.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!report) return res.status(404).json({ error: 'Report not found' });
    const content = safeJsonParse(report.contentJson, {});
    const rows = content.rows || content.resultRows || [];
    const csv = rowsToCsv(rows);
    const filename = `${report.title.replace(/[^a-z0-9_-]+/gi, '_')}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csv);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to export CSV', message: err.message });
  }
});

router.get('/history/:queryId/export/csv', requireAuth, async (req, res) => {
  try {
    const q = await prisma.queryHistory.findFirst({
      where: { id: req.params.queryId, userId: req.user.id },
    });
    if (!q) return res.status(404).json({ error: 'Query record not found' });
    const rows = safeJsonParse(q.resultRowsJson, []);
    const csv = rowsToCsv(rows);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="query_result_${q.id.slice(0, 8)}.csv"`);
    return res.send(csv);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to export query CSV', message: err.message });
  }
});

router.get('/:id/export/pdf', requireAuth, async (req, res) => {
  try {
    const report = await prisma.savedReport.findFirst({
      where: { id: req.params.id, userId: req.user.id },
      include: { dataset: { select: { name: true, rowCount: true, columnCount: true } } },
    });
    if (!report) return res.status(404).json({ error: 'Report not found' });

    const content = safeJsonParse(report.contentJson, {});
    const chartCfg = safeJsonParse(report.chartConfigJson, null);
    const rows = content.rows || content.resultRows || [];

    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const filename = `${report.title.replace(/[^a-z0-9_-]+/gi, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    doc.pipe(res);

    doc.fontSize(20).fillColor('#1e293b').text('Ask Your Data – AI Analytics Report');
    doc.moveDown(0.4);
    doc.fontSize(14).fillColor('#334155').text(report.title);
    doc.fontSize(10).fillColor('#64748b').text(
      `Dataset: ${report.dataset?.name || 'Dataset'} | Type: ${report.reportType} | Generated: ${new Date(report.createdAt).toLocaleString()}`
    );
    doc.moveDown(0.8);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.8);

    if (report.description) {
      doc.fontSize(11).fillColor('#0f172a').text('Overview', { underline: true });
      doc.moveDown(0.25);
      doc.fontSize(10).fillColor('#334155').text(report.description);
      doc.moveDown(0.8);
    }

    if (content.question) {
      doc.fontSize(11).fillColor('#0f172a').text('Natural Language Question', { underline: true });
      doc.moveDown(0.25);
      doc.fontSize(10).fillColor('#1e40af').text(`"${content.question}"`);
      doc.moveDown(0.8);
    }

    if (content.answerText) {
      doc.fontSize(11).fillColor('#0f172a').text('Analytical Answer', { underline: true });
      doc.moveDown(0.25);
      doc.fontSize(10).fillColor('#1e293b').text(content.answerText);
      doc.moveDown(0.8);
    }

    if (content.numericSummary && Object.keys(content.numericSummary).length) {
      doc.fontSize(11).fillColor('#0f172a').text('Key Computed Metrics', { underline: true });
      doc.moveDown(0.25);
      for (const [k, v] of Object.entries(content.numericSummary)) {
        doc.fontSize(9.5).fillColor('#334155').text(`• ${k}: ${v}`);
      }
      doc.moveDown(0.8);
    }

    if (chartCfg) {
      doc.fontSize(10).fillColor('#475569').text(
        `Visualization Configuration: ${String(chartCfg.chartType || 'bar').toUpperCase()} chart (${chartCfg.xKey || ''} vs ${(chartCfg.yKeys || []).join(', ')})`
      );
      doc.moveDown(0.6);
    }

    if (rows.length > 0) {
      doc.fontSize(11).fillColor('#0f172a').text(`Result Data Preview (${Math.min(rows.length, 25)} of ${rows.length} rows)`, { underline: true });
      doc.moveDown(0.35);
      const headers = Object.keys(rows[0]).slice(0, 6);
      doc.fontSize(9).fillColor('#0f172a').text(headers.join('  |  '));
      doc.moveDown(0.2);
      rows.slice(0, 25).forEach((row) => {
        const line = headers.map((h) => String(row[h] ?? '')).join('  |  ');
        doc.fontSize(8.5).fillColor('#334155').text(line.slice(0, 110));
      });
    }

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'REPORT_EXPORT_PDF',
      resourceType: 'SavedReport',
      resourceId: report.id,
      ipAddress: req.ip,
    });

    doc.end();
  } catch (err) {
    return res.status(500).json({ error: 'Failed to export PDF', message: err.message });
  }
});

module.exports = router;
