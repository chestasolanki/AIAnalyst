import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid2,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import api from '../../api/client';

export default function AdminSystemPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHealth = () => {
    setLoading(true);
    api
      .get('/admin/system-health')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load system health'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadHealth();
  }, []);

  if (loading && !data) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  const backend = data?.backend || {};
  const db = data?.database || {};
  const py = data?.pythonAnalytics || {};

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">System Health & Diagnostics</Typography>
          <Typography variant="body2" color="text.secondary">
            Monitor backend API health, response latencies, database connectivity, Python analytics service, and error logs.
          </Typography>
        </Box>
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={loadHealth}>
          Refresh Probes
        </Button>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Grid2 container spacing={2.5} sx={{ mb: 3 }}>
        <Grid2 size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="h6">Backend API</Typography>
                <Chip size="small" label={backend.status || 'UNKNOWN'} color="success" />
              </Stack>
              <Typography variant="body2" color="text.secondary">
                Avg Response: <strong>{backend.avgResponseTimeMs ?? 0} ms</strong> (P95: {backend.p95ResponseTimeMs ?? 0} ms)
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Total Requests: {backend.totalRequests ?? 0} | Memory: {backend.memoryUsageMb ?? 0} MB
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="h6">Database Connectivity</Typography>
                <Chip size="small" label={db.status || 'UNKNOWN'} color={db.status === 'CONNECTED' ? 'success' : 'error'} />
              </Stack>
              <Typography variant="body2" color="text.secondary">
                Provider: <strong>{db.provider}</strong>
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Query Latency: <strong>{db.latencyMs ?? 0} ms</strong>
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="h6">Python Analytics Service</Typography>
                <Chip
                  size="small"
                  label={py.status || 'UNKNOWN'}
                  color={py.status === 'HEALTHY' ? 'success' : 'warning'}
                />
              </Stack>
              <Typography variant="body2" color="text.secondary">
                Probe Latency: <strong>{py.latencyMs ?? 0} ms</strong>
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {py.status === 'HEALTHY'
                  ? `pandas ${py.details?.pandasVersion} | numpy ${py.details?.numpyVersion}`
                  : 'Using Node simple-statistics fallback'}
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>

      <Grid2 container spacing={3}>
        <Grid2 size={{ xs: 12, md: 7 }}>
          <Typography variant="h6" sx={{ mb: 1.5 }}>System Error Logs</Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow sx={{ bgcolor: '#f8fafc' }}>
                  <TableCell sx={{ fontWeight: 700 }}>Source</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Severity</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Message</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Time</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.errorLogs || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} align="center" sx={{ py: 3, color: 'text.secondary' }}>
                      No system errors logged.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.errorLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell>{log.source}</TableCell>
                      <TableCell>
                        <Chip size="small" label={log.severity} color={log.severity === 'ERROR' ? 'error' : 'warning'} />
                      </TableCell>
                      <TableCell>{log.message}</TableCell>
                      <TableCell>{new Date(log.createdAt).toLocaleString()}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Grid2>

        <Grid2 size={{ xs: 12, md: 5 }}>
          <Typography variant="h6" sx={{ mb: 1.5 }}>File Processing Failures</Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow sx={{ bgcolor: '#f8fafc' }}>
                  <TableCell sx={{ fontWeight: 700 }}>File</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Owner</TableCell>
                  <TableCell sx={{ fontWeight: 700 }}>Error</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.fileProcessingFailures || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} align="center" sx={{ py: 3, color: 'text.secondary' }}>
                      No file processing failures recorded.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.fileProcessingFailures.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell>{f.fileName}</TableCell>
                      <TableCell>{f.ownerEmail}</TableCell>
                      <TableCell>{f.errorMessage}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Grid2>
      </Grid2>
    </Box>
  );
}
