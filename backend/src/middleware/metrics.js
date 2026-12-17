const recentLatencies = [];
const MAX_SAMPLES = 200;
let totalRequests = 0;
let serverErrors = 0;
const startedAt = Date.now();

function metricsMiddleware(req, res, next) {
  const start = process.hrtime.bigint();
  totalRequests += 1;

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    recentLatencies.push(Math.round(durationMs * 100) / 100);
    if (recentLatencies.length > MAX_SAMPLES) {
      recentLatencies.shift();
    }
    if (res.statusCode >= 500) {
      serverErrors += 1;
    }
  });

  next();
}

function getServerMetrics() {
  const sorted = [...recentLatencies].sort((a, b) => a - b);
  const avg = sorted.length ? sorted.reduce((acc, v) => acc + v, 0) / sorted.length : 0;
  const p95Idx = sorted.length ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    totalRequests,
    serverErrors,
    avgResponseTimeMs: Math.round(avg * 100) / 100,
    p95ResponseTimeMs: sorted.length ? sorted[p95Idx] : 0,
    memoryUsageMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
  };
}

module.exports = {
  metricsMiddleware,
  getServerMetrics,
};
