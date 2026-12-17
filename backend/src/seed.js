require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const prisma = require('./config/prisma');
const analyticsClient = require('./services/analyticsClient');
const { createRetailSalesCsv, createHrPeopleAnalyticsCsv } = require('./utils/sampleDatasets');
const { safeJsonStringify, DEFAULT_PERMISSIONS } = require('./utils/helpers');

async function seed() {
  console.log('Seeding Ask Your Data database...');

  await prisma.platformSetting.upsert({
    where: { id: 'global' },
    update: {},
    create: {
      id: 'global',
      maxFileSizeMb: 250,
      allowedFormats: 'csv,xlsx,xls',
      defaultDatasetQuota: 20,
      defaultDailyQueryQuota: 100,
      defaultRetentionDays: 90,
      aiModelName: 'llama-3.3-70b-versatile',
      enableAiInsights: true,
      permissionsJson: JSON.stringify(DEFAULT_PERMISSIONS),
    },
  });

  const userPasswordHash = await bcrypt.hash('Analyst123!', 10);
  const adminPasswordHash = await bcrypt.hash('Admin123!', 10);

  const demoUser = await prisma.user.upsert({
    where: { email: 'analyst@askyourdata.ai' },
    update: { lastActiveAt: new Date(), emailVerified: true, status: 'ACTIVE', role: 'USER' },
    create: {
      name: 'Maya Chen',
      email: 'analyst@askyourdata.ai',
      passwordHash: userPasswordHash,
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      lastActiveAt: new Date(),
    },
  });

  const demoAdmin = await prisma.user.upsert({
    where: { email: 'admin@askyourdata.ai' },
    update: { lastActiveAt: new Date(), emailVerified: true, status: 'ACTIVE', role: 'ADMIN' },
    create: {
      name: 'Alex Rivera',
      email: 'admin@askyourdata.ai',
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
      lastActiveAt: new Date(),
    },
  });

  // Also ensure Demo Admin has the sample HR dataset when exploring User Dashboard modules
  const adminExistingHr = await prisma.dataset.findFirst({
    where: { userId: demoAdmin.id, originalFileName: 'hr_people_analytics_sample.csv' },
  });
  if (!adminExistingHr) {
    const adminUploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads', demoAdmin.id);
    fs.mkdirSync(adminUploadDir, { recursive: true });
    const adminHrPath = path.join(adminUploadDir, 'hr_people_analytics_sample.csv');
    createHrPeopleAnalyticsCsv(adminHrPath);
    const adminHrProfile = await analyticsClient.profileDataset(adminHrPath, 'csv');
    const adminHrInsights = await analyticsClient.generateInsights(adminHrPath, 'csv');
    const adminHrStat = fs.statSync(adminHrPath);
    await prisma.dataset.create({
      data: {
        userId: demoAdmin.id,
        name: 'HR People Analytics (30 Employees)',
        originalFileName: 'hr_people_analytics_sample.csv',
        fileFormat: 'csv',
        fileSizeBytes: adminHrStat.size,
        storagePath: adminHrPath,
        status: 'READY',
        rowCount: adminHrProfile.rowCount,
        columnCount: adminHrProfile.columnCount,
        duplicateRowCount: adminHrProfile.duplicateRowCount,
        missingCellCount: adminHrProfile.missingCellCount,
        columnsJson: safeJsonStringify(adminHrProfile.columns, '[]'),
        previewJson: safeJsonStringify(adminHrProfile.preview, '[]'),
        insightsJson: safeJsonStringify(adminHrInsights, '{}'),
        retentionDays: 90,
      },
    });
  }

  const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads', demoUser.id);
  fs.mkdirSync(uploadDir, { recursive: true });

  const existingHr = await prisma.dataset.findFirst({
    where: { userId: demoUser.id, originalFileName: 'hr_people_analytics_sample.csv' },
  });
  let hrDs = existingHr;
  if (!hrDs) {
    const hrPath = path.join(uploadDir, 'hr_people_analytics_sample.csv');
    createHrPeopleAnalyticsCsv(hrPath);
    const hrProfile = await analyticsClient.profileDataset(hrPath, 'csv');
    const hrInsights = await analyticsClient.generateInsights(hrPath, 'csv');
    const hrStat = fs.statSync(hrPath);
    hrDs = await prisma.dataset.create({
      data: {
        userId: demoUser.id,
        name: 'HR People Analytics (30 Employees)',
        originalFileName: 'hr_people_analytics_sample.csv',
        fileFormat: 'csv',
        fileSizeBytes: hrStat.size,
        storagePath: hrPath,
        status: 'READY',
        rowCount: hrProfile.rowCount,
        columnCount: hrProfile.columnCount,
        duplicateRowCount: hrProfile.duplicateRowCount,
        missingCellCount: hrProfile.missingCellCount,
        columnsJson: safeJsonStringify(hrProfile.columns, '[]'),
        previewJson: safeJsonStringify(hrProfile.preview, '[]'),
        insightsJson: safeJsonStringify(hrInsights, '{}'),
        retentionDays: 90,
      },
    });
  }

  const existingRetail = await prisma.dataset.findFirst({
    where: { userId: demoUser.id, originalFileName: 'global_retail_sales_2025_2026.csv' },
  });
  if (!existingRetail) {
    const retailPath = path.join(uploadDir, 'global_retail_sales_2025_2026.csv');
    createRetailSalesCsv(retailPath);
    const retailProfile = await analyticsClient.profileDataset(retailPath, 'csv');
    const retailInsights = await analyticsClient.generateInsights(retailPath, 'csv');
    const retailStat = fs.statSync(retailPath);
    await prisma.dataset.create({
      data: {
        userId: demoUser.id,
        name: 'Global Retail Sales 2025-2026',
        originalFileName: 'global_retail_sales_2025_2026.csv',
        fileFormat: 'csv',
        fileSizeBytes: retailStat.size,
        storagePath: retailPath,
        status: 'READY',
        rowCount: retailProfile.rowCount,
        columnCount: retailProfile.columnCount,
        duplicateRowCount: retailProfile.duplicateRowCount,
        missingCellCount: retailProfile.missingCellCount,
        columnsJson: safeJsonStringify(retailProfile.columns, '[]'),
        previewJson: safeJsonStringify(retailProfile.preview, '[]'),
        insightsJson: safeJsonStringify(retailInsights, '{}'),
        retentionDays: 90,
      },
    });
  }

  const existingQueryCount = await prisma.queryHistory.count({ where: { userId: demoUser.id } });
  if (existingQueryCount === 0 && hrDs) {
    const samplePlan = {
      operation: 'aggregate',
      groupBy: ['Team'],
      metrics: [{ column: 'EmployeeID', agg: 'count', alias: 'headcount' }],
      sortBy: 'headcount',
      sortOrder: 'desc',
      limit: 15,
      chartType: 'bar',
      title: 'Headcount by Team',
    };
    const sampleExec = await analyticsClient.executePlan(hrDs.storagePath, 'csv', samplePlan);
    const q1 = await prisma.queryHistory.create({
      data: {
        userId: demoUser.id,
        datasetId: hrDs.id,
        conversationId: 'conv-hr-seed-1',
        question: 'What is the headcount by team?',
        interpretedIntent: 'Calculate count of EmployeeID grouped by Team',
        generatedPlanJson: safeJsonStringify(samplePlan),
        answerText: 'Grouped 30 records by Team. Engineering leads headcount with 8 employees, followed by Sales (6) and Product (5).',
        numericSummaryJson: safeJsonStringify(sampleExec.numericSummary),
        resultRowsJson: safeJsonStringify(sampleExec.rows),
        chartConfigJson: safeJsonStringify(sampleExec.chartSuggestion),
        insightsJson: safeJsonStringify({
          followUpSuggestions: ['What is the average tenure by team?', 'Show training completion by team'],
          statisticalSummary: sampleExec.statisticalSummary,
          sqlQuery: 'SELECT Team, COUNT(EmployeeID) AS headcount FROM hr_people_analytics_30_employees GROUP BY Team ORDER BY headcount DESC LIMIT 15;',
          calculationExplanation: 'Deterministic Aggregation: Grouped 30 rows by Team and counted EmployeeID records per group.',
        }),
        status: 'SUCCESS',
        executionTimeMs: 38,
        aiProvider: 'local-analytics',
      },
    });

    await prisma.savedReport.create({
      data: {
        userId: demoUser.id,
        datasetId: hrDs.id,
        queryHistoryId: q1.id,
        title: 'HR Team Headcount Overview',
        description: 'Headcount distribution across all 6 teams in the synthetic HR dataset.',
        reportType: 'ANALYSIS_REPORT',
        chartConfigJson: safeJsonStringify(sampleExec.chartSuggestion),
        contentJson: safeJsonStringify({
          question: q1.question,
          answerText: q1.answerText,
          numericSummary: sampleExec.numericSummary,
          rows: sampleExec.rows,
        }),
      },
    });

    await prisma.auditLog.createMany({
      data: [
        {
          userId: demoAdmin.id,
          actorEmail: demoAdmin.email,
          action: 'SYSTEM_SEED',
          resourceType: 'PlatformSetting',
          resourceId: 'global',
          detailsJson: JSON.stringify({ message: 'Seeded platform settings and demo User/Admin accounts' }),
        },
        {
          userId: demoUser.id,
          actorEmail: demoUser.email,
          action: 'DATASET_UPLOAD',
          resourceType: 'Dataset',
          resourceId: hrDs.id,
          detailsJson: JSON.stringify({ name: hrDs.name, rowCount: hrDs.rowCount }),
        },
      ],
    });
  }

  console.log('Seed completed successfully!');
  console.log('Demo User:  analyst@askyourdata.ai / Analyst123!');
  console.log('Demo Admin: admin@askyourdata.ai / Admin123!');
}

seed()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
