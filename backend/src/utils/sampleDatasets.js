const fs = require('fs');
const path = require('path');

function createRetailSalesCsv(destPath) {
  const rows = [
    'OrderDate,Region,Category,Product,SalesChannel,UnitsSold,UnitPrice,Revenue,Profit,CustomerSatisfaction',
  ];
  const regions = ['North America', 'Europe', 'Asia Pacific', 'Latin America'];
  const products = [
    { category: 'Electronics', name: 'ProBook Laptop 16', price: 1450, margin: 0.28 },
    { category: 'Electronics', name: 'UltraView 4K Monitor', price: 520, margin: 0.31 },
    { category: 'Electronics', name: 'NoiseCancel Headphones', price: 290, margin: 0.38 },
    { category: 'Cloud Software', name: 'Analytics Suite Enterprise', price: 980, margin: 0.72 },
    { category: 'Cloud Software', name: 'DataSync Pro License', price: 420, margin: 0.68 },
    { category: 'Office Hardware', name: 'ErgoDesk Standing Frame', price: 610, margin: 0.24 },
    { category: 'Office Hardware', name: 'SmartDock USB-C Hub', price: 140, margin: 0.42 },
  ];
  const channels = ['Direct Online', 'Partner Reseller', 'Enterprise Sales'];

  // Deterministic pseudo-random generator for reproducible realistic data
  let seed = 42;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const months = [
    '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12',
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
  ];

  for (let mIdx = 0; mIdx < months.length; mIdx++) {
    const ym = months[mIdx];
    const seasonalBoost = mIdx === 4 || mIdx === 5 ? 1.35 : 1 + mIdx * 0.03;
    for (let i = 0; i < 16; i++) {
      const day = String(Math.min(28, 1 + ((i * 2) % 28))).padStart(2, '0');
      const region = regions[(i + mIdx) % regions.length];
      const prod = products[(i + mIdx * 2) % products.length];
      const channel = channels[(i + mIdx) % channels.length];

      const regionWeight = region === 'North America' ? 1.35 : region === 'Europe' ? 1.1 : region === 'Asia Pacific' ? 1.0 : 0.65;
      let units = Math.max(2, Math.round((4 + nextRand() * 14) * seasonalBoost * regionWeight));
      // Inject 2 realistic enterprise spike anomalies
      if ((mIdx === 5 && i === 3) || (mIdx === 10 && i === 7)) {
        units = 115;
      }
      const revenue = Math.round(units * prod.price * 100) / 100;
      const profit = Math.round(revenue * (prod.margin + (nextRand() - 0.5) * 0.05) * 100) / 100;
      const csat = (3.9 + nextRand() * 1.05).toFixed(2);

      rows.push(
        `${ym}-${day},${region},${prod.category},${prod.name},${channel},${units},${prod.price},${revenue},${profit},${csat}`
      );
    }
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, rows.join('\n'), 'utf8');
  return destPath;
}

function createSaasMetricsCsv(destPath) {
  const rows = [
    'Month,PlanTier,Region,ActiveCustomers,NewSignups,ChurnedCustomers,MRR,SupportTickets,AvgResolutionHours',
  ];
  const plans = [
    { name: 'Starter', arpu: 29 },
    { name: 'Growth', arpu: 99 },
    { name: 'Enterprise', arpu: 499 },
  ];
  const regions = ['North America', 'EMEA', 'APAC'];
  const months = [
    '2025-10-01', '2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01', '2026-03-01',
    '2026-04-01', '2026-05-01', '2026-06-01',
  ];

  let seed = 99;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let m = 0; m < months.length; m++) {
    for (const plan of plans) {
      for (const region of regions) {
        const baseCust = plan.name === 'Starter' ? 420 : plan.name === 'Growth' ? 180 : 38;
        const regFactor = region === 'North America' ? 1.4 : region === 'EMEA' ? 1.0 : 0.75;
        const active = Math.round(baseCust * regFactor * (1 + m * 0.06 + nextRand() * 0.08));
        const signups = Math.round(active * (0.09 + nextRand() * 0.05));
        const churn = Math.max(1, Math.round(active * (plan.name === 'Starter' ? 0.045 : 0.018 + nextRand() * 0.01)));
        const mrr = active * plan.arpu;
        const tickets = Math.round(active * (0.12 + nextRand() * 0.08));
        const resHours = (2.5 + nextRand() * 5.5).toFixed(1);
        rows.push(`${months[m]},${plan.name},${region},${active},${signups},${churn},${mrr},${tickets},${resHours}`);
      }
    }
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, rows.join('\n'), 'utf8');
  return destPath;
}

function createHrPeopleAnalyticsCsv(destPath) {
  // 30 fictional anonymized employee records (no PII) with clear team & location variation
  const records = [
    ['EMP-1001', 'Engineering', 'San Francisco', 'Senior', 4.8, 97.5, 'Yes', 100, 4.6, 4.4, '2022-02-15'],
    ['EMP-1002', 'Engineering', 'San Francisco', 'Mid', 2.4, 95.0, 'Yes', 92, 4.2, 4.1, '2024-06-10'],
    ['EMP-1003', 'Engineering', 'New York', 'Staff', 6.2, 98.0, 'Yes', 100, 4.8, 4.5, '2020-09-01'],
    ['EMP-1004', 'Engineering', 'Austin', 'Junior', 1.1, 93.5, 'Yes', 88, 3.8, 4.2, '2025-10-14'],
    ['EMP-1005', 'Engineering', 'Remote', 'Senior', 3.9, 96.8, 'Yes', 95, 4.5, 4.3, '2023-01-09'],
    ['EMP-1006', 'Engineering', 'New York', 'Mid', 2.8, 94.2, 'No', 72, 4.0, 3.9, '2024-02-19'],
    ['EMP-1007', 'Engineering', 'Austin', 'Senior', 5.1, 96.0, 'Yes', 100, 4.4, 4.2, '2021-11-03'],
    ['EMP-1008', 'Engineering', 'Remote', 'Junior', 0.9, 91.0, 'No', 65, 3.7, 4.0, '2026-01-12'],
    ['EMP-1009', 'Product', 'San Francisco', 'Senior', 4.3, 96.5, 'Yes', 100, 4.5, 4.6, '2022-08-22'],
    ['EMP-1010', 'Product', 'New York', 'Mid', 2.6, 95.5, 'Yes', 90, 4.1, 4.2, '2024-05-06'],
    ['EMP-1011', 'Product', 'Remote', 'Lead', 5.7, 98.2, 'Yes', 100, 4.7, 4.5, '2021-04-11'],
    ['EMP-1012', 'Product', 'Austin', 'Junior', 1.3, 92.4, 'No', 78, 3.9, 4.1, '2025-08-18'],
    ['EMP-1013', 'Product', 'San Francisco', 'Mid', 3.1, 94.8, 'Yes', 96, 4.3, 4.3, '2023-11-15'],
    ['EMP-1014', 'Sales', 'New York', 'Senior', 4.0, 91.5, 'Yes', 85, 4.4, 4.0, '2022-12-01'],
    ['EMP-1015', 'Sales', 'Austin', 'Mid', 2.1, 89.0, 'No', 60, 3.8, 3.6, '2024-11-04'],
    ['EMP-1016', 'Sales', 'New York', 'Junior', 0.8, 87.5, 'No', 55, 3.5, 3.7, '2026-02-23'],
    ['EMP-1017', 'Sales', 'San Francisco', 'Lead', 5.4, 94.0, 'Yes', 92, 4.6, 4.2, '2021-07-19'],
    ['EMP-1018', 'Sales', 'Austin', 'Mid', 1.9, 90.2, 'No', 68, 3.9, 3.8, '2025-01-20'],
    ['EMP-1019', 'Sales', 'Remote', 'Senior', 3.4, 92.8, 'Yes', 88, 4.2, 4.1, '2023-07-10'],
    ['EMP-1020', 'Marketing', 'New York', 'Senior', 3.7, 95.2, 'Yes', 94, 4.3, 4.4, '2023-04-03'],
    ['EMP-1021', 'Marketing', 'Austin', 'Mid', 2.2, 93.8, 'Yes', 86, 4.0, 4.1, '2024-09-16'],
    ['EMP-1022', 'Marketing', 'Remote', 'Junior', 1.4, 92.0, 'No', 74, 3.9, 4.0, '2025-07-07'],
    ['EMP-1023', 'Marketing', 'San Francisco', 'Lead', 4.9, 97.0, 'Yes', 100, 4.6, 4.5, '2022-01-24'],
    ['EMP-1024', 'Customer Success', 'Austin', 'Mid', 2.9, 96.2, 'Yes', 96, 4.4, 4.5, '2024-01-08'],
    ['EMP-1025', 'Customer Success', 'Remote', 'Senior', 4.5, 97.8, 'Yes', 100, 4.7, 4.6, '2022-06-13'],
    ['EMP-1026', 'Customer Success', 'New York', 'Junior', 1.2, 94.0, 'Yes', 84, 4.0, 4.2, '2025-09-29'],
    ['EMP-1027', 'Customer Success', 'Austin', 'Mid', 2.5, 95.1, 'Yes', 91, 4.2, 4.3, '2024-06-24'],
    ['EMP-1028', 'People Ops', 'San Francisco', 'Senior', 5.8, 98.5, 'Yes', 100, 4.7, 4.8, '2021-03-08'],
    ['EMP-1029', 'People Ops', 'New York', 'Mid', 3.2, 96.4, 'Yes', 98, 4.4, 4.5, '2023-10-02'],
    ['EMP-1030', 'People Ops', 'Remote', 'Lead', 6.5, 99.0, 'Yes', 100, 4.8, 4.7, '2020-06-15'],
  ];

  const header = 'EmployeeID,Team,Location,RoleLevel,TenureYears,AttendancePct,TrainingCompleted,TrainingCompletionPct,PerformanceScore,EngagementScore,HireDate';
  const lines = [header, ...records.map((r) => r.join(','))];
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, lines.join('\n'), 'utf8');
  return destPath;
}

module.exports = {
  createRetailSalesCsv,
  createSaasMetricsCsv,
  createHrPeopleAnalyticsCsv,
};
