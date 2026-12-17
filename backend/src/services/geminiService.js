const { logSystemError } = require('../utils/helpers');

const GEMINI_COST_PER_1M_INPUT = 0.075;
const GEMINI_COST_PER_1M_OUTPUT = 0.30;

function estimateGeminiCost(promptTokens = 0, completionTokens = 0) {
  const cost =
    (promptTokens / 1_000_000) * GEMINI_COST_PER_1M_INPUT +
    (completionTokens / 1_000_000) * GEMINI_COST_PER_1M_OUTPUT;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

const PLAN_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    intent: { type: 'STRING' },
    plan: {
      type: 'OBJECT',
      properties: {
        operation: {
          type: 'STRING',
          enum: ['aggregate', 'trend', 'summary', 'correlation', 'outliers', 'filter_rows'],
        },
        filters: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              column: { type: 'STRING' },
              operator: { type: 'STRING', enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains'] },
              value: { type: 'STRING' },
            },
            required: ['column', 'operator', 'value'],
          },
        },
        groupBy: { type: 'ARRAY', items: { type: 'STRING' } },
        metrics: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              column: { type: 'STRING' },
              agg: { type: 'STRING', enum: ['sum', 'avg', 'mean', 'count', 'min', 'max', 'median'] },
              alias: { type: 'STRING' },
            },
            required: ['column', 'agg'],
          },
        },
        dateColumn: { type: 'STRING' },
        timeBucket: { type: 'STRING', enum: ['day', 'week', 'month', 'quarter', 'year'] },
        xColumn: { type: 'STRING' },
        yColumn: { type: 'STRING' },
        targetColumn: { type: 'STRING' },
        sortBy: { type: 'STRING' },
        sortOrder: { type: 'STRING', enum: ['asc', 'desc'] },
        limit: { type: 'INTEGER' },
        chartType: { type: 'STRING', enum: ['bar', 'line', 'pie', 'scatter', 'table', 'kpi'] },
        title: { type: 'STRING' },
      },
      required: ['operation'],
    },
    followUpSuggestions: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: ['intent', 'plan', 'followUpSuggestions'],
};

async function callGeminiJson({ apiKey, model, prompt, schema }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      ...(schema ? { responseSchema: schema } : {}),
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const usage = data.usageMetadata || {};
  return {
    parsed: JSON.parse(text),
    promptTokens: usage.promptTokenCount || 0,
    completionTokens: usage.candidatesTokenCount || 0,
    totalTokens: usage.totalTokenCount || 0,
  };
}

function matchColumnsInText(text, columns) {
  const lower = text.toLowerCase();
  // Match longest column names first to avoid partial collisions
  const sorted = [...columns].sort((a, b) => b.name.length - a.name.length);
  const matched = [];
  for (const col of sorted) {
    const colLow = col.name.toLowerCase();
    const spaced = colLow.replace(/_/g, ' ');
    if (lower.includes(colLow) || lower.includes(spaced)) {
      matched.push(col);
    }
  }
  return matched;
}

function detectMetricColumn(text, columns) {
  const matched = matchColumnsInText(text, columns).filter((c) => c.inferredType === 'numeric');
  if (matched.length) return matched[0].name;

  const lower = text.toLowerCase();
  const numericCols = columns.filter((c) => c.inferredType === 'numeric');
  const synonyms = [
    ['revenue', ['revenue', 'sales', 'income', 'turnover', 'amount', 'mrr', 'arr']],
    ['profit', ['profit', 'margin', 'net', 'earnings']],
    ['units', ['units', 'quantity', 'qty', 'volume', 'sold']],
    ['price', ['price', 'cost', 'rate', 'aov']],
    ['users', ['users', 'customers', 'subscribers', 'orders']],
  ];
  for (const [, words] of synonyms) {
    if (words.some((w) => lower.includes(w))) {
      const hit = numericCols.find((c) => words.some((w) => c.name.toLowerCase().includes(w)));
      if (hit) return hit.name;
    }
  }
  return numericCols[0]?.name || columns[0]?.name;
}

function detectCategoryColumn(text, columns) {
  const matched = matchColumnsInText(text, columns).filter((c) => c.inferredType === 'categorical');
  if (matched.length) return matched[0].name;

  const lower = text.toLowerCase();
  const catCols = columns.filter((c) => c.inferredType === 'categorical');
  const hints = ['category', 'product', 'region', 'country', 'segment', 'channel', 'department', 'plan', 'status', 'rep', 'city'];
  for (const h of hints) {
    if (lower.includes(h)) {
      const hit = catCols.find((c) => c.name.toLowerCase().includes(h));
      if (hit) return hit.name;
    }
  }
  return catCols[0]?.name || null;
}

function buildDeterministicPlan({ question, columns, previousContext }) {
  const q = question.trim();
  const lower = q.toLowerCase();
  const numericCols = columns.filter((c) => c.inferredType === 'numeric');
  const catCols = columns.filter((c) => c.inferredType === 'categorical');
  const dateCols = columns.filter((c) => c.inferredType === 'datetime');

  const prevPlan = previousContext?.plan || null;

  // Detect requested chart type
  let chartType = null;
  if (lower.includes('pie') || lower.includes('donut') || lower.includes('share') || lower.includes('proportion')) {
    chartType = 'pie';
  } else if (lower.includes('line') || lower.includes('trend') || lower.includes('over time') || lower.includes('monthly') || lower.includes('quarterly')) {
    chartType = 'line';
  } else if (lower.includes('scatter') || lower.includes('correlation') || lower.includes('relationship')) {
    chartType = 'scatter';
  } else if (lower.includes('table') || lower.includes('list') || lower.includes('show rows')) {
    chartType = 'table';
  } else if (lower.includes('bar')) {
    chartType = 'bar';
  }

  // Detect filters based on categorical sample/top values mentioned in question
  const filters = [];
  for (const col of catCols) {
    const candidates = (col.topValues || []).map((t) => t.value).concat(col.sampleValues || []);
    const uniqueVals = [...new Set(candidates.map((v) => String(v)).filter((v) => v.length >= 2))];
    for (const val of uniqueVals) {
      if (lower.includes(val.toLowerCase())) {
        filters.push({ column: col.name, operator: 'eq', value: val });
        break;
      }
    }
  }

  // Carry over previous filters/metric on follow-ups like "now show as pie chart" or "break that down by region"
  const isFollowUp =
    prevPlan &&
    (lower.startsWith('now ') ||
      lower.startsWith('what about') ||
      lower.startsWith('and ') ||
      lower.includes('that') ||
      lower.includes('those') ||
      lower.includes('break it down') ||
      lower.includes('show as'));

  // Detect limit ("top 5", "top 10", "bottom 3")
  let limit = 15;
  let sortOrder = 'desc';
  const topMatch = lower.match(/\btop\s+(\d+)\b/);
  const bottomMatch = lower.match(/\b(?:bottom|lowest|worst)\s+(\d+)\b/);
  if (topMatch) {
    limit = Math.min(Number(topMatch[1]), 50);
    sortOrder = 'desc';
  } else if (bottomMatch) {
    limit = Math.min(Number(bottomMatch[1]), 50);
    sortOrder = 'asc';
  } else if (lower.includes('lowest') || lower.includes('worst') || lower.includes('least')) {
    sortOrder = 'asc';
  }

  // Detect aggregation
  let agg = 'sum';
  if (lower.includes('average') || lower.includes('avg') || lower.includes('mean')) agg = 'avg';
  else if (lower.includes('median')) agg = 'median';
  else if (lower.includes('count') || lower.includes('how many')) agg = 'count';
  else if (lower.includes('maximum') || lower.includes('highest') || lower.includes('max')) agg = 'max';
  else if (lower.includes('minimum') || lower.includes('min')) agg = 'min';

  // 1. Anomalies / outliers
  if (lower.includes('anomal') || lower.includes('outlier') || lower.includes('unusual') || lower.includes('spike')) {
    const target = detectMetricColumn(q, columns);
    return {
      intent: `Detect statistical outliers and anomalies in ${target}`,
      plan: {
        operation: 'outliers',
        filters,
        targetColumn: target,
        limit: 20,
        chartType: 'table',
        title: `Statistical Outliers in ${target}`,
      },
      followUpSuggestions: [
        `Show summary statistics for ${target}`,
        dateCols[0] ? `Show monthly trend of ${target}` : `Compare ${target} by ${catCols[0]?.name || 'category'}`,
        `What is the total ${target} excluding outliers?`,
      ],
    };
  }

  // 2. Correlation / scatter
  if (lower.includes('correlation') || lower.includes('relationship') || lower.includes('scatter') || lower.includes(' vs ')) {
    const matchedNums = matchColumnsInText(q, columns).filter((c) => c.inferredType === 'numeric');
    const xCol = matchedNums[0]?.name || numericCols[0]?.name;
    const yCol = matchedNums[1]?.name || numericCols[1]?.name || xCol;
    if (xCol && yCol) {
      return {
        intent: `Analyze correlation between ${xCol} and ${yCol}`,
        plan: {
          operation: 'correlation',
          filters,
          xColumn: xCol,
          yColumn: yCol,
          limit: 200,
          chartType: 'scatter',
          title: `${yCol} vs ${xCol} Correlation`,
        },
        followUpSuggestions: [
          `Show top 5 segments by ${yCol}`,
          `Detect outliers in ${yCol}`,
          `Show summary statistics across all numeric columns`,
        ],
      };
    }
  }

  // 3. Summary / overview / statistics
  if (
    lower.includes('summary') ||
    lower.includes('overview') ||
    lower.includes('describe') ||
    lower.includes('statistics') ||
    lower.includes('stats')
  ) {
    return {
      intent: 'Compute descriptive statistical summary across numeric columns',
      plan: {
        operation: 'summary',
        filters,
        chartType: 'bar',
        title: 'Dataset Statistical Summary',
      },
      followUpSuggestions: [
        catCols[0] && numericCols[0] ? `Show total ${numericCols[0].name} by ${catCols[0].name}` : 'Show top records',
        dateCols[0] && numericCols[0] ? `Show monthly trend of ${numericCols[0].name}` : 'Find anomalies in the dataset',
        numericCols.length >= 2 ? `Analyze correlation between ${numericCols[0].name} and ${numericCols[1].name}` : 'Check outliers',
      ],
    };
  }

  // 4. Time-series trend
  if (
    dateCols.length &&
    (lower.includes('trend') ||
      lower.includes('over time') ||
      lower.includes('monthly') ||
      lower.includes('quarterly') ||
      lower.includes('yearly') ||
      lower.includes('weekly') ||
      lower.includes('daily') ||
      lower.includes('growth'))
  ) {
    let timeBucket = 'month';
    if (lower.includes('quarter')) timeBucket = 'quarter';
    else if (lower.includes('year')) timeBucket = 'year';
    else if (lower.includes('week')) timeBucket = 'week';
    else if (lower.includes('day') || lower.includes('daily')) timeBucket = 'day';

    const metricCol = detectMetricColumn(q, columns);
    return {
      intent: `Analyze ${timeBucket}ly trend of ${agg} ${metricCol}`,
      plan: {
        operation: 'trend',
        filters: filters.length ? filters : (isFollowUp ? prevPlan.filters || [] : []),
        dateColumn: dateCols[0].name,
        timeBucket,
        metrics: [{ column: metricCol, agg, alias: metricCol }],
        limit: 36,
        chartType: chartType || 'line',
        title: `${metricCol} (${timeBucket}ly trend)`,
      },
      followUpSuggestions: [
        catCols[0] ? `Break down ${metricCol} by ${catCols[0].name}` : `Detect anomalies in ${metricCol}`,
        `What is the average ${metricCol}?`,
        `Show top 5 periods by ${metricCol}`,
      ],
    };
  }

  // 5. Group-by aggregation or scalar KPI
  const metricCol =
    isFollowUp && prevPlan?.metrics?.[0]?.column && matchColumnsInText(q, columns).filter((c) => c.inferredType === 'numeric').length === 0
      ? prevPlan.metrics[0].column
      : detectMetricColumn(q, columns);

  let groupByCol = null;
  if (
    lower.includes(' by ') ||
    lower.includes(' per ') ||
    lower.includes('each ') ||
    lower.includes('top ') ||
    lower.includes('bottom ') ||
    lower.includes('compare') ||
    lower.includes('breakdown') ||
    lower.includes('best') ||
    lower.includes('highest') ||
    lower.includes('distribution')
  ) {
    groupByCol = detectCategoryColumn(q, columns);
  } else if (isFollowUp && prevPlan?.groupBy?.length) {
    groupByCol = prevPlan.groupBy[0];
  }

  if (groupByCol) {
    return {
      intent: `Calculate ${agg} of ${metricCol} grouped by ${groupByCol}`,
      plan: {
        operation: 'aggregate',
        filters: filters.length ? filters : (isFollowUp ? prevPlan?.filters || [] : []),
        groupBy: [groupByCol],
        metrics: [{ column: metricCol, agg: agg === 'count' ? 'count' : agg, alias: agg === 'count' ? 'count' : metricCol }],
        sortBy: agg === 'count' ? 'count' : metricCol,
        sortOrder,
        limit,
        chartType: chartType || 'bar',
        title: `${agg === 'count' ? 'Record Count' : `${agg.toUpperCase()} of ${metricCol}`} by ${groupByCol}`,
      },
      followUpSuggestions: [
        `Show this as a pie chart`,
        dateCols[0] ? `Show the monthly trend of ${metricCol}` : `Detect anomalies in ${metricCol}`,
        catCols.length > 1 ? `Break down ${metricCol} by ${catCols.find((c) => c.name !== groupByCol)?.name || catCols[0].name}` : `Show summary statistics`,
      ],
    };
  }

  // Scalar KPI query (e.g. "What is the total revenue?")
  return {
    intent: `Compute overall ${agg} of ${metricCol}`,
    plan: {
      operation: 'aggregate',
      filters,
      groupBy: [],
      metrics: [{ column: metricCol, agg, alias: `${agg}_${metricCol}` }],
      chartType: chartType || 'kpi',
      title: `Overall ${agg.toUpperCase()} of ${metricCol}`,
    },
    followUpSuggestions: [
      catCols[0] ? `Break down ${metricCol} by ${catCols[0].name}` : `Show summary statistics`,
      dateCols[0] ? `Show monthly trend of ${metricCol}` : `Detect outliers in ${metricCol}`,
      catCols[0] ? `What are the top 5 ${catCols[0].name} by ${metricCol}?` : `Show raw sample rows`,
    ],
  };
}

function formatNumber(val) {
  if (typeof val !== 'number' || Number.isNaN(val)) return String(val ?? '');
  return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function synthesizeGroundedAnswer({ question, plan, result }) {
  const rows = result.rows || [];
  const summary = result.numericSummary || {};
  const op = result.operation || plan.operation;

  if (rows.length === 0) {
    return `No matching records were found for your question ("${question}"). Try broadening your filters or selecting another column.`;
  }

  if (op === 'summary') {
    const highlights = rows
      .slice(0, 4)
      .map((r) => `${r.column}: mean ${formatNumber(r.mean)}, median ${formatNumber(r.median)}, range [${formatNumber(r.min)} – ${formatNumber(r.max)}]`)
      .join('; ');
    return `Analyzed ${formatNumber(summary.matchedRows)} rows across ${rows.length} numeric columns. Key statistics: ${highlights}.`;
  }

  if (op === 'scatter') {
    const r = summary.pearsonCorrelation ?? 0;
    const strength = Math.abs(r) >= 0.7 ? 'strong' : Math.abs(r) >= 0.4 ? 'moderate' : 'weak';
    const dir = r >= 0 ? 'positive' : 'negative';
    return `Evaluated ${formatNumber(summary.matchedRows)} data points comparing ${summary.yColumn} vs ${summary.xColumn}. There is a ${strength} ${dir} Pearson correlation (r = ${r}).`;
  }

  if (op === 'outliers') {
    return `Detected ${formatNumber(summary.outlierCount)} statistical outliers in ${summary.targetColumn} outside the expected IQR range [${formatNumber(summary.iqrLowerBound)}, ${formatNumber(summary.iqrUpperBound)}] (dataset mean: ${formatNumber(summary.mean)}, std dev: ${formatNumber(summary.std)}).`;
  }

  if (op === 'trend') {
    const metric = summary.primaryMetric || 'value';
    const growth = summary.growthPct;
    const first = rows[0];
    const last = rows[rows.length - 1];
    const growthPhrase =
      growth !== null && growth !== undefined
        ? ` (${growth >= 0 ? '+' : ''}${growth}% overall change from ${first.period} to ${last.period})`
        : '';
    return `Analyzed ${formatNumber(summary.matchedRows)} records across ${rows.length} time periods for ${metric}${growthPhrase}. First period (${first.period}): ${formatNumber(first[metric])}; Latest period (${last.period}): ${formatNumber(last[metric])}.`;
  }

  if (op === 'filter_rows') {
    return `Found ${formatNumber(summary.matchedRows)} matching records (showing top ${rows.length} rows).`;
  }

  // Aggregate
  if (!plan.groupBy || plan.groupBy.length === 0) {
    const row = rows[0];
    const metricEntries = Object.entries(row)
      .filter(([k]) => k !== 'matchedRows')
      .map(([k, v]) => `${k}: ${formatNumber(v)}`)
      .join(', ');
    return `Across ${formatNumber(row.matchedRows)} matching records, the computed result is ${metricEntries}.`;
  }

  const groupCol = plan.groupBy[0];
  const primaryMetric = summary.primaryMetric || result.chartSuggestion?.yKeys?.[0];
  const top = rows[0];
  const second = rows[1];
  let answer = `Grouped ${formatNumber(summary.matchedRows)} records by ${groupCol} (${rows.length} groups shown). The leading ${groupCol} is "${top[groupCol]}" with ${primaryMetric} of ${formatNumber(top[primaryMetric])}.`;
  if (second) {
    answer += ` Runner-up is "${second[groupCol]}" at ${formatNumber(second[primaryMetric])}.`;
  }
  if (result.statisticalSummary) {
    answer += ` Across displayed groups, mean ${primaryMetric} is ${formatNumber(result.statisticalSummary.mean)} (median ${formatNumber(result.statisticalSummary.median)}).`;
  }
  return answer;
}

async function generateQueryPlan({ question, dataset, columns, conversationHistory = [], aiModelName }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = aiModelName || process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  const previousContext = conversationHistory.length
    ? {
        question: conversationHistory[conversationHistory.length - 1].question,
        plan: conversationHistory[conversationHistory.length - 1].plan,
      }
    : null;

  if (!apiKey) {
    const fallback = buildDeterministicPlan({ question, columns, previousContext });
    return {
      ...fallback,
      aiProvider: 'local-analytics',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const schemaSummary = columns.map((c) => ({
    name: c.name,
    type: c.inferredType,
    sampleValues: (c.sampleValues || []).slice(0, 3),
    ...(c.topValues ? { topValues: c.topValues.slice(0, 4).map((t) => t.value) } : {}),
  }));

  const historyText = conversationHistory
    .slice(-3)
    .map((h, idx) => `Turn ${idx + 1}: Q="${h.question}" -> Plan=${JSON.stringify(h.plan)}`)
    .join('\n');

  const prompt = `You are a senior data analytics query planner for "Ask Your Data".
Dataset: "${dataset.name}" (${dataset.rowCount} rows, ${dataset.columnCount} columns).
Columns schema:
${JSON.stringify(schemaSummary, null, 2)}

${historyText ? `Recent conversation context:\n${historyText}\n` : ''}
User question: "${question}"

Convert the user's question into a structured QueryPlan JSON that uses ONLY exact column names from the schema above.
Rules:
- Use "aggregate" for totals, averages, counts, rankings, or group-by breakdowns.
- Use "trend" when the user asks about changes over time / monthly / quarterly / yearly using a datetime column.
- Use "correlation" for relationships or scatter plots between two numeric columns.
- Use "outliers" for anomalies or unusual values.
- Use "summary" for general dataset statistics.
- Choose the best chartType ("bar", "line", "pie", "scatter", "table", or "kpi").
- Also provide 3 relevant follow-up questions.`;

  try {
    const res = await callGeminiJson({
      apiKey,
      model,
      prompt,
      schema: PLAN_RESPONSE_SCHEMA,
    });
    return {
      intent: res.parsed.intent || 'Natural language data query',
      plan: res.parsed.plan,
      followUpSuggestions: res.parsed.followUpSuggestions || [],
      aiProvider: `gemini:${model}`,
      promptTokens: res.promptTokens,
      completionTokens: res.completionTokens,
      totalTokens: res.totalTokens,
      estimatedCostUsd: estimateGeminiCost(res.promptTokens, res.completionTokens),
    };
  } catch (err) {
    await logSystemError({
      source: 'gemini',
      severity: 'WARN',
      message: `Gemini structured plan generation failed, using local fallback: ${err.message}`,
    });
    const fallback = buildDeterministicPlan({ question, columns, previousContext });
    return {
      ...fallback,
      aiProvider: 'local-analytics',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }
}

async function synthesizeAnswer({ question, datasetName, plan, result, aiProvider, aiModelName }) {
  const deterministic = synthesizeGroundedAnswer({ question, plan, result });
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = aiModelName || process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  if (!apiKey || !aiProvider.startsWith('gemini')) {
    return {
      answerText: deterministic,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const prompt = `You are a helpful business data analyst. Answer the user's question concisely and accurately using ONLY the computed results below. Never invent numbers.
Dataset: ${datasetName}
Question: ${question}
Computed Summary: ${JSON.stringify(result.numericSummary)}
Statistical Summary: ${JSON.stringify(result.statisticalSummary || {})}
Top Result Rows (max 10): ${JSON.stringify((result.rows || []).slice(0, 10))}

Return JSON: { "answer": "<2-4 clear sentences citing exact computed values and key insight>" }`;

  try {
    const res = await callGeminiJson({
      apiKey,
      model,
      prompt,
      schema: {
        type: 'OBJECT',
        properties: { answer: { type: 'STRING' } },
        required: ['answer'],
      },
    });
    return {
      answerText: res.parsed.answer || deterministic,
      promptTokens: res.promptTokens,
      completionTokens: res.completionTokens,
      totalTokens: res.totalTokens,
      estimatedCostUsd: estimateGeminiCost(res.promptTokens, res.completionTokens),
    };
  } catch (err) {
    return {
      answerText: deterministic,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }
}

module.exports = {
  generateQueryPlan,
  synthesizeAnswer,
};
