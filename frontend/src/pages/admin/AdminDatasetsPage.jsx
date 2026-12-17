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
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import CleaningServicesIcon from '@mui/icons-material/CleaningServices';
import api from '../../api/client';

export default function AdminDatasetsPage() {
  const [data, setData] = useState(null);
  const [retentionDays, setRetentionDays] = useState(90);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await api.get('/admin/datasets');
      setData(res.data);
      setRetentionDays(res.data.summary?.defaultRetentionDays || 90);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load dataset monitoring');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleDelete = async (id) => {
    try {
      await api.delete(`/admin/datasets/${id}`);
      setMsg('Dataset removed by admin.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete dataset');
    }
  };

  const handleRetentionCleanup = async () => {
    try {
      const res = await api.post('/admin/datasets/retention-cleanup', { retentionDays: Number(retentionDays) });
      setMsg(`Retention policy applied (> ${res.data.retentionDays} days): ${res.data.deletedCount} datasets cleaned up.`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Retention cleanup failed');
    }
  };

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
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">Dataset Monitoring & Retention</Typography>
          <Typography variant="body2" color="text.secondary">
            Track storage consumption, file processing statuses, failed uploads, and enforce retention policies.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <TextField
            size="small"
            type="number"
            label="Retention (days)"
            value={retentionDays}
            onChange={(e) => setRetentionDays(e.target.value)}
            sx={{ width: 140 }}
          />
          <Button variant="outlined" startIcon={<CleaningServicesIcon />} onClick={handleRetentionCleanup}>
            Run Cleanup
          </Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {msg && <Alert severity="success" sx={{ mb: 2 }}>{msg}</Alert>}

      <Grid2 container spacing={2.5} sx={{ mb: 3 }}>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Total Storage Used</Typography>
              <Typography variant="h4">{s.totalStorageMb ?? 0} MB</Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Total Datasets</Typography>
              <Typography variant="h4">{s.totalDatasets ?? 0}</Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Ready Datasets</Typography>
              <Typography variant="h4" color="success.main">{s.readyCount ?? 0}</Typography>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, sm: 6, md: 3 }}>
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">Failed Uploads</Typography>
              <Typography variant="h4" color="error.main">{s.failedCount ?? 0}</Typography>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: '#f8fafc' }}>
              <TableCell sx={{ fontWeight: 700 }}>Dataset Name</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Owner</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Format</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Size</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Rows / Cols</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
              <TableCell sx={{ fontWeight: 700 }} align="right">Delete</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {(data?.datasets || []).map((d) => (
              <TableRow key={d.id} hover>
                <TableCell>
                  <Typography variant="subtitle2">{d.name}</Typography>
                  <Typography variant="caption" color="text.secondary">{d.originalFileName}</Typography>
                </TableCell>
                <TableCell>{d.ownerEmail}</TableCell>
                <TableCell>{d.fileFormat.toUpperCase()}</TableCell>
                <TableCell>{(d.fileSizeBytes / 1024).toFixed(1)} KB</TableCell>
                <TableCell>{d.rowCount} / {d.columnCount}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    label={d.status}
                    color={d.status === 'READY' ? 'success' : d.status === 'FAILED' ? 'error' : 'warning'}
                  />
                </TableCell>
                <TableCell align="right">
                  <IconButton size="small" color="error" onClick={() => handleDelete(d.id)}>
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
