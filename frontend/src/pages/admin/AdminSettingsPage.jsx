import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid2,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import api from '../../api/client';

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [setRes, logRes] = await Promise.all([api.get('/admin/settings'), api.get('/admin/audit-logs')]);
      setSettings(setRes.data.settings);
      setAuditLogs(logRes.data.logs || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load security settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setMsg('');
    setError('');
    try {
      const { data } = await api.put('/admin/settings', {
        maxFileSizeMb: Number(settings.maxFileSizeMb),
        allowedFormats: settings.allowedFormats,
        defaultDatasetQuota: Number(settings.defaultDatasetQuota),
        defaultDailyQueryQuota: Number(settings.defaultDailyQueryQuota),
        defaultRetentionDays: Number(settings.defaultRetentionDays),
        aiModelName: settings.aiModelName,
        enableAiInsights: Boolean(settings.enableAiInsights),
        permissions: settings.permissions,
      });
      setSettings(data.settings);
      setMsg('Platform configuration & RBAC permissions saved.');
      const logRes = await api.get('/admin/audit-logs');
      setAuditLogs(logRes.data.logs || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const togglePermission = (role, permKey) => {
    setSettings((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [role]: {
          ...(prev.permissions?.[role] || {}),
          [permKey]: !prev.permissions?.[role]?.[permKey],
        },
      },
    }));
  };

  if (loading || !settings) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  const permKeys = Object.keys(settings.permissions?.ADMIN || {});

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">Security & Platform Settings</Typography>
          <Typography variant="body2" color="text.secondary">
            Configure role-based permissions, upload limits, allowed formats, user quotas, and review audit logs.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<SaveIcon />} disabled={saving} onClick={handleSave}>
          {saving ? 'Saving...' : 'Save Settings'}
        </Button>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {msg && <Alert severity="success" sx={{ mb: 2 }}>{msg}</Alert>}

      <Grid2 container spacing={3} sx={{ mb: 4 }}>
        <Grid2 size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>Platform Quotas & Upload Limits</Typography>
              <Stack spacing={2}>
                <TextField
                  label="Max File Upload Size (MB)"
                  type="number"
                  size="small"
                  value={settings.maxFileSizeMb}
                  onChange={(e) => setSettings({ ...settings, maxFileSizeMb: e.target.value })}
                />
                <TextField
                  label="Allowed File Formats (comma-separated)"
                  size="small"
                  value={settings.allowedFormats}
                  onChange={(e) => setSettings({ ...settings, allowedFormats: e.target.value })}
                />
                <TextField
                  label="Default Datasets Quota per User"
                  type="number"
                  size="small"
                  value={settings.defaultDatasetQuota}
                  onChange={(e) => setSettings({ ...settings, defaultDatasetQuota: e.target.value })}
                />
                <TextField
                  label="Default Daily Query Quota per User"
                  type="number"
                  size="small"
                  value={settings.defaultDailyQueryQuota}
                  onChange={(e) => setSettings({ ...settings, defaultDailyQueryQuota: e.target.value })}
                />
                <TextField
                  label="Default Retention Policy (Days)"
                  type="number"
                  size="small"
                  value={settings.defaultRetentionDays}
                  onChange={(e) => setSettings({ ...settings, defaultRetentionDays: e.target.value })}
                />
                <TextField
                  label="LangChain Groq Model Name"
                  size="small"
                  value={settings.aiModelName}
                  onChange={(e) => setSettings({ ...settings, aiModelName: e.target.value })}
                />
                <FormControlLabel
                  control={
                    <Switch
                      checked={Boolean(settings.enableAiInsights)}
                      onChange={(e) => setSettings({ ...settings, enableAiInsights: e.target.checked })}
                    />
                  }
                  label="Enable Automated AI Insights"
                />
              </Stack>
            </CardContent>
          </Card>
        </Grid2>

        <Grid2 size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>Role-Based Permissions Matrix</Typography>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ bgcolor: '#f8fafc' }}>
                      <TableCell sx={{ fontWeight: 700 }}>Capability</TableCell>
                      <TableCell sx={{ fontWeight: 700 }} align="center">USER</TableCell>
                      <TableCell sx={{ fontWeight: 700 }} align="center">ADMIN</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {permKeys.map((pk) => (
                      <TableRow key={pk}>
                        <TableCell>{pk}</TableCell>
                        <TableCell align="center">
                          <Checkbox
                            size="small"
                            checked={Boolean(settings.permissions?.USER?.[pk])}
                            onChange={() => togglePermission('USER', pk)}
                          />
                        </TableCell>
                        <TableCell align="center">
                          <Checkbox
                            size="small"
                            checked={Boolean(settings.permissions?.ADMIN?.[pk])}
                            onChange={() => togglePermission('ADMIN', pk)}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>

      <Typography variant="h6" sx={{ mb: 1.5 }}>Security Audit Logs</Typography>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: '#f8fafc' }}>
              <TableCell sx={{ fontWeight: 700 }}>Action</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Actor</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Resource</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Details</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Timestamp</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {auditLogs.map((log) => (
              <TableRow key={log.id} hover>
                <TableCell>
                  <Chip size="small" label={log.action} variant="outlined" />
                </TableCell>
                <TableCell>{log.actorEmail || 'System'}</TableCell>
                <TableCell>{log.resourceType ? `${log.resourceType}` : '—'}</TableCell>
                <TableCell sx={{ fontSize: 12, color: 'text.secondary', maxWidth: 320 }}>
                  {log.details ? JSON.stringify(log.details) : '—'}
                </TableCell>
                <TableCell>{new Date(log.createdAt).toLocaleString()}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
