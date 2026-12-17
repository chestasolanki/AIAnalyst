import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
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
import api from '../../api/client';

export default function AdminAiUsagePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/admin/ai-usage')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load AI usage metrics'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  const s = data?.summary || {};

  return (
    <Box>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4">AI Usage Monitoring</Typography>
        <Typography variant="body2" color="text.secondary">
          Track LangChain + Groq API calls, token consumption, estimated costs, execution latency, and failed AI requests.
        </Typography>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {!s.groqConfigured && (
        <Alert severity="info" sx={{ mb: 3 }}>
          <code>GROQ_API_KEY</code> is not configured in <code>backend/.env</code>. Queries currently run via the built-in local NL-to-QueryPlan analytics engine at $0 API cost. Add a Groq API key to enable live LangChain + Groq structured JSON planning.
        </Alert>
      )}

      <Grid2 container spacing={2.5} sx={{ mb: 3 }}>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">LangChain Groq Calls</Typography>
              <Typography variant="h4">{s.groqApiCalls ?? 0}</Typography>
              <Typography variant="caption" color="text.secondary">
                Local Engine Calls: {s.localAnalyticsCalls ?? 0}
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Total Token Consumption</Typography>
              <Typography variant="h4">{(s.totalTokens ?? 0).toLocaleString()}</Typography>
              <Typography variant="caption" color="text.secondary">
                Prompt: {(s.promptTokens ?? 0).toLocaleString()} | Output: {(s.completionTokens ?? 0).toLocaleString()}
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Estimated API Cost</Typography>
              <Typography variant="h4">${(s.estimatedCostUsd ?? 0).toFixed(4)}</Typography>
              <Typography variant="caption" color="text.secondary">
                Avg Latency: {s.avgExecutionTimeMs ?? 0} ms
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Failed AI Requests</Typography>
              <Typography variant="h4" color="error.main">{s.failedRequests ?? 0}</Typography>
              <Typography variant="caption" color="text.secondary">
                Total Requests: {s.totalRequests ?? 0}
              </Typography>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: '#f8fafc' }}>
              <TableCell sx={{ fontWeight: 700 }}>User</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Dataset</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Question</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Provider</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Tokens</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Cost</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Latency</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {(data?.recentRequests || []).map((r) => (
              <TableRow key={r.id} hover>
                <TableCell>{r.userEmail}</TableCell>
                <TableCell>{r.datasetName}</TableCell>
                <TableCell sx={{ maxWidth: 260 }}>{r.question}</TableCell>
                <TableCell>
                  <Chip size="small" label={r.aiProvider} variant="outlined" />
                </TableCell>
                <TableCell>{(r.totalTokens || 0).toLocaleString()}</TableCell>
                <TableCell>${(r.estimatedCostUsd || 0).toFixed(5)}</TableCell>
                <TableCell>{r.executionTimeMs} ms</TableCell>
                <TableCell>
                  <Chip size="small" label={r.status} color={r.status === 'SUCCESS' ? 'success' : 'error'} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
