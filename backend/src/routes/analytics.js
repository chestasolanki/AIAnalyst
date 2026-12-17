const express = require('express');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { requireAuth } = require('../middleware/auth');
const analyticsClient = require('../services/analyticsClient');
const llmService = require('../services/llmService');
const {
  safeJsonParse,
  safeJsonStringify,
  logAudit,
  logSystemError,
  getPlatformSettings,
} = require('../utils/helpers');

const router = express.Router();

function formatQueryRecord(q) {
  return {
    id: q.id,
    datasetId: q.datasetId,
    datasetName: q.dataset?.name || undefined,
    conversationId: q.conversationId,
    question: q.question,
    interpretedIntent: q.interpretedIntent,
    generatedPlan: safeJsonParse(q.generatedPlanJson, null),
    answerText: q.answerText,
    numericSummary: safeJsonParse(q.numericSummaryJson, {}),
    resultRows: safeJsonParse(q.resultRowsJson, []),
    chartConfig: safeJsonParse(q.chartConfigJson, null),
    insights: safeJsonParse(q.insightsJson, {}),
    status: q.status,
    errorMessage: q.errorMessage,
    executionTimeMs: q.executionTimeMs,
    aiProvider: q.aiProvider,
    totalTokens: q.totalTokens,
    estimatedCostUsd: q.estimatedCostUsd,
    createdAt: q.createdAt,
  };
}

router.get('/overview', requireAuth, async (req, res) => {
  try {
    const [totalDatasets, totalQueries, savedReports, recentQueries, recentDatasets] = await Promise.all([
      prisma.dataset.count({ where: { userId: req.user.id } }),
      prisma.queryHistory.count({ where: { userId: req.user.id } }),
      prisma.savedReport.count({ where: { userId: req.user.id } }),
      prisma.queryHistory.findMany({
        where: { userId: req.user.id },
        include: { dataset: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.dataset.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          name: true,
          fileFormat: true,
          rowCount: true,
          columnCount: true,
          status: true,
          createdAt: true,
        },
      }),
    ]);

    return res.json({
      stats: {
        totalDatasets,
        totalQueries,
        savedReports,
      },
      recentActivity: recentQueries.map((q) => ({
        id: q.id,
        datasetId: q.datasetId,
        datasetName: q.dataset?.name,
        question: q.question,
        answerText: q.answerText,
        status: q.status,
        executionTimeMs: q.executionTimeMs,
        createdAt: q.createdAt,
      })),
      recentDatasets,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load dashboard overview', message: err.message });
  }
});

const askSchema = z.object({
  datasetId: z.string().min(1),
  question: z.string().trim().min(2).max(1000),
  conversationId: z.string().optional().nullable(),
});

router.post('/ask', requireAuth, async (req, res) => {
  const started = Date.now();
  try {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid natural-language question' });
    }
    const { datasetId, question } = parsed.data;
    const conversationId = parsed.data.conversationId || `conv-${Date.now()}`;

    const ds = await prisma.dataset.findFirst({
      where: { id: datasetId, userId: req.user.id },
    });
    if (!ds) {
      return res.status(404).json({ error: 'Selected dataset not found' });
    }
    if (ds.status !== 'READY') {
      return res.status(400).json({ error: `Dataset is not ready for querying (status: ${ds.status})` });
    }

    const settings = await getPlatformSettings();
    const dailyQuota = req.user.dailyQueryQuota ?? settings.defaultDailyQueryQuota;
    const sinceMidnight = new Date();
    sinceMidnight.setHours(0, 0, 0, 0);
    const todayCount = await prisma.queryHistory.count({
      where: { userId: req.user.id, createdAt: { gte: sinceMidnight } },
    });
    if (todayCount >= dailyQuota) {
      return res.status(429).json({
        error: `Daily query quota reached (${todayCount}/${dailyQuota}).`,
      });
    }

    const columns = safeJsonParse(ds.columnsJson, []);
    const priorTurns = await prisma.queryHistory.findMany({
      where: { userId: req.user.id, datasetId: ds.id, conversationId, status: 'SUCCESS' },
      orderBy: { createdAt: 'asc' },
      take: 5,
    });
    const conversationHistory = priorTurns.map((t) => ({
      question: t.question,
      plan: safeJsonParse(t.generatedPlanJson, null),
    }));

    const planResult = await llmService.generateQueryPlan({
      question,
      dataset: ds,
      columns,
      conversationHistory,
      aiModelName: settings.aiModelName,
    });

    // Step 4: Node.js validates the structured query plan against dataset schema before execution
    const validatedPlan = llmService.validateQueryPlan(planResult.plan, columns);
    const isUnsupported = validatedPlan.operation === 'unsupported';

    // Step 5-7: Node.js sends validated plan + authorized dataset reference to Python FastAPI (pandas)
    const execResult = isUnsupported
      ? {
          operation: 'unsupported',
          matchedRows: 0,
          rows: [],
          numericSummary: {},
          chartSuggestion: null,
          engine: 'guardrail-validation',
        }
      : await analyticsClient.executePlan(ds.storagePath, ds.fileFormat, validatedPlan);

    const logic = llmService.buildSqlAndCalculationExplanation(
      validatedPlan,
      ds.name,
      execResult.matchedRows || ds.rowCount
    );

    // Step 8: Node.js sends computed results to LLM for grounded natural-language explanation
    const synthResult = await llmService.synthesizeAnswer({
      question,
      datasetName: ds.name,
      plan: validatedPlan,
      result: execResult,
      aiProvider: planResult.aiProvider,
      aiModelName: settings.aiModelName,
    });

    const executionTimeMs = Date.now() - started;
    const promptTokens = (planResult.promptTokens || 0) + (synthResult.promptTokens || 0);
    const completionTokens = (planResult.completionTokens || 0) + (synthResult.completionTokens || 0);
    const totalTokens = promptTokens + completionTokens;
    const estimatedCostUsd =
      Math.round(((planResult.estimatedCostUsd || 0) + (synthResult.estimatedCostUsd || 0)) * 1_000_000) /
      1_000_000;

    const savedQuery = await prisma.queryHistory.create({
      data: {
        userId: req.user.id,
        datasetId: ds.id,
        conversationId,
        question,
        interpretedIntent: planResult.intent,
        generatedPlanJson: safeJsonStringify(validatedPlan, '{}'),
        answerText: synthResult.answerText,
        numericSummaryJson: safeJsonStringify(execResult.numericSummary || {}, '{}'),
        resultRowsJson: safeJsonStringify(execResult.rows || [], '[]'),
        chartConfigJson: safeJsonStringify(execResult.chartSuggestion || null, 'null'),
        insightsJson: safeJsonStringify(
          {
            followUpSuggestions: planResult.followUpSuggestions || [],
            statisticalSummary: execResult.statisticalSummary || null,
            engine: execResult.engine,
            isUnsupported,
            sqlQuery: logic.sqlQuery,
            calculationExplanation: logic.calculationExplanation,
          },
          '{}'
        ),
        status: 'SUCCESS',
        executionTimeMs,
        aiProvider: planResult.aiProvider,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd,
      },
      include: { dataset: { select: { name: true } } },
    });

    await logAudit({
      userId: req.user.id,
      actorEmail: req.user.email,
      action: 'QUERY_EXECUTE',
      resourceType: 'QueryHistory',
      resourceId: savedQuery.id,
      details: { datasetId: ds.id, aiProvider: planResult.aiProvider, executionTimeMs },
      ipAddress: req.ip,
    });

    return res.json({ query: formatQueryRecord(savedQuery) });
  } catch (err) {
    const executionTimeMs = Date.now() - started;
    if (req.body?.datasetId) {
      await prisma.queryHistory
        .create({
          data: {
            userId: req.user.id,
            datasetId: req.body.datasetId,
            conversationId: req.body.conversationId || null,
            question: String(req.body.question || ''),
            answerText: `Query execution failed: ${err.message}`,
            status: 'FAILED',
            errorMessage: err.message,
            executionTimeMs,
          },
        })
        .catch(() => {});
    }
    await logSystemError({
      source: 'analytics-service',
      severity: 'ERROR',
      message: `Query failed: ${err.message}`,
      stack: err.stack,
      metadata: { userId: req.user.id, datasetId: req.body?.datasetId },
    });
    return res.status(500).json({ error: 'Failed to analyze question', message: err.message });
  }
});

router.get('/history', requireAuth, async (req, res) => {
  try {
    const { datasetId, conversationId } = req.query;
    const where = {
      userId: req.user.id,
      ...(datasetId ? { datasetId: String(datasetId) } : {}),
      ...(conversationId ? { conversationId: String(conversationId) } : {}),
    };
    const queries = await prisma.queryHistory.findMany({
      where,
      include: { dataset: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({ history: queries.map(formatQueryRecord) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch query history', message: err.message });
  }
});

module.exports = router;
