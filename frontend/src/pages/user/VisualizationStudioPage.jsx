import React, { useEffect, useState, useCallback } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  FormControl,
  Grid2,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import ScienceIcon from '@mui/icons-material/Science';
import api from '../../api/client';
import ChartRenderer from '../../components/ChartRenderer';

export default function VisualizationStudioPage() {
  const [datasets, setDatasets] = useState([]);
  const [datasetId, setDatasetId] = useState('');
  const [chartType, setChartType] = useState('bar');
  const [xColumn, setXColumn] = useState('');
  const [yColumn, setYColumn] = useState('');
  const [agg, setAgg] = useState('sum');
  const [dateBucket, setDateBucket] = useState('month');
  const [limit, setLimit] = useState(15);
  const [filterColumn, setFilterColumn] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [vizData, setVizData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const pickDefaultColumns = (ds, targetChartType) => {
    if (!ds) return { x: '', y: '', defaultAgg: 'sum' };
    const cols = ds.columns || [];
    const numCols = cols.filter((c) => c.inferredType === 'numeric');
    const catCols = cols.filter((c) => c.inferredType === 'categorical');
    const dateCols = cols.filter((c) => c.inferredType === 'datetime');

    const bestCat = catCols.find((c) => !c.name.toLowerCase().includes('id'))?.name || catCols[0]?.name || cols[0]?.name || '';
    const bestNum = numCols[0]?.name || '';
    const secondNum = numCols[1]?.name || bestNum;

    if (targetChartType === 'scatter') {
      return { x: bestNum, y: secondNum, defaultAgg: 'sum' };
    }
    if (targetChartType === 'line') {
      return { x: dateCols[0]?.name || bestCat, y: bestNum, defaultAgg: 'avg' };
    }
    const lowNum = bestNum.toLowerCase();
    const smartAgg = lowNum.includes('pct') || lowNum.includes('tenure') || lowNum.includes('score') || lowNum.includes('attendance') ? 'avg' : 'sum';
    return { x: bestCat, y: bestNum, defaultAgg: smartAgg };
  };

  const loadDatasets = useCallback(async (selectId = null) => {
    setLoading(true);
    try {
      const res = await api.get('/datasets');
      const ready = (res.data.datasets || []).filter((d) => d.status === 'READY');
      setDatasets(ready);
      if (ready.length) {
        const chosen = (selectId && ready.find((d) => d.id === selectId)) || ready[0];
        setDatasetId(chosen.id);
        const defaults = pickDefaultColumns(chosen, 'bar');
        setXColumn(defaults.x);
        setYColumn(defaults.y);
        setAgg(defaults.defaultAgg);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load datasets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  const currentDataset = datasets.find((d) => d.id === datasetId);
  const columns = currentDataset?.columns || [];

  const runVisualization = useCallback(
    async (overrides = {}) => {
      const activeDsId = overrides.datasetId ?? datasetId;
      if (!activeDsId) return;
      setError('');
      setSavedMsg('');
      setRunning(true);
      try {
        const { data } = await api.post(`/datasets/${activeDsId}/visualize`, {
          chartType: overrides.chartType ?? chartType,
          xColumn: (overrides.xColumn ?? xColumn) || undefined,
          yColumn: (overrides.yColumn ?? yColumn) || undefined,
          agg: overrides.agg ?? agg,
          dateBucket: overrides.dateBucket ?? dateBucket,
          limit: Number(overrides.limit ?? limit) || 15,
          filterColumn: (overrides.filterColumn ?? filterColumn) || undefined,
          filterValue: (overrides.filterValue ?? filterValue).trim() || undefined,
        });
        setVizData(data);
      } catch (err) {
        setError(err.response?.data?.error || 'Failed to generate visualization');
      } finally {
        setRunning(false);
      }
    },
    [datasetId, chartType, xColumn, yColumn, agg, dateBucket, limit, filterColumn, filterValue]
  );

  useEffect(() => {
    if (datasetId && (xColumn || chartType === 'kpi' || chartType === 'table')) {
      runVisualization();
    }
  }, [datasetId, chartType, xColumn, yColumn, agg, dateBucket]);

  const handleChartTypeChange = (nextType) => {
    setChartType(nextType);
    if (currentDataset) {
      if (nextType === 'scatter') {
        const numCols = columns.filter((c) => c.inferredType === 'numeric');
        if (numCols.length >= 2) {
          setXColumn(numCols[0].name);
          setYColumn(numCols[1].name);
        }
      } else if (nextType === 'line') {
        const dateCols = columns.filter((c) => c.inferredType === 'datetime');
        if (dateCols.length) setXColumn(dateCols[0].name);
      } else if (chartType === 'scatter') {
        const defaults = pickDefaultColumns(currentDataset, nextType);
        setXColumn(defaults.x);
        setYColumn(defaults.y);
      }
    }
  };

  const handleLoadHrSample = async () => {
    setError('');
    setRunning(true);
    try {
      const { data } = await api.post('/datasets/sample', { sampleType: 'hr' });
      await loadDatasets(data.dataset.id);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load sample HR dataset');
    } finally {
      setRunning(false);
    }
  };

  const handleSaveViz = async () => {
    if (!vizData) return;
    try {
      await api.post('/reports', {
        datasetId,
        title: vizData.chartConfig?.title || `${chartType.toUpperCase()} Visualization`,
        description: `Created in Visualization Studio (${agg} of ${yColumn} by ${xColumn}${filterColumn && filterValue ? `, filtered by ${filterColumn} = ${filterValue}` : ''})`,
        reportType: 'VISUALIZATION',
        chartConfig: vizData.chartConfig,
        content: {
          numericSummary: vizData.result?.numericSummary,
          rows: vizData.result?.rows,
        },
      });
      setSavedMsg('Visualization saved to Reports & History!');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save visualization');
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
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">Visualization Studio</Typography>
          <Typography variant="body2" color="text.secondary">
            Build interactive Bar, Line, Pie, Scatter, Table, and KPI card visualizations directly from your datasets.
          </Typography>
        </Box>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {savedMsg && <Alert severity="success" sx={{ mb: 2 }}>{savedMsg}</Alert>}

      {datasets.length === 0 ? (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" startIcon={<ScienceIcon />} onClick={handleLoadHrSample} disabled={running}>
              Load HR Sample
            </Button>
          }
        >
          No datasets found for your account yet. Load the sample HR dataset or upload a CSV in Dataset Management.
        </Alert>
      ) : (
        <Grid2 container spacing={3}>
          <Grid2 size={{ xs: 12, md: 4 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>Chart Configuration</Typography>
                <Stack spacing={2}>
                  <FormControl fullWidth size="small">
                    <InputLabel>Dataset</InputLabel>
                    <Select
                      label="Dataset"
                      value={datasetId}
                      onChange={(e) => {
                        const ds = datasets.find((d) => d.id === e.target.value);
                        setDatasetId(e.target.value);
                        setFilterColumn('');
                        setFilterValue('');
                        if (ds) {
                          const defaults = pickDefaultColumns(ds, chartType);
                          setXColumn(defaults.x);
                          setYColumn(defaults.y);
                          setAgg(defaults.defaultAgg);
                        }
                      }}
                    >
                      {datasets.map((ds) => (
                        <MenuItem key={ds.id} value={ds.id}>{ds.name}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>

                  <FormControl fullWidth size="small">
                    <InputLabel>Visualization Type</InputLabel>
                    <Select label="Visualization Type" value={chartType} onChange={(e) => handleChartTypeChange(e.target.value)}>
                      <MenuItem value="bar">Bar Chart</MenuItem>
                      <MenuItem value="line">Line Chart</MenuItem>
                      <MenuItem value="pie">Pie Chart</MenuItem>
                      <MenuItem value="scatter">Scatter Plot</MenuItem>
                      <MenuItem value="table">Data Table</MenuItem>
                      <MenuItem value="kpi">KPI Cards</MenuItem>
                    </Select>
                  </FormControl>

                  {chartType !== 'kpi' && (
                    <FormControl fullWidth size="small">
                      <InputLabel>X-Axis / Group Column</InputLabel>
                      <Select label="X-Axis / Group Column" value={xColumn} onChange={(e) => setXColumn(e.target.value)}>
                        {columns.map((c) => (
                          <MenuItem key={c.name} value={c.name}>
                            {c.name} ({c.inferredType})
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  )}

                  <FormControl fullWidth size="small">
                    <InputLabel>Y-Axis / Metric Column</InputLabel>
                    <Select label="Y-Axis / Metric Column" value={yColumn} onChange={(e) => setYColumn(e.target.value)}>
                      {columns.map((c) => (
                        <MenuItem key={c.name} value={c.name}>
                          {c.name} ({c.inferredType})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>

                  {chartType !== 'scatter' && chartType !== 'kpi' && (
                    <FormControl fullWidth size="small">
                      <InputLabel>Aggregation</InputLabel>
                      <Select label="Aggregation" value={agg} onChange={(e) => setAgg(e.target.value)}>
                        <MenuItem value="sum">Sum</MenuItem>
                        <MenuItem value="avg">Average (Mean)</MenuItem>
                        <MenuItem value="median">Median</MenuItem>
                        <MenuItem value="count">Count</MenuItem>
                        <MenuItem value="min">Minimum</MenuItem>
                        <MenuItem value="max">Maximum</MenuItem>
                      </Select>
                    </FormControl>
                  )}

                  {chartType === 'line' && (
                    <FormControl fullWidth size="small">
                      <InputLabel>Time Bucket</InputLabel>
                      <Select label="Time Bucket" value={dateBucket} onChange={(e) => setDateBucket(e.target.value)}>
                        <MenuItem value="day">Daily</MenuItem>
                        <MenuItem value="week">Weekly</MenuItem>
                        <MenuItem value="month">Monthly</MenuItem>
                        <MenuItem value="quarter">Quarterly</MenuItem>
                        <MenuItem value="year">Yearly</MenuItem>
                      </Select>
                    </FormControl>
                  )}

                  <TextField
                    label="Row / Group Limit"
                    type="number"
                    size="small"
                    value={limit}
                    onChange={(e) => setLimit(e.target.value)}
                    inputProps={{ min: 1, max: 200 }}
                  />

                  <Divider sx={{ my: 0.5 }} />
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                    OPTIONAL DATA FILTER
                  </Typography>

                  <FormControl fullWidth size="small">
                    <InputLabel>Filter Column</InputLabel>
                    <Select
                      label="Filter Column"
                      value={filterColumn}
                      onChange={(e) => {
                        setFilterColumn(e.target.value);
                        if (!e.target.value) setFilterValue('');
                      }}
                    >
                      <MenuItem value="">
                        <em>None (all rows)</em>
                      </MenuItem>
                      {columns.map((c) => (
                        <MenuItem key={c.name} value={c.name}>
                          {c.name} ({c.inferredType})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>

                  {filterColumn && (
                    <>
                      <TextField
                        label="Filter Value (contains)"
                        size="small"
                        value={filterValue}
                        onChange={(e) => setFilterValue(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && runVisualization()}
                        placeholder={`e.g. ${columns.find((c) => c.name === filterColumn)?.sampleValues?.[0] ?? 'value'}`}
                      />
                      {columns.find((c) => c.name === filterColumn)?.topValues?.length > 0 && (
                        <Stack direction="row" spacing={0.6} flexWrap="wrap" useFlexGap>
                          {columns
                            .find((c) => c.name === filterColumn)
                            .topValues.slice(0, 4)
                            .map((tv) => (
                              <Chip
                                key={tv.value}
                                label={tv.value}
                                size="small"
                                variant={filterValue === tv.value ? 'filled' : 'outlined'}
                                color={filterValue === tv.value ? 'primary' : 'default'}
                                clickable
                                onClick={() => {
                                  setFilterValue(tv.value);
                                  runVisualization({ filterColumn, filterValue: tv.value });
                                }}
                              />
                            ))}
                        </Stack>
                      )}
                      <Button
                        size="small"
                        color="inherit"
                        onClick={() => {
                          setFilterColumn('');
                          setFilterValue('');
                          runVisualization({ filterColumn: '', filterValue: '' });
                        }}
                      >
                        Clear Filter
                      </Button>
                    </>
                  )}

                  <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => runVisualization()} disabled={running || !datasetId}>
                    {running ? 'Rendering...' : 'Render Visualization'}
                  </Button>
                  {vizData && (
                    <Button variant="outlined" startIcon={<BookmarkAddIcon />} onClick={handleSaveViz}>
                      Save to Reports
                    </Button>
                  )}
                </Stack>
              </CardContent>
            </Card>
          </Grid2>

          <Grid2 size={{ xs: 12, md: 8 }}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Typography variant="h6">
                    {vizData?.chartConfig?.title || 'Visualization Preview'}
                  </Typography>
                  {filterColumn && filterValue && (
                    <Chip
                      size="small"
                      color="primary"
                      variant="outlined"
                      label={`Filter: ${filterColumn} ≈ "${filterValue}"`}
                    />
                  )}
                </Stack>
                {running ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', p: 8 }}>
                    <CircularProgress />
                  </Box>
                ) : vizData ? (
                  <ChartRenderer chartConfig={vizData.chartConfig} rows={vizData.result?.rows || []} height={420} />
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    Configure axes and click Render Visualization to inspect your chart.
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid2>
        </Grid2>
      )}
    </Box>
  );
}
