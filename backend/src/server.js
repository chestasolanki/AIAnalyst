require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const { metricsMiddleware, getServerMetrics } = require('./middleware/metrics');
const authRoutes = require('./routes/auth');
const datasetRoutes = require('./routes/datasets');
const analyticsRoutes = require('./routes/analytics');
const reportRoutes = require('./routes/reports');
const adminRoutes = require('./routes/admin');
const { logSystemError } = require('./utils/helpers');

const app = express();
const PORT = Number(process.env.PORT || 5050);

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(metricsMiddleware);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'ask-your-data-backend',
    ...getServerMetrics(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/datasets', datasetRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);

app.use((err, req, res, next) => {
  logSystemError({
    source: 'backend',
    severity: 'ERROR',
    message: err.message,
    stack: err.stack,
  });
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Ask Your Data backend listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
