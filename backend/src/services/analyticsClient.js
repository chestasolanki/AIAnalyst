const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const ss = require('simple-statistics');

const rawAnalyticsUrl = (process.env.ANALYTICS_SERVICE_URL || 'http://127.0.0.1:8001').trim().replace(/\/+$/, '');
const ANALYTICS_URL = rawAnalyticsUrl.startsWith('http') ? rawAnalyticsUrl : `http://${rawAnalyticsUrl}`;

async function callPython(endpoint, payload, timeoutMs = 120000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${ANALYTICS_URL}${endpoint}`, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Python analytics error (${res.status}): ${errBody}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function checkPythonHealth() {
  const start = Date.now();
  try {
    const data = await callPython('/health', null, 3000);
    return {
      healthy: true,
      latencyMs: Date.now() - start,
      details: data,
    };
  } catch (err) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: err.message,
    };
  }
}

// Local Node.js + simple-statistics fallback for resilience if Python service is offline
function readRowsLocally(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: true });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const sheet = workbook.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });
  return rows.map((row) => {
    const clean = {};
    for (const [k, v] of Object.entries(row)) {
      const key = String(k).trim() || 'Column';
      if (v instanceof Date) {
        clean[key] = v.toISOString().slice(0, 10);
      } else {
        clean[key] = v;
      }
    }
    return clean;
  });
}

function inferTypeLocal(values) {
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (!nonNull.length) return 'categorical';
  const numCount = nonNull.filter((v) => typeof v === 'number' || (!Number.isNaN(Number(v)) && String(v).trim() !== '')).length;
  if (numCount / nonNull.length >= 0.85) return 'numeric';
  const dateCount = nonNull.filter((v) => {
    const s = String(v);
    return (s.includes('-') || s.includes('/')) && !Number.isNaN(Date.parse(s));
  }).length;
  if (dateCount / nonNull.length >= 0.8) return 'datetime';
  return 'categorical';
}

function profileLocally(filePath) {
  const rows = readRowsLocally(filePath);
  const rowCount = rows.length;
  const colNames = rowCount > 0 ? Object.keys(rows[0]) : [];
  const columnCount = colNames.length;

  let missingCellCount = 0;
  const seenRows = new Set();
  let duplicateRowCount = 0;
  for (const r of rows) {
    const key = JSON.stringify(r);
    if (seenRows.has(key)) duplicateRowCount += 1;
    else seenRows.add(key);
  }

  const columns = colNames.map((name) => {
    const vals = rows.map((r) => r[name]);
    const missingCount = vals.filter((v) => v === null || v === undefined || v === '').length;
    missingCellCount += missingCount;
    const nonNull = vals.filter((v) => v !== null && v !== undefined && v !== '');
    const uniqueCount = new Set(nonNull.map((v) => String(v))).size;
    const inferredType = inferTypeLocal(vals);
    const meta = {
      name,
      dtype: inferredType === 'numeric' ? 'float64' : 'object',
      inferredType,
      missingCount,
      missingPct: rowCount ? Math.round((missingCount / rowCount) * 10000) / 100 : 0,
      uniqueCount,
      sampleValues: nonNull.slice(0, 5),
    };
    if (inferredType === 'numeric') {
      const nums = nonNull.map((v) => Number(v)).filter((n) => Number.isFinite(n));
      if (nums.length) {
        meta.min = Math.round(ss.min(nums) * 10000) / 10000;
        meta.max = Math.round(ss.max(nums) * 10000) / 10000;
        meta.sum = Math.round(ss.sum(nums) * 10000) / 10000;
        meta.mean = Math.round(ss.mean(nums) * 10000) / 10000;
        meta.median = Math.round(ss.median(nums) * 10000) / 10000;
        meta.std = nums.length > 1 ? Math.round(ss.standardDeviation(nums) * 10000) / 10000 : 0;
        meta.q25 = Math.round(ss.quantile(nums, 0.25) * 10000) / 10000;
        meta.q75 = Math.round(ss.quantile(nums, 0.75) * 10000) / 10000;
      }
    } else if (inferredType === 'categorical') {
      const counts = {};
      for (const v of nonNull) {
        const k = String(v);
        counts[k] = (counts[k] || 0) + 1;
      }
      meta.topValues = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([value, count]) => ({ value, count }));
    }
    return meta;
  });

  const totalCells = Math.max(rowCount * columnCount, 1);
  return {
    rowCount,
    columnCount,
    duplicateRowCount,
    missingCellCount,
    completenessPct: Math.round(((totalCells - missingCellCount) / totalCells) * 10000) / 100,
    columns,
    preview: rows.slice(0, 25),
    engine: 'node-simple-statistics',
  };
}

function applyFiltersLocal(rows, filters = []) {
  return rows.filter((row) => {
    for (const f of filters) {
      if (!(f.column in row)) continue;
      const raw = row[f.column];
      const op = (f.operator || 'eq').toLowerCase();
      if (op === 'contains') {
        if (!String(raw ?? '').toLowerCase().includes(String(f.value ?? '').toLowerCase())) return false;
      } else if (op === 'neq') {
        if (String(raw ?? '').toLowerCase() === String(f.value ?? '').toLowerCase()) return false;
      } else if (['gt', 'gte', 'lt', 'lte'].includes(op)) {
        const num = Number(raw);
        const target = Number(f.value);
        if (!Number.isFinite(num) || !Number.isFinite(target)) return false;
        if (op === 'gt' && !(num > target)) return false;
        if (op === 'gte' && !(num >= target)) return false;
        if (op === 'lt' && !(num < target)) return false;
        if (op === 'lte' && !(num <= target)) return false;
      } else {
        if (String(raw ?? '').toLowerCase() !== String(f.value ?? '').toLowerCase()) return false;
      }
    }
    return true;
  });
}

function computeAgg(nums, agg) {
  if (!nums.length) return 0;
  const fn = agg === 'avg' ? 'mean' : agg;
  let val = 0;
  if (fn === 'sum') val = ss.sum(nums);
  else if (fn === 'mean') val = ss.mean(nums);
  else if (fn === 'median') val = ss.median(nums);
  else if (fn === 'min') val = ss.min(nums);
  else if (fn === 'max') val = ss.max(nums);
  else if (fn === 'std') val = nums.length > 1 ? ss.standardDeviation(nums) : 0;
  else val = ss.sum(nums);
  return Math.round(val * 10000) / 10000;
}

function executeLocally(filePath, plan) {
  const allRows = readRowsLocally(filePath);
  const filtered = applyFiltersLocal(allRows, plan.filters || []);
  const limit = Math.max(1, Math.min(Number(plan.limit || 25), 250));
  const op = (plan.operation || 'aggregate').toLowerCase();

  const cols = allRows.length ? Object.keys(allRows[0]) : [];
  const numericCols = cols.filter((c) => inferTypeLocal(allRows.map((r) => r[c])) === 'numeric');
  const dateCols = cols.filter((c) => inferTypeLocal(allRows.map((r) => r[c])) === 'datetime');

  if (op === 'summary' || op === 'describe') {
    const targets = plan.targetColumn && cols.includes(plan.targetColumn) ? [plan.targetColumn] : numericCols.slice(0, 8);
    const rows = targets.map((c) => {
      const nums = filtered.map((r) => Number(r[c])).filter((n) => Number.isFinite(n));
      return {
        column: c,
        count: nums.length,
        sum: computeAgg(nums, 'sum'),
        mean: computeAgg(nums, 'mean'),
        median: computeAgg(nums, 'median'),
        std: computeAgg(nums, 'std'),
        min: computeAgg(nums, 'min'),
        max: computeAgg(nums, 'max'),
      };
    });
    return {
      operation: 'summary',
      matchedRows: filtered.length,
      rows,
      numericSummary: { matchedRows: filtered.length, columnsSummarized: rows.length },
      chartSuggestion: { chartType: 'bar', xKey: 'column', yKeys: ['mean'], title: plan.title || 'Column Summary' },
    };
  }

  if (op === 'correlation' || op === 'scatter') {
    const xCol = plan.xColumn && cols.includes(plan.xColumn) ? plan.xColumn : numericCols[0];
    const yCol = plan.yColumn && cols.includes(plan.yColumn) ? plan.yColumn : numericCols[1] || numericCols[0];
    const pairs = filtered
      .map((r) => ({ [xCol]: Number(r[xCol]), [yCol]: Number(r[yCol]) }))
      .filter((p) => Number.isFinite(p[xCol]) && Number.isFinite(p[yCol]));
    const corr =
      pairs.length > 2
        ? Math.round(
            ss.sampleCorrelation(
              pairs.map((p) => p[xCol]),
              pairs.map((p) => p[yCol])
            ) * 10000
          ) / 10000
        : 0;
    return {
      operation: 'scatter',
      matchedRows: pairs.length,
      rows: pairs.slice(0, Math.min(limit, 250)),
      numericSummary: { matchedRows: pairs.length, pearsonCorrelation: corr, xColumn: xCol, yColumn: yCol },
      chartSuggestion: { chartType: 'scatter', xKey: xCol, yKeys: [yCol], title: plan.title || `${yCol} vs ${xCol}` },
    };
  }

  if (op === 'trend') {
    const dCol = plan.dateColumn && cols.includes(plan.dateColumn) ? plan.dateColumn : dateCols[0];
    const metrics = plan.metrics?.length ? plan.metrics : [{ column: numericCols[0] || cols[0], agg: 'sum', alias: numericCols[0] || 'count' }];
    const buckets = new Map();
    for (const r of filtered) {
      const rawDate = r[dCol];
      if (!rawDate) continue;
      const dt = new Date(rawDate);
      if (Number.isNaN(dt.getTime())) continue;
      const period = dt.toISOString().slice(0, 7);
      if (!buckets.has(period)) buckets.set(period, []);
      buckets.get(period).push(r);
    }
    const yKeys = metrics.map((m) => m.alias || `${m.agg}_${m.column}`);
    const rows = Array.from(buckets.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([period, groupRows]) => {
        const out = { period };
        metrics.forEach((m, i) => {
          const alias = yKeys[i];
          if (m.agg === 'count') out[alias] = groupRows.length;
          else {
            const nums = groupRows.map((gr) => Number(gr[m.column])).filter((n) => Number.isFinite(n));
            out[alias] = computeAgg(nums, m.agg);
          }
        });
        return out;
      });
    return {
      operation: 'trend',
      matchedRows: filtered.length,
      rows,
      numericSummary: { matchedRows: filtered.length, periods: rows.length, primaryMetric: yKeys[0] },
      chartSuggestion: { chartType: plan.chartType || 'line', xKey: 'period', yKeys, title: plan.title || 'Trend Analysis' },
    };
  }

  if (op === 'outliers' || op === 'anomalies') {
    const target = plan.targetColumn && cols.includes(plan.targetColumn) ? plan.targetColumn : numericCols[0];
    const nums = filtered.map((r) => Number(r[target])).filter((n) => Number.isFinite(n));
    const q1 = ss.quantile(nums, 0.25);
    const q3 = ss.quantile(nums, 0.75);
    const iqr = q3 - q1;
    const low = q1 - 1.5 * iqr;
    const high = q3 + 1.5 * iqr;
    const outliers = filtered.filter((r) => {
      const v = Number(r[target]);
      return Number.isFinite(v) && (v < low || v > high);
    });
    return {
      operation: 'outliers',
      matchedRows: outliers.length,
      rows: outliers.slice(0, limit),
      numericSummary: { targetColumn: target, outlierCount: outliers.length, iqrLowerBound: low, iqrUpperBound: high },
      chartSuggestion: { chartType: 'table', xKey: cols[0], yKeys: [target], title: `Outliers in ${target}` },
    };
  }

  if (op === 'filter_rows' || op === 'list') {
    return {
      operation: 'filter_rows',
      matchedRows: filtered.length,
      rows: filtered.slice(0, limit),
      numericSummary: { matchedRows: filtered.length, returnedRows: Math.min(filtered.length, limit) },
      chartSuggestion: { chartType: 'table', xKey: cols[0], yKeys: numericCols.slice(0, 2), title: plan.title || 'Filtered Records' },
    };
  }

  // Default aggregate
  const groupCols = (plan.groupBy || []).filter((g) => cols.includes(g));
  const metrics = plan.metrics?.length
    ? plan.metrics
    : [{ column: numericCols[0] || cols[0], agg: numericCols[0] ? 'sum' : 'count', alias: numericCols[0] || 'count' }];
  const yKeys = metrics.map((m) => m.alias || `${m.agg}_${m.column}`);

  if (!groupCols.length) {
    const kpi = { matchedRows: filtered.length };
    metrics.forEach((m, i) => {
      const alias = yKeys[i];
      if (m.agg === 'count') kpi[alias] = filtered.length;
      else {
        const nums = filtered.map((r) => Number(r[m.column])).filter((n) => Number.isFinite(n));
        kpi[alias] = computeAgg(nums, m.agg);
      }
    });
    return {
      operation: 'aggregate',
      matchedRows: filtered.length,
      rows: [kpi],
      numericSummary: kpi,
      chartSuggestion: { chartType: 'kpi', xKey: 'matchedRows', yKeys, title: plan.title || 'Summary Metrics' },
    };
  }

  const gCol = groupCols[0];
  const groups = new Map();
  for (const r of filtered) {
    const key = String(r[gCol] ?? 'Unknown');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  let rows = Array.from(groups.entries()).map(([key, gRows]) => {
    const out = { [gCol]: key };
    metrics.forEach((m, i) => {
      const alias = yKeys[i];
      if (m.agg === 'count') out[alias] = gRows.length;
      else {
        const nums = gRows.map((gr) => Number(gr[m.column])).filter((n) => Number.isFinite(n));
        out[alias] = computeAgg(nums, m.agg);
      }
    });
    return out;
  });
  const sortKey = plan.sortBy && rows[0]?.[plan.sortBy] !== undefined ? plan.sortBy : yKeys[0];
  rows.sort((a, b) => (plan.sortOrder === 'asc' ? Number(a[sortKey]) - Number(b[sortKey]) : Number(b[sortKey]) - Number(a[sortKey])));
  rows = rows.slice(0, limit);

  return {
    operation: 'aggregate',
    matchedRows: filtered.length,
    rows,
    numericSummary: {
      matchedRows: filtered.length,
      groupCount: rows.length,
      primaryMetric: yKeys[0],
      topGroup: rows[0]?.[gCol] ?? null,
      topValue: rows[0]?.[yKeys[0]] ?? null,
    },
    chartSuggestion: {
      chartType: plan.chartType || (rows.length <= 6 && yKeys.length === 1 ? 'pie' : 'bar'),
      xKey: gCol,
      yKeys,
      title: plan.title || `${yKeys.join(', ')} by ${gCol}`,
    },
  };
}

function enrichWithSimpleStatistics(result) {
  if (!result || !Array.isArray(result.rows) || result.rows.length === 0) return result;
  const yKeys = result.chartSuggestion?.yKeys || [];
  const primaryKey = yKeys[0];
  if (!primaryKey) return result;

  const vals = result.rows.map((r) => Number(r[primaryKey])).filter((n) => Number.isFinite(n));
  if (vals.length >= 2) {
    result.statisticalSummary = {
      metric: primaryKey,
      count: vals.length,
      sum: Math.round(ss.sum(vals) * 100) / 100,
      mean: Math.round(ss.mean(vals) * 100) / 100,
      median: Math.round(ss.median(vals) * 100) / 100,
      min: Math.round(ss.min(vals) * 100) / 100,
      max: Math.round(ss.max(vals) * 100) / 100,
      stdDev: Math.round(ss.standardDeviation(vals) * 100) / 100,
    };
  }
  return result;
}

const isLocalAnalytics =
  ANALYTICS_URL.includes('127.0.0.1') || ANALYTICS_URL.includes('localhost');

function buildFilePayload(filePath, fileFormat, extra = {}, forceBase64 = false) {
  const payload = { filePath, fileFormat, ...extra };
  if ((!isLocalAnalytics || forceBase64) && filePath && fs.existsSync(filePath)) {
    const stat = fs.statSync(filePath);
    if (stat.size <= 60 * 1024 * 1024) {
      payload.fileContentBase64 = fs.readFileSync(filePath).toString('base64');
    }
  }
  return payload;
}

async function callPythonWithFile(endpoint, filePath, fileFormat, extra = {}, timeoutMs = 120000) {
  const payload = buildFilePayload(filePath, fileFormat, extra, false);
  try {
    return await callPython(endpoint, payload, timeoutMs);
  } catch (err) {
    // If remote Python container can't see local filePath (404), retry with inline base64 payload
    if (!payload.fileContentBase64 && String(err.message).includes('404')) {
      const retryPayload = buildFilePayload(filePath, fileFormat, extra, true);
      if (retryPayload.fileContentBase64) {
        return await callPython(endpoint, retryPayload, timeoutMs);
      }
    }
    throw err;
  }
}

async function profileDataset(filePath, fileFormat) {
  try {
    const res = await callPythonWithFile('/profile', filePath, fileFormat);
    return { ...res, engine: 'python-pandas' };
  } catch (err) {
    console.warn('Python /profile unavailable, falling back to Node simple-statistics:', err.message);
    return profileLocally(filePath);
  }
}

async function executePlan(filePath, fileFormat, plan) {
  let result;
  try {
    result = await callPythonWithFile('/execute', filePath, fileFormat, { plan });
    result.engine = 'python-pandas';
  } catch (err) {
    console.warn('Python /execute unavailable, falling back to Node simple-statistics:', err.message);
    result = executeLocally(filePath, plan);
    result.engine = 'node-simple-statistics';
  }
  return enrichWithSimpleStatistics(result);
}

async function generateInsights(filePath, fileFormat) {
  try {
    const res = await callPythonWithFile('/insights', filePath, fileFormat);
    return { ...res, engine: 'python-pandas' };
  } catch (err) {
    console.warn('Python /insights unavailable, generating local insights:', err.message);
    const prof = profileLocally(filePath);
    const numCols = prof.columns.filter((c) => c.inferredType === 'numeric');
    const catCols = prof.columns.filter((c) => c.inferredType === 'categorical' && c.topValues?.length);
    const topPerformers = [];
    if (catCols.length && numCols.length) {
      const exec = executeLocally(filePath, {
        operation: 'aggregate',
        groupBy: [catCols[0].name],
        metrics: [{ column: numCols[0].name, agg: 'sum', alias: numCols[0].name }],
        sortOrder: 'desc',
        limit: 5,
      });
      if (exec.rows.length) {
        topPerformers.push({
          dimension: catCols[0].name,
          metric: numCols[0].name,
          topSegment: exec.rows[0][catCols[0].name],
          totalValue: exec.rows[0][numCols[0].name],
          breakdown: exec.rows.map((r) => ({ name: r[catCols[0].name], total: r[numCols[0].name] })),
        });
      }
    }
    return {
      topPerformers,
      comparisons: [],
      anomalies: [],
      trends: [],
      recommendations: [
        `Dataset contains ${prof.rowCount} rows across ${prof.columnCount} columns (${prof.completenessPct}% completeness).`,
      ],
      engine: 'node-simple-statistics',
    };
  }
}

module.exports = {
  checkPythonHealth,
  profileDataset,
  executePlan,
  generateInsights,
};
