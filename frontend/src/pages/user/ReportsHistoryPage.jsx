import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid2,
  IconButton,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from '@mui/material';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import DownloadIcon from '@mui/icons-material/Download';
import DeleteIcon from '@mui/icons-material/Delete';
import VisibilityIcon from '@mui/icons-material/Visibility';
import api from '../../api/client';
import ChartRenderer from '../../components/ChartRenderer';

export default function ReportsHistoryPage() {
  const [tab, setTab] = useState(0);
  const [reports, setReports] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [inspectItem, setInspectItem] = useState(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [repRes, histRes] = await Promise.all([api.get('/reports'), api.get('/analytics/history')]);
      setReports(repRes.data.reports || []);
      setHistory(histRes.data.history || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load reports and query history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const downloadFile = async (url, filename) => {
    try {
      const response = await api.get(url, { responseType: 'blob' });
      const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError('Failed to download export');
    }
  };

  const handleDeleteReport = async (id) => {
    try {
      await api.delete(`/reports/${id}`);
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete report');
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4">Reports & Query History</Typography>
        <Typography variant="body2" color="text.secondary">
          Access saved visualizations, review past AI questions, and export analytical reports as PDF or CSV.
        </Typography>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3, borderBottom: '1px solid #e2e8f0' }}>
        <Tab label={`Saved Reports & Visualizations (${reports.length})`} />
        <Tab label={`Query History (${history.length})`} />
      </Tabs>

      {tab === 0 && (
        <Grid2 container spacing={3}>
          {reports.length === 0 ? (
            <Grid2 size={{ xs: 12 }}>
              <Alert severity="info">No saved reports yet. Save an analysis from the AI Workspace or Visualization Studio.</Alert>
            </Grid2>
          ) : (
            reports.map((rep) => (
              <Grid2 size={{ xs: 12, lg: 6 }} key={rep.id}>
                <Card>
                  <CardContent>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1.5 }}>
                      <Box>
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                          <Chip size="small" label={rep.reportType} color="primary" variant="outlined" />
                          <Chip size="small" label={rep.datasetName || 'Dataset'} />
                        </Stack>
                        <Typography variant="h6">{rep.title}</Typography>
                        {rep.description && (
                          <Typography variant="body2" color="text.secondary">{rep.description}</Typography>
                        )}
                      </Box>
                      <IconButton size="small" color="error" onClick={() => handleDeleteReport(rep.id)}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Stack>

                    {rep.content?.answerText && (
                      <Alert severity="success" icon={false} sx={{ mb: 2 }}>
                        {rep.content.answerText}
                      </Alert>
                    )}

                    {rep.content?.rows?.length > 0 && (
                      <Box sx={{ mb: 2 }}>
                        <ChartRenderer chartConfig={rep.chartConfig} rows={rep.content.rows} height={240} />
                      </Box>
                    )}

                    <Stack direction="row" spacing={1.5} justifyContent="flex-end">
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<DownloadIcon />}
                        onClick={() => downloadFile(`/reports/${rep.id}/export/csv`, `${rep.title}.csv`)}
                      >
                        Export CSV
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={<PictureAsPdfIcon />}
                        onClick={() => downloadFile(`/reports/${rep.id}/export/pdf`, `${rep.title}.pdf`)}
                      >
                        Export PDF
                      </Button>
                    </Stack>
                  </CardContent>
                </Card>
              </Grid2>
            ))
          )}
        </Grid2>
      )}

      {tab === 1 && (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow sx={{ bgcolor: '#f8fafc' }}>
                <TableCell sx={{ fontWeight: 700 }}>Dataset</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Question</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Answer Summary</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Latency</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                <TableCell sx={{ fontWeight: 700 }} align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {history.map((q) => (
                <TableRow key={q.id} hover>
                  <TableCell>{q.datasetName || '—'}</TableCell>
                  <TableCell sx={{ fontWeight: 600, maxWidth: 220 }}>{q.question}</TableCell>
                  <TableCell sx={{ maxWidth: 320 }}>{q.answerText}</TableCell>
                  <TableCell>
                    <Chip size="small" label={q.status} color={q.status === 'SUCCESS' ? 'success' : 'error'} />
                  </TableCell>
                  <TableCell>{q.executionTimeMs}ms</TableCell>
                  <TableCell>{new Date(q.createdAt).toLocaleString()}</TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                      <IconButton size="small" onClick={() => setInspectItem(q)}>
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                      <IconButton
                        size="small"
                        onClick={() => downloadFile(`/reports/history/${q.id}/export/csv`, `query_${q.id.slice(0, 8)}.csv`)}
                      >
                        <DownloadIcon fontSize="small" />
                      </IconButton>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Dialog open={Boolean(inspectItem)} onClose={() => setInspectItem(null)} maxWidth="md" fullWidth>
        <DialogTitle>{inspectItem?.question}</DialogTitle>
        <DialogContent dividers>
          {inspectItem && (
            <Stack spacing={2}>
              <Alert severity="success">{inspectItem.answerText}</Alert>
              {inspectItem.resultRows?.length > 0 && (
                <ChartRenderer chartConfig={inspectItem.chartConfig} rows={inspectItem.resultRows} height={300} />
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setInspectItem(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
