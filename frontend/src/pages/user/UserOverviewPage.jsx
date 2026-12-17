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
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import StorageIcon from '@mui/icons-material/Storage';
import QuestionAnswerIcon from '@mui/icons-material/QuestionAnswer';
import AssessmentIcon from '@mui/icons-material/Assessment';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import api from '../../api/client';

export default function UserOverviewPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api
      .get('/analytics/overview')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load overview'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  const stats = data?.stats || { totalDatasets: 0, totalQueries: 0, savedReports: 0 };

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">Analytics Overview</Typography>
          <Typography variant="body2" color="text.secondary">
            Monitor your uploaded datasets, natural-language queries, and saved reports.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5}>
          <Button variant="outlined" startIcon={<UploadFileIcon />} onClick={() => navigate('/app/datasets')}>
            Upload Dataset
          </Button>
          <Button variant="contained" startIcon={<AutoAwesomeIcon />} onClick={() => navigate('/app/workspace')}>
            Ask AI Question
          </Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}

      <Grid2 container spacing={2.5} sx={{ mb: 3 }}>
        <Grid2 size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary">Total Uploaded Datasets</Typography>
                  <Typography variant="h3" sx={{ mt: 0.5 }}>{stats.totalDatasets}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: '#eef2ff', color: '#4f46e5' }}>
                  <StorageIcon />
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary">Total Questions Asked</Typography>
                  <Typography variant="h3" sx={{ mt: 0.5 }}>{stats.totalQueries}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: '#e0f2fe', color: '#0284c7' }}>
                  <QuestionAnswerIcon />
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Grid2>
        <Grid2 size={{ xs: 12, md: 4 }}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary">Saved Reports</Typography>
                  <Typography variant="h3" sx={{ mt: 0.5 }}>{stats.savedReports}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: 3, bgcolor: '#d1fae5', color: '#059669' }}>
                  <AssessmentIcon />
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>

      <Grid2 container spacing={3}>
        <Grid2 size={{ xs: 12, lg: 7 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                <Typography variant="h6">Recent Analysis Activity</Typography>
                <Button size="small" onClick={() => navigate('/app/reports')}>View History</Button>
              </Stack>
              {data?.recentActivity?.length ? (
                <List disablePadding>
                  {data.recentActivity.map((item) => (
                    <ListItem key={item.id} divider sx={{ px: 0 }}>
                      <ListItemText
                        primary={
                          <Stack direction="row" spacing={1} alignItems="center">
                            <Typography variant="subtitle2">{item.question}</Typography>
                            <Chip size="small" label={item.datasetName || 'Dataset'} variant="outlined" />
                          </Stack>
                        }
                        secondary={
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                            {item.answerText}
                          </Typography>
                        }
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3 }}>
                  No questions asked yet. Open the AI Analytics Workspace to explore your datasets.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid2>

        <Grid2 size={{ xs: 12, lg: 5 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                <Typography variant="h6">Your Datasets</Typography>
                <Button size="small" onClick={() => navigate('/app/datasets')}>Manage</Button>
              </Stack>
              {data?.recentDatasets?.length ? (
                <List disablePadding>
                  {data.recentDatasets.map((ds) => (
                    <ListItem key={ds.id} divider sx={{ px: 0 }}>
                      <ListItemText
                        primary={ds.name}
                        secondary={`${ds.rowCount.toLocaleString()} rows • ${ds.columnCount} columns • ${ds.fileFormat.toUpperCase()}`}
                      />
                      <Chip
                        size="small"
                        label={ds.status}
                        color={ds.status === 'READY' ? 'success' : ds.status === 'FAILED' ? 'error' : 'warning'}
                      />
                    </ListItem>
                  ))}
                </List>
              ) : (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3 }}>
                  No datasets uploaded yet.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>
    </Box>
  );
}
