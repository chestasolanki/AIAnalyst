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
  List,
  ListItemButton,
  ListItemText,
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
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import ScienceIcon from '@mui/icons-material/Science';
import api from '../../api/client';

export default function DatasetsPage() {
  const [datasets, setDatasets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [detailTab, setDetailTab] = useState(0);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [renameDialog, setRenameDialog] = useState({ open: false, id: '', name: '' });

  const loadDatasets = async (selectId = null) => {
    try {
      const { data } = await api.get('/datasets');
      setDatasets(data.datasets);
      if (selectId) {
        setSelected(data.datasets.find((d) => d.id === selectId) || data.datasets[0] || null);
      } else if (data.datasets.length && !selected) {
        setSelected(data.datasets[0]);
      } else if (selected) {
        setSelected(data.datasets.find((d) => d.id === selected.id) || data.datasets[0] || null);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load datasets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDatasets();
  }, []);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    setUploading(true);
    setUploadPct(0);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await api.post('/datasets/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setUploadPct(Math.round((evt.loaded / evt.total) * 100));
          }
        },
      });
      setSuccess(`Uploaded "${data.dataset.name}" (${data.dataset.rowCount.toLocaleString()} rows)`);
      await loadDatasets(data.dataset.id);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to upload dataset');
    } finally {
      setUploading(false);
      setUploadPct(0);
      e.target.value = '';
    }
  };

  const handleLoadSample = async (sampleType) => {
    setError('');
    setSuccess('');
    setUploading(true);
    try {
      const { data } = await api.post('/datasets/sample', { sampleType });
      setSuccess(`Loaded sample dataset "${data.dataset.name}"`);
      await loadDatasets(data.dataset.id);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load sample dataset');
    } finally {
      setUploading(false);
    }
  };

  const handleRename = async () => {
    try {
      await api.patch(`/datasets/${renameDialog.id}`, { name: renameDialog.name });
      setRenameDialog({ open: false, id: '', name: '' });
      setSuccess('Dataset renamed successfully');
      await loadDatasets(renameDialog.id);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to rename dataset');
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.delete(`/datasets/${id}`);
      setSuccess('Dataset deleted');
      setSelected(null);
      await loadDatasets();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to delete dataset');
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
      <Stack direction={{ xs: 'column', lg: 'row' }} justifyContent="space-between" alignItems={{ lg: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">Dataset Management</Typography>
          <Typography variant="body2" color="text.secondary">
            Upload CSV or Excel datasets, inspect schema & data types, and check missing or duplicate values.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ flexShrink: 0 }}>
          <Button size="small" variant="outlined" startIcon={<ScienceIcon />} disabled={uploading} onClick={() => handleLoadSample('hr')}>
            Load HR Sample
          </Button>
          <Button size="small" variant="outlined" startIcon={<ScienceIcon />} disabled={uploading} onClick={() => handleLoadSample('retail')}>
            Load Retail Sample
          </Button>
          <Button size="small" variant="outlined" startIcon={<ScienceIcon />} disabled={uploading} onClick={() => handleLoadSample('saas')}>
            Load SaaS Sample
          </Button>
          <Button size="small" variant="contained" component="label" startIcon={<UploadFileIcon />} disabled={uploading}>
            {uploading ? (uploadPct > 0 && uploadPct < 100 ? `Uploading ${uploadPct}%...` : 'Processing...') : 'Upload CSV / Excel'}
            <input type="file" hidden accept=".csv,.xlsx,.xls" onChange={handleUpload} />
          </Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}

      <Grid2 container spacing={2.5} sx={{ width: '100%' }}>
        <Grid2 size={{ xs: 12, lg: 3.5 }} sx={{ minWidth: 0 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 1.5 }}>
                Your Datasets ({datasets.length})
              </Typography>
              {datasets.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  Upload a CSV/Excel file or load a sample dataset to get started.
                </Typography>
              ) : (
                <List disablePadding>
                  {datasets.map((ds) => (
                    <ListItemButton
                      key={ds.id}
                      selected={selected?.id === ds.id}
                      onClick={() => setSelected(ds)}
                      sx={{ borderRadius: 2, mb: 0.5, border: '1px solid #e2e8f0' }}
                    >
                      <ListItemText
                        primary={ds.name}
                        secondary={`${ds.rowCount.toLocaleString()} rows • ${ds.columnCount} cols • ${(ds.fileSizeBytes / 1024).toFixed(1)} KB`}
                      />
                      <Stack direction="row" spacing={0.5}>
                        <Tooltip title="Rename">
                          <IconButton
                            size="small"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenameDialog({ open: true, id: ds.id, name: ds.name });
                            }}
                          >
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(ds.id);
                            }}
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </ListItemButton>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </Grid2>

        <Grid2 size={{ xs: 12, lg: 8.5 }} sx={{ minWidth: 0 }}>
          {selected ? (
            <Card sx={{ width: '100%', overflow: 'hidden' }}>
              <CardContent>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1} sx={{ mb: 2 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h6" noWrap>{selected.name}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      File: {selected.originalFileName} ({selected.fileFormat.toUpperCase()})
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={0.8} flexWrap="wrap" useFlexGap>
                    <Chip size="small" label={`${selected.rowCount.toLocaleString()} rows`} />
                    <Chip size="small" label={`${selected.columnCount} columns`} />
                    <Chip
                      size="small"
                      label={`${selected.missingCellCount} missing`}
                      color={selected.missingCellCount > 0 ? 'warning' : 'success'}
                      variant="outlined"
                    />
                    <Chip
                      size="small"
                      label={`${selected.duplicateRowCount} duplicates`}
                      color={selected.duplicateRowCount > 0 ? 'warning' : 'success'}
                      variant="outlined"
                    />
                  </Stack>
                </Stack>

                <Tabs value={detailTab} onChange={(_, v) => setDetailTab(v)} sx={{ mb: 2, borderBottom: '1px solid #e2e8f0' }}>
                  <Tab label="Dataset Preview" />
                  <Tab label="Columns & Data Types" />
                  <Tab label="Data Quality Audit" />
                </Tabs>

                {detailTab === 0 && (
                  <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 420, width: '100%', overflowX: 'auto' }}>
                    <Table size="small" stickyHeader>
                      <TableHead>
                        <TableRow>
                          {(selected.columns || []).map((c) => (
                            <TableCell key={c.name} sx={{ fontWeight: 700, bgcolor: '#f8fafc', whiteSpace: 'nowrap' }}>
                              {c.name}
                            </TableCell>
                          ))}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {(selected.preview || []).map((row, idx) => (
                          <TableRow key={idx} hover>
                            {(selected.columns || []).map((c) => (
                              <TableCell key={c.name} sx={{ whiteSpace: 'nowrap' }}>
                                {row[c.name] === null || row[c.name] === undefined ? '—' : String(row[c.name])}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}

                {detailTab === 1 && (
                  <TableContainer component={Paper} variant="outlined">
                    <Table size="small">
                      <TableHead>
                        <TableRow sx={{ bgcolor: '#f8fafc' }}>
                          <TableCell sx={{ fontWeight: 700 }}>Column Name</TableCell>
                          <TableCell sx={{ fontWeight: 700 }}>Inferred Type</TableCell>
                          <TableCell sx={{ fontWeight: 700 }}>Unique Values</TableCell>
                          <TableCell sx={{ fontWeight: 700 }}>Summary / Range</TableCell>
                          <TableCell sx={{ fontWeight: 700 }}>Sample Values</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {(selected.columns || []).map((col) => (
                          <TableRow key={col.name} hover>
                            <TableCell sx={{ fontWeight: 600 }}>{col.name}</TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={col.inferredType}
                                color={col.inferredType === 'numeric' ? 'primary' : col.inferredType === 'datetime' ? 'secondary' : 'default'}
                              />
                            </TableCell>
                            <TableCell>{col.uniqueCount}</TableCell>
                            <TableCell>
                              {col.inferredType === 'numeric'
                                ? `Min: ${col.min} | Mean: ${col.mean} | Max: ${col.max}`
                                : col.inferredType === 'datetime'
                                ? `${col.minDate?.slice(0, 10) || ''} → ${col.maxDate?.slice(0, 10) || ''}`
                                : col.topValues?.[0]
                                ? `Top: ${col.topValues[0].value} (${col.topValues[0].count})`
                                : '—'}
                            </TableCell>
                            <TableCell sx={{ color: 'text.secondary', fontSize: 12 }}>
                              {(col.sampleValues || []).slice(0, 3).join(', ')}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}

                {detailTab === 2 && (
                  <Box>
                    <Grid2 container spacing={2} sx={{ mb: 2 }}>
                      <Grid2 size={{ xs: 12, sm: 4 }}>
                        <Paper variant="outlined" sx={{ p: 2 }}>
                          <Typography variant="caption" color="text.secondary">Total Missing Cells</Typography>
                          <Typography variant="h5">{selected.missingCellCount}</Typography>
                        </Paper>
                      </Grid2>
                      <Grid2 size={{ xs: 12, sm: 4 }}>
                        <Paper variant="outlined" sx={{ p: 2 }}>
                          <Typography variant="caption" color="text.secondary">Duplicate Rows</Typography>
                          <Typography variant="h5">{selected.duplicateRowCount}</Typography>
                        </Paper>
                      </Grid2>
                      <Grid2 size={{ xs: 12, sm: 4 }}>
                        <Paper variant="outlined" sx={{ p: 2 }}>
                          <Typography variant="caption" color="text.secondary">Completeness</Typography>
                          <Typography variant="h5">
                            {selected.rowCount && selected.columnCount
                              ? `${(
                                  ((selected.rowCount * selected.columnCount - selected.missingCellCount) /
                                    (selected.rowCount * selected.columnCount)) *
                                  100
                                ).toFixed(1)}%`
                              : '100%'}
                          </Typography>
                        </Paper>
                      </Grid2>
                    </Grid2>
                    <TableContainer component={Paper} variant="outlined">
                      <Table size="small">
                        <TableHead>
                          <TableRow sx={{ bgcolor: '#f8fafc' }}>
                            <TableCell sx={{ fontWeight: 700 }}>Column</TableCell>
                            <TableCell sx={{ fontWeight: 700 }}>Missing Count</TableCell>
                            <TableCell sx={{ fontWeight: 700 }}>Missing %</TableCell>
                            <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {(selected.columns || []).map((col) => (
                            <TableRow key={col.name}>
                              <TableCell>{col.name}</TableCell>
                              <TableCell>{col.missingCount}</TableCell>
                              <TableCell>{col.missingPct ?? 0}%</TableCell>
                              <TableCell>
                                <Chip
                                  size="small"
                                  label={col.missingCount === 0 ? 'Clean' : 'Has Nulls'}
                                  color={col.missingCount === 0 ? 'success' : 'warning'}
                                />
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent sx={{ p: 5, textAlign: 'center' }}>
                <Typography variant="h6" color="text.secondary">
                  Select a dataset to preview its schema, rows, and quality diagnostics.
                </Typography>
              </CardContent>
            </Card>
          )}
        </Grid2>
      </Grid2>

      <Dialog open={renameDialog.open} onClose={() => setRenameDialog({ open: false, id: '', name: '' })} maxWidth="xs" fullWidth>
        <DialogTitle>Rename Dataset</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="Dataset Name"
            fullWidth
            value={renameDialog.name}
            onChange={(e) => setRenameDialog({ ...renameDialog, name: e.target.value })}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenameDialog({ open: false, id: '', name: '' })}>Cancel</Button>
          <Button variant="contained" onClick={handleRename}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
