import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid2,
  LinearProgress,
  Stack,
  Typography,
} from '@mui/material';
import PeopleIcon from '@mui/icons-material/People';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import BoltIcon from '@mui/icons-material/Bolt';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord';
import api from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import ChartRenderer from '../../components/ChartRenderer';

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function AdminOverviewPage() {
  const [data, setData] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([api.get('/admin/overview'), api.get('/admin/system-health')])
      .then(([ovRes, sysRes]) => {
        setData(ovRes.data);
        setHealth(sysRes.data);
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load admin overview'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress color="error" />
      </Box>
    );
  }

  const s = data?.stats || {};
  const totalQ = s.totalQueries || 0;
  const failedQ = s.failedQueries || 0;
  const successRate = totalQ > 0 ? Math.round(((totalQ - failedQ) / totalQ) * 1000) / 10 : 100;

  const backend = health?.backend || {};
  const db = health?.database || {};
  const py = health?.pythonAnalytics || {};
  const allOperational = backend.status === 'HEALTHY' && db.status === 'CONNECTED';

  const kpiCards = [
    {
      label: 'TOTAL REGISTERED USERS',
      value: (s.totalUsers ?? 0).toLocaleString(),
      badge: `${s.activeUsers ?? 0} active`,
      badgeBg: '#dcfce7',
      badgeColor: '#15803d',
      icon: <PeopleIcon fontSize="small" />,
      iconBg: '#eff6ff',
      iconColor: '#3b82f6',
    },
    {
      label: 'ACTIVE DATASETS',
      value: (s.totalDatasets ?? 0).toLocaleString(),
      badge: 'Storage synced',
      badgeBg: '#f0fdf4',
      badgeColor: '#15803d',
      icon: <VerifiedUserIcon fontSize="small" />,
      iconBg: '#f7fee7',
      iconColor: '#65a30d',
    },
    {
      label: 'QUERIES EXECUTED',
      value: totalQ.toLocaleString(),
      badge: `${failedQ} failed`,
      badgeBg: failedQ > 0 ? '#fef2f2' : '#f1f5f9',
      badgeColor: failedQ > 0 ? '#dc2626' : '#475569',
      icon: <QueryStatsIcon fontSize="small" />,
      iconBg: '#fffbeb',
      iconColor: '#d97706',
    },
    {
      label: 'SYSTEM SUCCESS RATE',
      value: `${successRate}%`,
      badge: `$${(s.estimatedCostUsd ?? 0).toFixed(4)} API`,
      badgeBg: '#fef2f2',
      badgeColor: '#e11d48',
      icon: <BoltIcon fontSize="small" />,
      iconBg: '#fef2f2',
      iconColor: '#ef4444',
    },
  ];

  const memPct = Math.min(100, Math.round(((backend.memoryUsageMb || 64) / 512) * 100));
  const dbPct = Math.min(100, Math.max(8, Math.round(((db.latencyMs || 5) / 100) * 100)));
  const pyPct = Math.min(100, Math.max(10, Math.round(((py.latencyMs || 10) / 100) * 100)));

  const resourceBars = [
    {
      label: 'Backend Memory Usage',
      detail: `${backend.memoryUsageMb ?? 0} MB / 512 MB`,
      value: memPct,
      color: '#ef4444',
    },
    {
      label: `Database (${db.provider || 'SQL'})`,
      detail: `${db.latencyMs ?? 0} ms latency`,
      value: dbPct,
      color: '#10b981',
    },
    {
      label: 'Python Analytics Service',
      detail: py.status === 'HEALTHY' ? `${py.latencyMs ?? 0} ms` : 'Fallback mode',
      value: py.status === 'HEALTHY' ? pyPct : 65,
      color: py.status === 'HEALTHY' ? '#f59e0b' : '#ef4444',
    },
    {
      label: 'Query Execution Success',
      detail: `${successRate}% (${s.avgExecutionTimeMs ?? 0} ms avg)`,
      value: successRate,
      color: '#6366f1',
    },
  ];

  return (
    <Box>
      {/* Greeting Header matching Image 2 */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ sm: 'center' }}
        spacing={2}
        sx={{ mb: 3 }}
      >
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 700 }}>
            {getGreeting()}, {user?.name?.split(' ')[0] || 'Admin'}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
          </Typography>
        </Box>
        <Button
          variant="contained"
          color="error"
          startIcon={<PersonAddIcon />}
          onClick={() => navigate('/admin/users')}
          sx={{ borderRadius: 2.5, px: 2.5 }}
        >
          Manage &amp; Add Users
        </Button>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {/* 4 KPI Cards */}
      <Grid2 container spacing={2.5} sx={{ mb: 3.5 }}>
        {kpiCards.map((c) => (
          <Grid2 size={{ xs: 12, sm: 6, md: 3 }} key={c.label}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Box
                    sx={{
                      width: 34,
                      height: 34,
                      borderRadius: 2,
                      bgcolor: c.iconBg,
                      color: c.iconColor,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {c.icon}
                  </Box>
                  <Chip
                    size="small"
                    label={c.badge}
                    sx={{
                      height: 22,
                      fontSize: 11,
                      fontWeight: 600,
                      bgcolor: c.badgeBg,
                      color: c.badgeColor,
                    }}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: 0.5 }}>
                  {c.label}
                </Typography>
                <Typography variant="h4" sx={{ mt: 0.4, fontWeight: 700 }}>
                  {c.value}
                </Typography>
              </CardContent>
            </Card>
          </Grid2>
        ))}
      </Grid2>

      {/* System Health Section matching Image 2 */}
      <Box sx={{ mb: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
          System Health
        </Typography>
        <Chip
          size="small"
          icon={<FiberManualRecordIcon sx={{ fontSize: '10px !important', color: allOperational ? '#16a34a' : '#d97706' }} />}
          label={allOperational ? 'ALL SYSTEMS OPERATIONAL' : 'DEGRADED / CHECK LOGS'}
          sx={{
            fontWeight: 700,
            fontSize: 11,
            bgcolor: allOperational ? '#dcfce7' : '#fef3c7',
            color: allOperational ? '#15803d' : '#b45309',
          }}
        />
      </Box>

      <Grid2 container spacing={3}>
        <Grid2 size={{ xs: 12, md: 7 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                <Typography variant="subtitle1" fontWeight={700}>
                  Response Time &amp; Query Throughput
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  LangChain Groq Calls: {s.groqCalls ?? 0} • Tokens: {(s.totalTokens ?? 0).toLocaleString()}
                </Typography>
              </Stack>
              <ChartRenderer
                chartConfig={{ chartType: 'area', xKey: 'date', yKeys: ['queries', 'failed'] }}
                rows={data?.dailyActivity || []}
                height={250}
                accentColor="#ef4444"
              />
            </CardContent>
          </Card>
        </Grid2>

        <Grid2 size={{ xs: 12, md: 5 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 2.5 }}>
                Resource Usage
              </Typography>
              <Stack spacing={2.5}>
                {resourceBars.map((bar) => (
                  <Box key={bar.label}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.7 }}>
                      <Typography variant="body2" fontWeight={600}>
                        {bar.label}
                      </Typography>
                      <Typography variant="caption" fontWeight={700} color="text.secondary">
                        {bar.detail}
                      </Typography>
                    </Stack>
                    <LinearProgress
                      variant="determinate"
                      value={bar.value}
                      sx={{
                        height: 7,
                        borderRadius: 4,
                        bgcolor: '#f1f5f9',
                        '& .MuiLinearProgress-bar': {
                          bgcolor: bar.color,
                          borderRadius: 4,
                        },
                      }}
                    />
                  </Box>
                ))}
              </Stack>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>
    </Box>
  );
}
