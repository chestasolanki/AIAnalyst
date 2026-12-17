import React, { useEffect, useState, useMemo } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  List,
  ListItemButton,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import CodeIcon from '@mui/icons-material/Code';
import AddCommentIcon from '@mui/icons-material/AddComment';
import SearchIcon from '@mui/icons-material/Search';
import DownloadIcon from '@mui/icons-material/Download';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import PushPinIcon from '@mui/icons-material/PushPin';
import api from '../../api/client';
import ChartRenderer from '../../components/ChartRenderer';

export default function AnalyticsWorkspacePage() {
  const [datasets, setDatasets] = useState([]);
  const [datasetId, setDatasetId] = useState('');
  const [history, setHistory] = useState([]);
  const [threadSearch, setThreadSearch] = useState('');
  const [conversationId, setConversationId] = useState(() => `conv-${Date.now()}`);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [loadingDatasets, setLoadingDatasets] = useState(true);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [showPlanMap, setShowPlanMap] = useState({});
  const [saveDialog, setSaveDialog] = useState({ open: false, item: null, title: '', description: '' });
  const [saveMsg, setSaveMsg] = useState('');

  const loadHistory = async (dsId) => {
    if (!dsId) return;
    try {
      const { data } = await api.get('/analytics/history', { params: { datasetId: dsId } });
      setHistory(data.history || []);
    } catch {
      setHistory([]);
    }
  };

  useEffect(() => {
    api
      .get('/datasets')
      .then((res) => {
        const ready = (res.data.datasets || []).filter((d) => d.status === 'READY');
        setDatasets(ready);
        if (ready.length) {
          const hrFirst = ready.find((d) => d.name.toLowerCase().includes('hr'));
          const chosen = hrFirst || ready[0];
          setDatasetId(chosen.id);
          loadHistory(chosen.id);
        }
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load datasets'))
      .finally(() => setLoadingDatasets(false));
  }, []);

  const selectedDataset = datasets.find((d) => d.id === datasetId);

  // Group history items into conversation threads for the left sidebar
  const threads = useMemo(() => {
    const map = new Map();
    for (const item of history) {
      const cid = item.conversationId || item.id;
      if (!map.has(cid)) {
        map.set(cid, {
          conversationId: cid,
          title: item.question,
          snippet: item.answerText,
          createdAt: item.createdAt,
          turns: [],
        });
      }
      map.get(cid).turns.push(item);
    }
    const list = Array.from(map.values()).map((t) => ({
      ...t,
      turns: t.turns.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)),
      title: t.turns[t.turns.length - 1]?.question || t.title,
      snippet: t.turns[0]?.answerText || t.snippet,
    }));
    const q = threadSearch.trim().toLowerCase();
    return q ? list.filter((t) => t.title.toLowerCase().includes(q) || t.snippet.toLowerCase().includes(q)) : list;
  }, [history, threadSearch]);

  const starterQuestions = selectedDataset
    ? selectedDataset.name.toLowerCase().includes('hr')
      ? [
          'What is the headcount by team?',
          'What is the average tenure by team?',
          'Show training completion by team',
          'What is the average attendance by location?',
          'Show headcount by location',
          'What is the correlation between TrainingCompletionPct and PerformanceScore?',
          'What is the average salary by team?',
        ]
      : (() => {
          const numCol = selectedDataset.columns?.find((c) => c.inferredType === 'numeric')?.name || 'value';
          const catCol = selectedDataset.columns?.find((c) => c.inferredType === 'categorical')?.name || 'category';
          const dateCol = selectedDataset.columns?.find((c) => c.inferredType === 'datetime')?.name;
          return [
            `What is the total ${numCol} by ${catCol}?`,
            dateCol ? `Show the monthly trend of ${numCol}` : `Show summary statistics for ${numCol}`,
            `Detect outliers and anomalies in ${numCol}`,
            `What are the top 5 ${catCol} by ${numCol}?`,
          ];
        })()
    : [];

  const sendQuestion = async (qText) => {
    const q = (qText ?? question).trim();
    if (!q || !datasetId) return;
    setError('');
    setSaveMsg('');
    setAsking(true);
    setQuestion('');

    try {
      const { data } = await api.post('/analytics/ask', {
        datasetId,
        question: q,
        conversationId,
      });
      setMessages((prev) => [...prev, data.query]);
      loadHistory(datasetId);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to execute natural-language query');
    } finally {
      setAsking(false);
    }
  };

  const handleSaveReport = async () => {
    if (!saveDialog.item) return;
    try {
      const q = saveDialog.item;
      await api.post('/reports', {
        datasetId: q.datasetId,
        queryHistoryId: q.id,
        title: saveDialog.title || q.question,
        description: saveDialog.description || q.interpretedIntent,
        reportType: 'ANALYSIS_REPORT',
        chartConfig: q.chartConfig,
        content: {
          question: q.question,
          answerText: q.answerText,
          numericSummary: q.numericSummary,
          rows: q.resultRows,
        },
      });
      setSaveDialog({ open: false, item: null, title: '', description: '' });
      setSaveMsg('Saved to Reports & History!');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save report');
    }
  };

  const downloadQueryCsv = async (queryId) => {
    try {
      const response = await api.get(`/reports/history/${queryId}/export/csv`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `query_${queryId.slice(0, 8)}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError('Failed to export CSV');
    }
  };

  if (loadingDatasets) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'center' }} spacing={2} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h4">AI Insights Chat</Typography>
          <Typography variant="body2" color="text.secondary">
            Ask plain-language questions and inspect the SQL, deterministic calculations, and charts.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <FormControl size="small" sx={{ minWidth: 250, bgcolor: '#fff' }}>
            <InputLabel>Datasource</InputLabel>
            <Select
              label="Datasource"
              value={datasetId}
              onChange={(e) => {
                setDatasetId(e.target.value);
                setMessages([]);
                setConversationId(`conv-${Date.now()}`);
                loadHistory(e.target.value);
              }}
            >
              {datasets.map((ds) => (
                <MenuItem key={ds.id} value={ds.id}>
                  {ds.name} ({ds.rowCount} rows)
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Button
            variant="contained"
            startIcon={<AddCommentIcon />}
            onClick={() => {
              setMessages([]);
              setConversationId(`conv-${Date.now()}`);
            }}
          >
            New Chat
          </Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {saveMsg && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSaveMsg('')}>{saveMsg}</Alert>}

      {!selectedDataset ? (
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
              }}
            >
              Load HR Sample
            </Button>
          }
        >
          No datasets found yet. Load the sample HR dataset or upload a CSV in Datasets to start asking questions.
        </Alert>
      ) : (
        <Box sx={{ display: 'flex', gap: 2.5, alignItems: 'flex-start', flexDirection: { xs: 'column', lg: 'row' } }}>
          {/* Left Thread History Panel (matching Image 1) */}
          <Paper
            variant="outlined"
            sx={{
              width: { xs: '100%', lg: 290 },
              flexShrink: 0,
              borderRadius: 3,
              bgcolor: '#ffffff',
              overflow: 'hidden',
            }}
          >
            <Box sx={{ p: 2, borderBottom: '1px solid #f1f5f9' }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                <Typography variant="subtitle1" fontWeight={700}>
                  Chat ({threads.length})
                </Typography>
                <Tooltip title="New Chat">
                  <IconButton
                    size="small"
                    color="primary"
                    onClick={() => {
                      setMessages([]);
                      setConversationId(`conv-${Date.now()}`);
                    }}
                  >
                    <AddCommentIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Stack>
              <TextField
                size="small"
                fullWidth
                placeholder="Search threads..."
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" sx={{ color: '#94a3b8' }} />
                    </InputAdornment>
                  ),
                }}
              />
            </Box>

            <List disablePadding sx={{ maxHeight: 540, overflowY: 'auto', p: 1 }}>
              {threads.length === 0 ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 2, textAlign: 'center' }}>
                  No saved threads yet for this dataset. Ask a question to start one.
                </Typography>
              ) : (
                threads.map((t) => {
                  const isActive = t.conversationId === conversationId && messages.length > 0;
                  return (
                    <ListItemButton
                      key={t.conversationId}
                      selected={isActive}
                      onClick={() => {
                        setConversationId(t.conversationId);
                        setMessages(t.turns);
                      }}
                      sx={{
                        borderRadius: 2.5,
                        mb: 0.8,
                        p: 1.4,
                        display: 'block',
                        border: isActive ? '1px solid #c7d2fe' : '1px solid #f1f5f9',
                        bgcolor: isActive ? '#eef2ff' : '#ffffff',
                        '&:hover': { bgcolor: '#f8fafc' },
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ mb: 0.4 }}>
                        <Stack direction="row" spacing={0.6} alignItems="center" sx={{ minWidth: 0 }}>
                          <PushPinIcon sx={{ fontSize: 13, color: '#6366f1', flexShrink: 0 }} />
                          <Typography variant="body2" noWrap fontWeight={600}>
                            {t.title}
                          </Typography>
                        </Stack>
                        <Chip
                          size="small"
                          label={new Date(t.createdAt).toLocaleDateString()}
                          sx={{ height: 18, fontSize: 10, bgcolor: '#f1f5f9' }}
                        />
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {t.snippet}
                      </Typography>
                    </ListItemButton>
                  );
                })
              )}
            </List>
          </Paper>

          {/* Right Main Analytics Canvas */}
          <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            {messages.length === 0 && (
              <Card sx={{ mb: 2.5, bgcolor: '#ffffff' }}>
                <CardContent>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <AutoAwesomeIcon color="primary" fontSize="small" />
                    <Typography variant="subtitle1" fontWeight={700}>
                      Ready: {selectedDataset.name}
                    </Typography>
                    <Chip size="small" label={`${selectedDataset.rowCount} rows`} />
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    Available fields: {(selectedDataset.columns || []).map((c) => c.name).join(', ')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1, fontWeight: 600 }}>
                    Suggested questions:
                  </Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {starterQuestions.map((sq) => (
                      <Chip
                        key={sq}
                        label={sq}
                        onClick={() => sendQuestion(sq)}
                        clickable
                        color="primary"
                        variant="outlined"
                        sx={{ borderRadius: 2 }}
                      />
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            )}

            <Stack spacing={2.5} sx={{ mb: 2.5 }}>
              {messages.map((m) => (
                <Card key={m.id} sx={{ bgcolor: '#ffffff' }}>
                  <CardContent>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1.5 }}>
                      <Box>
                        <Chip
                          size="small"
                          label={m.aiProvider || 'analytics'}
                          sx={{ mb: 0.7, bgcolor: '#eef2ff', color: '#4f46e5', fontWeight: 600, fontSize: 11 }}
                        />
                        <Typography variant="h6">{m.question}</Typography>
                      </Box>
                      <Stack direction="row" spacing={0.5}>
                        {m.resultRows?.length > 0 && (
                          <Tooltip title="Download CSV">
                            <IconButton size="small" onClick={() => downloadQueryCsv(m.id)}>
                              <DownloadIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title="Copy Answer">
                          <IconButton size="small" onClick={() => navigator.clipboard?.writeText(m.answerText)}>
                            <ContentCopyIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="View Query Plan JSON">
                          <IconButton
                            size="small"
                            onClick={() => setShowPlanMap((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                          >
                            <CodeIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<BookmarkAddIcon />}
                          onClick={() =>
                            setSaveDialog({
                              open: true,
                              item: m,
                              title: m.chartConfig?.title || m.question,
                              description: m.interpretedIntent || '',
                            })
                          }
                        >
                          Save
                        </Button>
                      </Stack>
                    </Stack>

                    <Alert severity={m.insights?.isUnsupported ? 'warning' : 'success'} icon={<AutoAwesomeIcon />} sx={{ mb: 2 }}>
                      <Typography variant="body2" sx={{ fontWeight: 500 }}>
                        {m.answerText}
                      </Typography>
                    </Alert>

                    {(m.insights?.sqlQuery || m.insights?.calculationExplanation) && (
                      <Paper variant="outlined" sx={{ p: 1.5, mb: 2, bgcolor: '#f8fafc', borderColor: '#e2e8f0' }}>
                        <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155', display: 'block', mb: 0.4 }}>
                          Calculation &amp; SQL Logic
                        </Typography>
                        {m.insights?.calculationExplanation && (
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 0.8 }}>
                            {m.insights.calculationExplanation}
                          </Typography>
                        )}
                        {m.insights?.sqlQuery && (
                          <Box
                            component="code"
                            sx={{
                              display: 'block',
                              p: 1,
                              borderRadius: 1.5,
                              bgcolor: '#0f172a',
                              color: '#38bdf8',
                              fontSize: 12,
                              overflowX: 'auto',
                            }}
                          >
                            {m.insights.sqlQuery}
                          </Box>
                        )}
                      </Paper>
                    )}

                    <Collapse in={Boolean(showPlanMap[m.id])}>
                      <Paper variant="outlined" sx={{ p: 1.5, mb: 2, bgcolor: '#0f172a', color: '#e2e8f0', overflowX: 'auto' }}>
                        <Typography variant="caption" sx={{ color: '#84cc16', display: 'block', mb: 0.5 }}>
                          Intent: {m.interpretedIntent} • Engine: {m.insights?.engine || m.aiProvider} • Latency: {m.executionTimeMs}ms
                        </Typography>
                        <pre style={{ margin: 0, fontSize: 12 }}>{JSON.stringify(m.generatedPlan, null, 2)}</pre>
                      </Paper>
                    </Collapse>

                    {m.resultRows?.length > 0 && (
                      <Box sx={{ mt: 1.5 }}>
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                          {m.chartConfig?.title || 'Analytical Visualization'}
                        </Typography>
                        <ChartRenderer chartConfig={m.chartConfig} rows={m.resultRows} height={290} />
                      </Box>
                    )}

                    {m.insights?.followUpSuggestions?.length > 0 && (
                      <>
                        <Divider sx={{ my: 2 }} />
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1, fontWeight: 600 }}>
                          Follow-up questions:
                        </Typography>
                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                          {m.insights.followUpSuggestions.map((fup) => (
                            <Chip key={fup} label={fup} size="small" variant="outlined" clickable onClick={() => sendQuestion(fup)} />
                          ))}
                        </Stack>
                      </>
                    )}
                  </CardContent>
                </Card>
              ))}
            </Stack>

            {/* Bottom Prompt Box (matching Image 1) */}
            <Paper
              component="form"
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion();
              }}
              elevation={0}
              sx={{
                p: 1.2,
                position: 'sticky',
                bottom: 16,
                border: '1px solid #cbd5e1',
                borderRadius: 3.5,
                bgcolor: '#ffffff',
                boxShadow: '0 6px 20px rgba(15, 23, 42, 0.06)',
              }}
            >
              <Stack direction="row" spacing={1.5} alignItems="center">
                <TextField
                  fullWidth
                  size="small"
                  variant="standard"
                  InputProps={{ disableUnderline: true, sx: { px: 1.2, fontSize: 14.5 } }}
                  placeholder={`Ask anything about "${selectedDataset.name}"...`}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  disabled={asking}
                />
                <IconButton
                  type="submit"
                  disabled={asking || !question.trim()}
                  sx={{
                    bgcolor: '#0f172a',
                    color: '#fff',
                    width: 38,
                    height: 38,
                    '&:hover': { bgcolor: '#4f46e5' },
                    '&.Mui-disabled': { bgcolor: '#e2e8f0', color: '#94a3b8' },
                  }}
                >
                  {asking ? <CircularProgress size={16} color="inherit" /> : <SendIcon fontSize="small" />}
                </IconButton>
              </Stack>
            </Paper>
          </Box>
        </Box>
      )}

      <Dialog open={saveDialog.open} onClose={() => setSaveDialog({ open: false, item: null, title: '', description: '' })} maxWidth="sm" fullWidth>
        <DialogTitle>Save Analysis Report</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Report Title"
              fullWidth
              value={saveDialog.title}
              onChange={(e) => setSaveDialog({ ...saveDialog, title: e.target.value })}
            />
            <TextField
              label="Notes / Description"
              fullWidth
              multiline
              rows={3}
              value={saveDialog.description}
              onChange={(e) => setSaveDialog({ ...saveDialog, description: e.target.value })}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSaveDialog({ open: false, item: null, title: '', description: '' })}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveReport}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
