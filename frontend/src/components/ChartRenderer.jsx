import React from 'react';
import {
  Box,
  Card,
  CardContent,
  Grid2,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const COLORS = ['#6366f1', '#84cc16', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#f97316'];

function formatValue(val) {
  if (typeof val === 'number') {
    return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return val === null || val === undefined ? '—' : String(val);
}

export default function ChartRenderer({ chartConfig, rows = [], height = 320, accentColor }) {
  if (!rows || rows.length === 0) {
    return (
      <Box sx={{ p: 4, textAlign: 'center', color: 'text.secondary' }}>
        <Typography variant="body2">No data rows available to visualize.</Typography>
      </Box>
    );
  }

  const chartType = (chartConfig?.chartType || 'bar').toLowerCase();
  const xKey = chartConfig?.xKey || Object.keys(rows[0])[0];
  const yKeys =
    chartConfig?.yKeys && chartConfig.yKeys.length > 0
      ? chartConfig.yKeys
      : Object.keys(rows[0]).filter((k) => k !== xKey && typeof rows[0][k] === 'number');

  if (chartType === 'kpi') {
    const firstRow = rows[0] || {};
    const entries = Object.entries(firstRow);
    return (
      <Grid2 container spacing={2}>
        {entries.map(([key, val], idx) => (
          <Grid2 size={{ xs: 12, sm: 6, md: 3 }} key={key}>
            <Card sx={{ borderLeft: `4px solid ${COLORS[idx % COLORS.length]}` }}>
              <CardContent>
                <Typography variant="caption" color="text.secondary" sx={{ textTransform: 'uppercase', fontWeight: 600 }}>
                  {key.replace(/_/g, ' ')}
                </Typography>
                <Typography variant="h5" sx={{ mt: 0.5, fontWeight: 700 }}>
                  {formatValue(val)}
                </Typography>
              </CardContent>
            </Card>
          </Grid2>
        ))}
      </Grid2>
    );
  }

  if (chartType === 'table') {
    const headers = Object.keys(rows[0]);
    return (
      <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: height + 60, width: '100%', overflowX: 'auto' }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              {headers.map((h) => (
                <TableCell key={h} sx={{ fontWeight: 700, bgcolor: '#f1f5f9' }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(0, 100).map((r, i) => (
              <TableRow key={i} hover>
                {headers.map((h) => (
                  <TableCell key={h}>{formatValue(r[h])}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    );
  }

  if (chartType === 'pie') {
    const metricKey = yKeys[0] || Object.keys(rows[0])[1];
    const pieData = rows.slice(0, 10).map((r) => ({
      name: String(r[xKey] ?? 'Unknown'),
      value: Number(r[metricKey]) || 0,
    }));
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            outerRadius={Math.min(110, height / 2.8)}
            innerRadius={Math.min(48, height / 6)}
            paddingAngle={2}
            label={({ name, percent }) => `${name} (${(percent * 100).toFixed(1)}%)`}
          >
            {pieData.map((_, idx) => (
              <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => formatValue(v)} />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  if (chartType === 'area') {
    const primaryStroke = accentColor || '#ef4444';
    return (
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={rows} margin={{ top: 12, right: 20, left: 0, bottom: 8 }}>
          <defs>
            <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={primaryStroke} stopOpacity={0.22} />
              <stop offset="95%" stopColor={primaryStroke} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
          <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#64748b' }} />
          <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
          <Tooltip formatter={(v) => formatValue(v)} />
          <Legend />
          {yKeys.map((k, idx) => (
            <Area
              key={k}
              type="monotone"
              dataKey={k}
              stroke={idx === 0 ? primaryStroke : COLORS[(idx + 1) % COLORS.length]}
              strokeWidth={2.2}
              fillOpacity={idx === 0 ? 1 : 0.12}
              fill={idx === 0 ? 'url(#areaGrad)' : COLORS[(idx + 1) % COLORS.length]}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    );
  }

  if (chartType === 'line') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} margin={{ top: 12, right: 20, left: 8, bottom: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey={xKey} tick={{ fontSize: 12 }} />
          <YAxis tick={{ fontSize: 12 }} />
          <Tooltip formatter={(v) => formatValue(v)} />
          <Legend />
          {yKeys.map((k, idx) => (
            <Line
              key={k}
              type="monotone"
              dataKey={k}
              stroke={COLORS[idx % COLORS.length]}
              strokeWidth={2.5}
              dot={{ r: 3 }}
              activeDot={{ r: 6 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (chartType === 'scatter') {
    const yKey = yKeys[0] || Object.keys(rows[0])[1];
    return (
      <ResponsiveContainer width="100%" height={height}>
        <ScatterChart margin={{ top: 12, right: 20, left: 8, bottom: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis type="number" dataKey={xKey} name={xKey} tick={{ fontSize: 12 }} />
          <YAxis type="number" dataKey={yKey} name={yKey} tick={{ fontSize: 12 }} />
          <Tooltip cursor={{ strokeDasharray: '3 3' }} formatter={(v) => formatValue(v)} />
          <Legend />
          <Scatter name={`${yKey} vs ${xKey}`} data={rows} fill="#6366f1" />
        </ScatterChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 12, right: 20, left: 8, bottom: 20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey={xKey} tick={{ fontSize: 12 }} />
        <YAxis tick={{ fontSize: 12 }} />
        <Tooltip formatter={(v) => formatValue(v)} />
        <Legend />
        {yKeys.map((k, idx) => (
          <Bar key={k} dataKey={k} fill={COLORS[idx % COLORS.length]} radius={[6, 6, 0, 0]} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
