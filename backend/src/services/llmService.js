const { ChatGroq } = require('@langchain/groq');
const { ChatPromptTemplate, MessagesPlaceholder } = require('@langchain/core/prompts');
const { HumanMessage, AIMessage } = require('@langchain/core/messages');
const { z } = require('zod');
const { logSystemError } = require('../utils/helpers');

const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_COST_PER_1M_INPUT = 0.59;
const GROQ_COST_PER_1M_OUTPUT = 0.79;

function estimateGroqCost(promptTokens = 0, completionTokens = 0) {
  const cost =
    (promptTokens / 1_000_000) * GROQ_COST_PER_1M_INPUT +
    (completionTokens / 1_000_000) * GROQ_COST_PER_1M_OUTPUT;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function resolveGroqModel(aiModelName) {
  const envModel = (process.env.GROQ_MODEL || '').trim();
  if (envModel) return envModel;
  const candidate = (aiModelName || '').trim();
  if (!candidate || candidate.startsWith('gemini')) {
    return DEFAULT_GROQ_MODEL;
  }
  return candidate;
}

// Strict Zod schema compatible with Groq structured_output JSON schema (no .optional() / .nullable() / anyOf)
const GroqQueryPlanZodSchema = z.object({
  intent: z.string().describe('Concise natural-language summary of the user analytical intent'),
  plan: z.object({
    operation: z.enum(['aggregate', 'trend', 'summary', 'correlation', 'outliers', 'filter_rows', 'unsupported']),
    limitationReason: z.string(),
    filters: z.array(
      z.object({
        column: z.string(),
        operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains']),
        value: z.string(),
      })
    ),
    groupBy: z.array(z.string()),
    metrics: z.array(
      z.object({
        column: z.string(),
        agg: z.enum(['sum', 'avg', 'mean', 'count', 'min', 'max', 'median']),
        alias: z.string(),
      })
    ),
    dateColumn: z.string(),
    timeBucket: z.enum(['day', 'week', 'month', 'quarter', 'year']),
    xColumn: z.string(),
    yColumn: z.string(),
    targetColumn: z.string(),
    sortBy: z.string(),
    sortOrder: z.enum(['asc', 'desc']),
    limit: z.number().int(),
    chartType: z.enum(['bar', 'line', 'pie', 'scatter', 'table', 'kpi']),
    title: z.string(),
  }),
  followUpSuggestions: z.array(z.string()),
});

const PlanValidationZodSchema = z.object({
  operation: z.enum(['aggregate', 'trend', 'summary', 'correlation', 'outliers', 'filter_rows', 'unsupported']),
  limitationReason: z.string().optional().nullable(),
  filters: z
    .array(
      z.object({
        column: z.string(),
        operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains']),
        value: z.string(),
      })
    )
    .optional()
    .default([]),
  groupBy: z.array(z.string()).optional().default([]),
  metrics: z
    .array(
      z.object({
        column: z.string(),
        agg: z.enum(['sum', 'avg', 'mean', 'count', 'min', 'max', 'median']),
        alias: z.string().optional(),
      })
    )
    .optional()
    .default([]),
  dateColumn: z.string().optional().nullable(),
  timeBucket: z.enum(['day', 'week', 'month', 'quarter', 'year']).optional().nullable(),
  xColumn: z.string().optional().nullable(),
  yColumn: z.string().optional().nullable(),
  targetColumn: z.string().optional().nullable(),
  sortBy: z.string().optional().nullable(),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
  limit: z.number().int().min(1).max(200).optional().default(15),
  chartType: z.enum(['bar', 'line', 'pie', 'scatter', 'table', 'kpi']).optional().default('bar'),
  title: z.string().optional().nullable(),
});

const AnswerZodSchema = z.object({
  answer: z.string().describe('2-4 clear sentences citing only exact computed values and key insights'),
});

function matchColumnsInText(text, columns) {
  const lower = text.toLowerCase();
  const sorted = [...columns].sort((a, b) => b.name.length - a.name.length);
  const matched = [];
  for (const col of sorted) {
    const colLow = col.name.toLowerCase();
    const spaced = colLow.replace(/_/g, ' ');
    const camelSpaced = col.name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    if (lower.includes(colLow) || lower.includes(spaced) || lower.includes(camelSpaced)) {
      matched.push(col);
    }
  }
  return matched;
}

function detectUnsupportedQuestion(question, columns) {
  const lower = question.toLowerCase();
  const colNames = columns.map((c) => c.name);
  const colLowerSet = new Set(colNames.map((n) => n.toLowerCase()));
  const hasColLike = (keywords) => keywords.some((kw) => colNames.some((c) => c.toLowerCase().includes(kw)));

  // 1. PII / sensitive personal info guardrail
  const piiKeywords = [
    'ssn',
    'social security',
    'home address',
    'street address',
    'phone number',
    'personal email',
    'email address',
    'date of birth',
    'birth date',
    'bank account',
    'medical',
    'disability',
    'religion',
    'ethnicity',
    'password',
    'credit card',
  ];
  if (piiKeywords.some((kw) => lower.includes(kw))) {
    return {
      limitationReason:
        'Privacy & Data Limitation: This dataset contains only anonymized synthetic records and does not store personal contact information, government IDs, or sensitive demographic PII. No personal data was exposed or invented.',
    };
  }

  // 2. Forecasting / external predictions / subjective questions
  if (
    lower.includes('predict') ||
    lower.includes('forecast') ||
    lower.includes('next year') ||
    lower.includes('who should be fired') ||
    lower.includes('who should we lay off') ||
    lower.includes('stock price') ||
    lower.includes('weather')
  ) {
    return {
      limitationReason: `Unsupported Analytical Scope: This interface computes deterministic aggregations, trends, and correlations strictly over the uploaded rows. It cannot forecast future external events or make subjective HR decisions. Available columns: ${colNames.join(', ')}.`,
    };
  }

  // 3. Explicit domain concepts absent from the selected dataset schema
  const conceptChecks = [
    { terms: ['salary', 'salaries', 'compensation', 'pay ', 'payroll', 'wage', 'bonus', 'equity'], colHints: ['salary', 'compensation', 'payroll', 'wage', 'bonus', 'equity'] },
    { terms: ['attrition', 'turnover', 'resigned', 'termination', 'laid off'], colHints: ['attrition', 'turnover', 'resign', 'churn'] },
    { terms: ['revenue', 'profit', 'sales'], colHints: ['revenue', 'profit', 'sales', 'mrr', 'amount', 'price'] },
    { terms: ['age ', 'ages', 'gender', 'pronoun'], colHints: ['age', 'gender'] },
  ];

  for (const check of conceptChecks) {
    if (check.terms.some((t) => lower.includes(t)) && !hasColLike(check.colHints)) {
      return {
        limitationReason: `Unsupported Question — Missing Field: The question asks about "${check.terms.find((t) => lower.includes(t)).trim()}", which is not present in this dataset. Available columns are: ${colNames.join(', ')}.`,
      };
    }
  }

  // Also catch if the user asks for something with zero column/keyword overlap and no generic summary/overview intent
  const matchedCols = matchColumnsInText(question, columns);
  const genericWords = ['headcount', 'employee', 'employees', 'people', 'summary', 'overview', 'stats', 'statistics', 'describe', 'outliers', 'anomalies', 'correlation', 'trend', 'row', 'records', 'that', 'chart', 'pie', 'bar'];
  if (matchedCols.length === 0 && !genericWords.some((w) => lower.includes(w))) {
    // Check if any column substring appears
    const anySubstring = [...colLowerSet].some((c) => lower.includes(c.slice(0, 4)));
    if (!anySubstring) {
      return {
        limitationReason: `Unsupported Question: Could not map your question to any available columns in this dataset (${colNames.join(', ')}). Please rephrase using the dataset's fields.`,
      };
    }
  }

  return null;
}

function detectMetricColumn(text, columns) {
  const matched = matchColumnsInText(text, columns).filter((c) => c.inferredType === 'numeric');
  if (matched.length) return matched[0].name;

  const lower = text.toLowerCase();
  const numericCols = columns.filter((c) => c.inferredType === 'numeric');
  const synonyms = [
    ['training', ['training', 'completion', 'course']],
    ['tenure', ['tenure', 'years', 'experience']],
    ['attendance', ['attendance', 'present', 'absent']],
    ['performance', ['performance', 'rating']],
    ['engagement', ['engagement', 'morale']],
    ['revenue', ['revenue', 'sales', 'income', 'turnover', 'amount', 'mrr', 'arr']],
    ['profit', ['profit', 'margin', 'net', 'earnings']],
    ['units', ['units', 'quantity', 'qty', 'volume', 'sold']],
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
  const hints = ['team', 'location', 'role', 'category', 'product', 'region', 'country', 'segment', 'channel', 'department', 'plan', 'status', 'city'];
  for (const h of hints) {
    if (lower.includes(h)) {
      const hit = catCols.find((c) => c.name.toLowerCase().includes(h));
      if (hit) return hit.name;
    }
  }
  return catCols[0]?.name || null;
}

function shouldDefaultToAverage(metricColName, questionLower) {
  const colLow = (metricColName || '').toLowerCase();
  if (questionLower.includes('total ') || questionLower.includes('sum ')) return false;
  return (
    colLow.includes('pct') ||
    colLow.includes('rate') ||
    colLow.includes('score') ||
    colLow.includes('tenure') ||
    colLow.includes('attendance') ||
    colLow.includes('satisfaction') ||
    colLow.includes('hours')
  );
}

function buildDeterministicPlan({ question, columns, previousContext }) {
  const q = question.trim();
  const lower = q.toLowerCase();
  const numericCols = columns.filter((c) => c.inferredType === 'numeric');
  const catCols = columns.filter((c) => c.inferredType === 'categorical');
  const dateCols = columns.filter((c) => c.inferredType === 'datetime');

  const unsupported = detectUnsupportedQuestion(q, columns);
  if (unsupported) {
    return {
      intent: 'Unsupported or out-of-scope question detected',
      plan: {
        operation: 'unsupported',
        limitationReason: unsupported.limitationReason,
        filters: [],
        groupBy: [],
        metrics: [],
        chartType: 'table',
        title: 'Question Outside Dataset Scope',
      },
      followUpSuggestions: [
        catCols[0] ? `What is the headcount by ${catCols[0].name}?` : 'Show dataset summary statistics',
        numericCols[0] && catCols[0] ? `What is the average ${numericCols[0].name} by ${catCols[0].name}?` : 'Show summary statistics',
        numericCols[1] && catCols[0] ? `Compare ${numericCols[1].name} by ${catCols[0].name}` : 'Detect outliers',
      ],
    };
  }

  const prevPlan = previousContext?.plan || null;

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

  const isFollowUp =
    prevPlan &&
    prevPlan.operation !== 'unsupported' &&
    (lower.startsWith('now ') ||
      lower.startsWith('what about') ||
      lower.startsWith('and ') ||
      lower.includes('that') ||
      lower.includes('those') ||
      lower.includes('break it down') ||
      lower.includes('show as'));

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

  const isHeadcountQuery =
    lower.includes('headcount') ||
    lower.includes('how many') ||
    lower.includes('number of employee') ||
    lower.includes('employee count');

  let agg = null;
  if (isHeadcountQuery || lower.includes('count')) agg = 'count';
  else if (lower.includes('average') || lower.includes('avg') || lower.includes('mean')) agg = 'avg';
  else if (lower.includes('median')) agg = 'median';
  else if (lower.includes('minimum') || lower.includes('min ')) agg = 'min';
  else if (
    (lower.includes('maximum') || lower.includes('max ')) &&
    !lower.includes('which ') &&
    !lower.includes('generated')
  ) {
    agg = 'max';
  }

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
        catCols[0] ? `Compare average ${target} by ${catCols[0].name}` : `Show summary`,
        `What is the overall average ${target}?`,
      ],
    };
  }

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
          catCols[0] ? `Show average ${yCol} by ${catCols[0].name}` : `Show summary statistics`,
          `Detect outliers in ${yCol}`,
          `Show summary statistics across all numeric columns`,
        ],
      };
    }
  }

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
        catCols[0] ? `What is the headcount by ${catCols[0].name}?` : 'Show top records',
        numericCols[0] && catCols[0] ? `What is the average ${numericCols[0].name} by ${catCols[0].name}?` : 'Find anomalies',
        numericCols.length >= 2 ? `Analyze correlation between ${numericCols[0].name} and ${numericCols[1].name}` : 'Check outliers',
      ],
    };
  }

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
    const resolvedAgg = agg || (shouldDefaultToAverage(metricCol, lower) ? 'avg' : 'sum');
    return {
      intent: `Analyze ${timeBucket}ly trend of ${resolvedAgg} ${metricCol}`,
      plan: {
        operation: 'trend',
        filters: filters.length ? filters : isFollowUp ? prevPlan.filters || [] : [],
        dateColumn: dateCols[0].name,
        timeBucket,
        metrics: [{ column: metricCol, agg: resolvedAgg, alias: metricCol }],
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

  const metricCol = isHeadcountQuery
    ? columns.find((c) => c.name.toLowerCase().includes('id'))?.name || columns[0]?.name
    : isFollowUp && prevPlan?.metrics?.[0]?.column && matchColumnsInText(q, columns).filter((c) => c.inferredType === 'numeric').length === 0
    ? prevPlan.metrics[0].column
    : detectMetricColumn(q, columns);

  const resolvedAgg = agg || (shouldDefaultToAverage(metricCol, lower) ? 'avg' : 'sum');
  const metricAlias = resolvedAgg === 'count' ? (isHeadcountQuery ? 'headcount' : 'count') : metricCol;

  let groupByCol = null;
  if (
    lower.includes(' by ') ||
    lower.includes(' per ') ||
    lower.includes('each ') ||
    lower.includes('which ') ||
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
      intent: `Calculate ${resolvedAgg} of ${metricCol} grouped by ${groupByCol}`,
      plan: {
        operation: 'aggregate',
        filters: filters.length ? filters : isFollowUp ? prevPlan?.filters || [] : [],
        groupBy: [groupByCol],
        metrics: [{ column: metricCol, agg: resolvedAgg, alias: metricAlias }],
        sortBy: metricAlias,
        sortOrder,
        limit,
        chartType: chartType || 'bar',
        title: `${resolvedAgg === 'count' ? (isHeadcountQuery ? 'Headcount' : 'Record Count') : `${resolvedAgg.toUpperCase()} of ${metricCol}`} by ${groupByCol}`,
      },
      followUpSuggestions: [
        `Show this as a pie chart`,
        catCols.length > 1
          ? `Compare ${resolvedAgg === 'count' ? 'headcount' : metricCol} by ${catCols.find((c) => c.name !== groupByCol)?.name || catCols[0].name}`
          : `Show summary statistics`,
        numericCols[0] ? `Detect outliers in ${numericCols[0].name}` : `Show summary statistics`,
      ],
    };
  }

  return {
    intent: `Compute overall ${resolvedAgg} of ${metricCol}`,
    plan: {
      operation: 'aggregate',
      filters,
      groupBy: [],
      metrics: [{ column: metricCol, agg: resolvedAgg, alias: `${resolvedAgg}_${metricCol}` }],
      chartType: chartType || 'kpi',
      title: `Overall ${resolvedAgg.toUpperCase()} of ${metricCol}`,
    },
    followUpSuggestions: [
      catCols[0] ? `Break down ${isHeadcountQuery ? 'headcount' : metricCol} by ${catCols[0].name}` : `Show summary statistics`,
      catCols[1] ? `Compare ${metricCol} by ${catCols[1].name}` : `Detect outliers in ${metricCol}`,
      `Show summary statistics across all numeric columns`,
    ],
  };
}

function buildSqlAndCalculationExplanation(plan, datasetName, matchedRows = 0) {
  const tableName = (datasetName || 'dataset')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

  if (plan.operation === 'unsupported') {
    return {
      sqlQuery: '-- Query blocked by schema/privacy validation (no SQL executed)',
      calculationExplanation: plan.limitationReason || 'Question is outside the supported dataset schema.',
    };
  }

  const whereParts = (plan.filters || []).map((f) => {
    const opMap = { eq: '=', neq: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=', contains: 'LIKE' };
    const sqlOp = opMap[f.operator] || '=';
    const sqlVal = f.operator === 'contains' ? `'%${f.value}%'` : `'${f.value}'`;
    return `${f.column} ${sqlOp} ${sqlVal}`;
  });
  const whereClause = whereParts.length ? ` WHERE ${whereParts.join(' AND ')}` : '';

  if (plan.operation === 'summary') {
    return {
      sqlQuery: `SELECT column_name, COUNT(*), AVG(val), MIN(val), MAX(val) FROM ${tableName}${whereClause};`,
      calculationExplanation: `Deterministic Pandas Summary: Computed count, sum, mean, median, std dev, min, and max across ${matchedRows} rows.`,
    };
  }

  if (plan.operation === 'correlation') {
    return {
      sqlQuery: `SELECT CORR(${plan.xColumn}, ${plan.yColumn}) AS pearson_r FROM ${tableName}${whereClause};`,
      calculationExplanation: `Deterministic Pearson Correlation: Paired ${plan.xColumn} and ${plan.yColumn} across ${matchedRows} valid rows and computed Pearson r.`,
    };
  }

  if (plan.operation === 'outliers') {
    return {
      sqlQuery: `SELECT * FROM ${tableName}${whereClause} WHERE ${plan.targetColumn} < (Q1 - 1.5*IQR) OR ${plan.targetColumn} > (Q3 + 1.5*IQR);`,
      calculationExplanation: `Deterministic IQR Outlier Detection: Computed Q1, Q3, and IQR = Q3 - Q1 on ${plan.targetColumn} and flagged records outside [Q1 - 1.5×IQR, Q3 + 1.5×IQR].`,
    };
  }

  if (plan.operation === 'trend') {
    const metric = plan.metrics?.[0];
    const fn = metric?.agg === 'avg' ? 'AVG' : (metric?.agg || 'SUM').toUpperCase();
    const alias = metric?.alias || metric?.column || 'value';
    return {
      sqlQuery: `SELECT DATE_TRUNC('${plan.timeBucket || 'month'}', ${plan.dateColumn}) AS period, ${fn}(${metric?.column || '*'}) AS ${alias} FROM ${tableName}${whereClause} GROUP BY period ORDER BY period ASC LIMIT ${plan.limit || 36};`,
      calculationExplanation: `Deterministic Time-Series Aggregation: Bucketed ${matchedRows} rows by ${plan.timeBucket || 'month'} on ${plan.dateColumn} and computed ${fn}(${metric?.column || '*'}).`,
    };
  }

  if (plan.operation === 'filter_rows') {
    return {
      sqlQuery: `SELECT * FROM ${tableName}${whereClause} LIMIT ${plan.limit || 25};`,
      calculationExplanation: `Deterministic Filter: Returned up to ${plan.limit || 25} matching rows from ${matchedRows} records.`,
    };
  }

  // aggregate
  const selectMetrics = (plan.metrics || []).map((m) => {
    const fn = m.agg === 'avg' ? 'AVG' : m.agg.toUpperCase();
    const alias = m.alias || `${m.agg}_${m.column}`;
    return `${fn}(${m.column}) AS ${alias}`;
  });
  const groupCols = plan.groupBy || [];
  const selectClause = [...groupCols, ...selectMetrics].join(', ') || '*';
  const groupClause = groupCols.length ? ` GROUP BY ${groupCols.join(', ')}` : '';
  const orderCol = plan.sortBy || (plan.metrics?.[0]?.alias || plan.metrics?.[0]?.column);
  const orderClause = groupCols.length && orderCol ? ` ORDER BY ${orderCol} ${(plan.sortOrder || 'desc').toUpperCase()}` : '';
  const limitClause = groupCols.length ? ` LIMIT ${plan.limit || 15}` : '';

  return {
    sqlQuery: `SELECT ${selectClause} FROM ${tableName}${whereClause}${groupClause}${orderClause}${limitClause};`,
    calculationExplanation: groupCols.length
      ? `Deterministic Aggregation: Grouped ${matchedRows} rows by ${groupCols.join(', ')}, calculated ${selectMetrics.join(', ')}, and sorted ${(plan.sortOrder || 'desc').toUpperCase()}.`
      : `Deterministic Scalar Aggregation: Computed ${selectMetrics.join(', ')} across all ${matchedRows} matching rows.`,
  };
}

function formatNumber(val) {
  if (typeof val !== 'number' || Number.isNaN(val)) return String(val ?? '');
  return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function synthesizeGroundedAnswer({ question, plan, result }) {
  if (plan.operation === 'unsupported') {
    return plan.limitationReason || 'This question cannot be answered from the uploaded dataset.';
  }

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

function createGroqChatModel(modelName) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  return new ChatGroq({
    apiKey,
    model: modelName,
    temperature: 0.1,
  });
}

function extractLangChainUsage(rawMessage) {
  const usage = rawMessage?.usage_metadata || rawMessage?.response_metadata?.tokenUsage || {};
  const promptTokens = usage.input_tokens ?? usage.promptTokens ?? 0;
  const completionTokens = usage.output_tokens ?? usage.completionTokens ?? 0;
  const totalTokens = usage.total_tokens ?? usage.totalTokens ?? promptTokens + completionTokens;
  return {
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostUsd: estimateGroqCost(promptTokens, completionTokens),
  };
}

async function generateQueryPlan({ question, dataset, columns, conversationHistory = [], aiModelName }) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  const model = resolveGroqModel(aiModelName);

  // Enforce deterministic PII / unsupported-column guardrail first
  const preCheck = detectUnsupportedQuestion(question, columns);
  if (preCheck) {
    const fallback = buildDeterministicPlan({ question, columns, previousContext: null });
    return {
      ...fallback,
      aiProvider: 'guardrail-validation',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }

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

  const historyMessages = [];
  for (const turn of conversationHistory.slice(-3)) {
    historyMessages.push(new HumanMessage(turn.question));
    historyMessages.push(new AIMessage(JSON.stringify(turn.plan || {})));
  }

  const promptTemplate = ChatPromptTemplate.fromMessages([
    [
      'system',
      `You are a senior data analytics query planner for "Ask Your Data" powered by LangChain + Groq.
Dataset: "{datasetName}" ({rowCount} rows, {columnCount} columns).
Columns schema:
{schemaJson}

Convert the user's question into a structured QueryPlan JSON using ONLY exact column names from the schema above.
Rules:
- If the question asks for a field/metric not present in the schema, personal/PII data, or predictions not derivable from the dataset, set operation="unsupported" and explain why in limitationReason. Never substitute an unrelated column.
- Use "aggregate" for headcount ("count"), totals ("sum"), averages ("avg" — always prefer "avg" for rates, percentages, scores, tenure, and attendance), rankings, or group-by breakdowns.
- Use "trend" when asking about changes over time using a datetime column.
- Use "correlation" for relationships or scatter plots between two numeric columns.
- Use "outliers" for anomalies or unusual values.
- Use "summary" for general dataset statistics.
- For unused string fields (limitationReason, dateColumn, xColumn, yColumn, targetColumn, sortBy), output "". Default timeBucket to "month", limit to 15, sortOrder to "desc" (for rankings/highest), and choose the best chartType ("bar", "line", "pie", "scatter", "table", or "kpi").
- Provide 3 relevant follow-up questions in followUpSuggestions.`,
    ],
    new MessagesPlaceholder('history'),
    ['human', '{question}'],
  ]);

  try {
    const llm = createGroqChatModel(model);
    const structuredLlm = llm.withStructuredOutput(GroqQueryPlanZodSchema, { includeRaw: true });
    const chain = promptTemplate.pipe(structuredLlm);

    const response = await chain.invoke({
      datasetName: dataset.name,
      rowCount: dataset.rowCount,
      columnCount: dataset.columnCount,
      schemaJson: JSON.stringify(schemaSummary, null, 2),
      history: historyMessages,
      question,
    });

    const parsed = response.parsed;
    const usage = extractLangChainUsage(response.raw);

    return {
      intent: parsed.intent || 'Natural language data query',
      plan: parsed.plan,
      followUpSuggestions: parsed.followUpSuggestions || [],
      aiProvider: `langchain-groq:${model}`,
      ...usage,
    };
  } catch (err) {
    await logSystemError({
      source: 'langchain-groq',
      severity: 'WARN',
      message: `LangChain Groq query planning failed, using local fallback: ${err.message}`,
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

function validateQueryPlan(rawPlan, columns) {
  const normalized = {
    ...rawPlan,
    limitationReason: rawPlan?.limitationReason || null,
    dateColumn: rawPlan?.dateColumn || null,
    xColumn: rawPlan?.xColumn || null,
    yColumn: rawPlan?.yColumn || null,
    targetColumn: rawPlan?.targetColumn || null,
    sortBy: rawPlan?.sortBy || null,
    title: rawPlan?.title || null,
    limit: Math.max(1, Math.min(Number(rawPlan?.limit || 15), 200)),
  };

  const parsed = PlanValidationZodSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new Error(`Invalid query plan structure: ${parsed.error.issues.map((i) => i.message).join(', ')}`);
  }

  const plan = parsed.data;
  if (plan.operation === 'unsupported') {
    return plan;
  }

  const validCols = new Set((columns || []).map((c) => c.name));
  const fallbackCol = columns?.[0]?.name || null;

  for (const g of plan.groupBy || []) {
    if (!validCols.has(g)) {
      throw new Error(`Query plan references unknown groupBy column "${g}"`);
    }
  }
  for (const m of plan.metrics || []) {
    if (m.agg === 'count' && m.column === '*' && fallbackCol) {
      m.column = fallbackCol;
      if (!m.alias) m.alias = 'count';
    } else if (!validCols.has(m.column)) {
      throw new Error(`Query plan references unknown metric column "${m.column}"`);
    }
  }
  for (const f of plan.filters || []) {
    if (!validCols.has(f.column)) {
      throw new Error(`Query plan references unknown filter column "${f.column}"`);
    }
  }

  if (plan.operation === 'trend') {
    if (plan.dateColumn && !validCols.has(plan.dateColumn)) {
      throw new Error(`Query plan references unknown dateColumn "${plan.dateColumn}"`);
    }
  } else {
    plan.dateColumn = null;
  }

  if (plan.operation === 'correlation') {
    if (plan.xColumn && !validCols.has(plan.xColumn)) {
      throw new Error(`Query plan references unknown xColumn "${plan.xColumn}"`);
    }
    if (plan.yColumn && !validCols.has(plan.yColumn)) {
      throw new Error(`Query plan references unknown yColumn "${plan.yColumn}"`);
    }
  } else {
    plan.xColumn = null;
    plan.yColumn = null;
  }

  if (plan.operation === 'outliers' || plan.operation === 'summary') {
    if (plan.targetColumn && !validCols.has(plan.targetColumn)) {
      throw new Error(`Query plan references unknown targetColumn "${plan.targetColumn}"`);
    }
  } else {
    plan.targetColumn = null;
  }

  return plan;
}

async function synthesizeAnswer({ question, datasetName, plan, result, aiProvider, aiModelName }) {
  if (plan.operation === 'unsupported') {
    return {
      answerText: plan.limitationReason || 'This question cannot be answered from the dataset.',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const deterministic = synthesizeGroundedAnswer({ question, plan, result });
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  const model = resolveGroqModel(aiModelName);

  if (!apiKey || !String(aiProvider).includes('groq')) {
    return {
      answerText: deterministic,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const promptTemplate = ChatPromptTemplate.fromMessages([
    [
      'system',
      `You are a helpful people & business data analyst. Answer the user's question concisely and accurately using ONLY the computed results provided. Never invent numbers or expose personal information.`,
    ],
    [
      'human',
      `Dataset: {datasetName}
Question: {question}
Computed Summary: {numericSummary}
Statistical Summary: {statisticalSummary}
Top Result Rows (max 10): {topRows}`,
    ],
  ]);

  try {
    const llm = createGroqChatModel(model);
    const structuredLlm = llm.withStructuredOutput(AnswerZodSchema, { includeRaw: true });
    const chain = promptTemplate.pipe(structuredLlm);

    const response = await chain.invoke({
      datasetName,
      question,
      numericSummary: JSON.stringify(result.numericSummary || {}),
      statisticalSummary: JSON.stringify(result.statisticalSummary || {}),
      topRows: JSON.stringify((result.rows || []).slice(0, 10)),
    });

    const usage = extractLangChainUsage(response.raw);
    return {
      answerText: response.parsed?.answer || deterministic,
      ...usage,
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
  DEFAULT_GROQ_MODEL,
  generateQueryPlan,
  validateQueryPlan,
  buildSqlAndCalculationExplanation,
  synthesizeAnswer,
};
