import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControl,
  Grid2,
  InputLabel,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TipsAndUpdatesIcon from '@mui/icons-material/TipsAndUpdates';
import api from '../../api/client';
import ChartRenderer from '../../components/ChartRenderer';

export default function AiInsightsPage() {
  const [datasets, setDatasets] = useState([]);
  const [datasetId, setDatasetId] = useState('');
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchInsights = async (id, force = false) => {
    if (!id) return;
    setRefreshing(true);
    setError('');
    try {
      const { data } = await api.get(`/datasets/${id}/insights${force ? '?refresh=true' : ''}`);
      setInsights(data.insights);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to compute insights');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    api
      .get('/datasets')
      .then((res) => {
        const ready = (res.data.datasets || []).filter((d) => d.status === 'READY');
        setDatasets(ready);
        if (ready.length) {
          setDatasetId(ready[0].id);
          fetchInsights(ready[0].id);
        }
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load datasets'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">AI Insights & Anomaly Detection</Typography>
          <Typography variant="body2" color="text.secondary">
            Automatically identify top performers, compare business segments, detect statistical anomalies, and get data-grounded recommendations.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5}>
          <FormControl size="small" sx={{ minWidth: 240 }}>
            <InputLabel>Dataset</InputLabel>
            <Select
              label="Dataset"
              value={datasetId}
              onChange={(e) => {
                setDatasetId(e.target.value);
                fetchInsights(e.target.value);
              }}
            >
              {datasets.map((ds) => (
                <MenuItem key={ds.id} value={ds.id}>{ds.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <Button variant="outlined" startIcon={<RefreshIcon />} disabled={refreshing || !datasetId} onClick={() => fetchInsights(datasetId, true)}>
            Recompute
          </Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {refreshing ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
          <CircularProgress />
        </Box>
      ) : insights ? (
        <Grid2 container spacing={3}>
          {/* Recommendations */}
          <Grid2 size={{ xs: 12 }}>
            <Card sx={{ bgcolor: '#f0fdf4', borderColor: '#bbf7d0' }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                  <TipsAndUpdatesIcon color="success" />
                  <Typography variant="h6">Data-Grounded Recommendations</Typography>
                </Stack>
                <List dense disablePadding>
                  {(insights.recommendations || []).map((rec, i) => (
                    <ListItem key={i} sx={{ px: 0 }}>
                      <ListItemIcon sx={{ minWidth: 28 }}>
                        <Chip size="small" label={i + 1} color="success" />
                      </ListItemIcon>
                      <ListItemText primary={rec} />
                    </ListItem>
                  ))}
                </List>
              </CardContent>
            </Card>
          </Grid2>

          {/* Top Performers */}
          {(insights.topPerformers || []).map((tp, idx) => (
            <Grid2 size={{ xs: 12, md: 6 }} key={idx}>
              <Card sx={{ height: '100%' }}>
                <CardContent>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <EmojiEventsIcon color="warning" />
                    <Typography variant="h6">Top-Performing {tp.dimension}</Typography>
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    <strong>{tp.topSegment}</strong> leads with{' '}
                    <strong>{Number(tp.totalValue || 0).toLocaleString()}</strong> in {tp.metric}
                    {tp.sharePct ? ` (${tp.sharePct}% share)` : ''}.
                  </Typography>
                  <ChartRenderer
                    chartConfig={{ chartType: 'bar', xKey: 'name', yKeys: ['total'] }}
                    rows={tp.breakdown || []}
                    height={220}
                  />
                </CardContent>
              </Card>
            </Grid2>
          ))}

          {/* Business Performance Comparisons */}
          <Grid2 size={{ xs: 12, md: 6 }}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                  <CompareArrowsIcon color="primary" />
                  <Typography variant="h6">Business Performance Comparisons</Typography>
                </Stack>
                {insights.comparisons?.length ? (
                  <Stack spacing={1.5}>
                    {insights.comparisons.map((cmp, idx) => (
                      <Alert key={idx} severity="info" icon={false}>
                        <Typography variant="subtitle2">{cmp.title}</Typography>
                        <Typography variant="body2">{cmp.summary}</Typography>
                      </Alert>
                    ))}
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    No multi-segment comparison benchmarks available for this dataset.
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid2>

          {/* Statistical Anomalies */}
          <Grid2 size={{ xs: 12, md: 6 }}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                  <WarningAmberIcon color="error" />
                  <Typography variant="h6">Unusual Trends & Anomaly Detection</Typography>
                </Stack>
                {insights.anomalies?.length ? (
                  <Stack spacing={1.5}>
                    {insights.anomalies.map((an, idx) => (
                      <Alert key={idx} severity="warning">
                        <Typography variant="subtitle2">
                          {an.column}: {an.outlierCount} outliers ({an.outlierPct}%)
                        </Typography>
                        <Typography variant="body2">{an.description}</Typography>
                      </Alert>
                    ))}
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    No significant statistical outliers detected across numeric columns.
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid2>

          {/* Trends & Correlations */}
          {insights.trends?.length > 0 && (
            <Grid2 size={{ xs: 12 }}>
              <Card>
                <CardContent>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                    <TrendingUpIcon color="secondary" />
                    <Typography variant="h6">Detected Trends & Correlations</Typography>
                  </Stack>
                  <Grid2 container spacing={2}>
                    {insights.trends.map((tr, idx) => (
                      <Grid2 size={{ xs: 12, md: tr.series ? 6 : 12 }} key={idx}>
                        <Alert severity="info" sx={{ mb: tr.series ? 2 : 0 }}>
                          {tr.description}
                        </Alert>
                        {tr.series && (
                          <ChartRenderer
                            chartConfig={{ chartType: 'line', xKey: 'period', yKeys: ['value'] }}
                            rows={tr.series}
                            height={220}
                          />
                        )}
                      </Grid2>
                    ))}
                  </Grid2>
                </CardContent>
              </Card>
            </Grid2>
          )}
        </Grid2>
      ) : (
        <Alert
          severity="info"
          action={
            <Button
              color="inherit"
              size="small"
              onClick={async () => {
                const { data } = await api.post('/datasets/sample', { sampleType: 'hr' });
                setDatasets([data.dataset]);
                setDatasetId(data.dataset.id);
                fetchInsights(data.dataset.id);
              }}
            >
              Load HR Sample
            </Button>
          }
        >
          Select or upload a dataset—or click Load HR Sample—to generate automated AI insights.
        </Alert>
      )}
    </Box>
  );
}
