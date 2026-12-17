import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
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
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import api from '../../api/client';

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'USER',
  status: 'ACTIVE',
  datasetQuota: '',
  dailyQueryQuota: '',
  requireEmailOtp: false,
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/users', {
        params: { search, role: roleFilter, status: statusFilter },
      });
      setUsers(data.users || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [roleFilter, statusFilter]);

  const handleUpdate = async (id, patch) => {
    setError('');
    try {
      await api.patch(`/admin/users/${id}`, patch);
      await loadUsers();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update user');
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setCreateError('');
    setError('');
    setSuccess('');
    setCreating(true);
    try {
      const dsQuota = form.datasetQuota !== '' && Number(form.datasetQuota) > 0 ? Number(form.datasetQuota) : null;
      const dqQuota = form.dailyQueryQuota !== '' && Number(form.dailyQueryQuota) > 0 ? Number(form.dailyQueryQuota) : null;
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
        status: form.status,
        requireEmailOtp: form.requireEmailOtp,
        datasetQuota: dsQuota,
        dailyQueryQuota: dqQuota,
      };
      const { data } = await api.post('/admin/users', payload);
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      const otpHint = data.otpMeta?.devOtp ? ` (Dev OTP: ${data.otpMeta.devOtp})` : '';
      setSuccess(
        `User "${data.user.email}" created${form.requireEmailOtp ? ' and OTP verification email dispatched via Resend' : ''}${otpHint}.`
      );
      await loadUsers();
    } catch (err) {
      setCreateError(err.response?.data?.message || err.response?.data?.error || 'Failed to create user');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4">User Management</Typography>
          <Typography variant="body2" color="text.secondary">
            Create users, search and filter accounts, assign roles, activate/deactivate accounts, and monitor activity.
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<PersonAddIcon />}
          onClick={() => {
            setCreateError('');
            setCreateOpen(true);
          }}
        >
          Create User
        </Button>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2.5 }}>
        <TextField
          size="small"
          label="Search name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
          sx={{ minWidth: 260 }}
        />
        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>Role</InputLabel>
          <Select label="Role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <MenuItem value="ALL">All Roles</MenuItem>
            <MenuItem value="USER">USER</MenuItem>
            <MenuItem value="ADMIN">ADMIN</MenuItem>
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>Status</InputLabel>
          <Select label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <MenuItem value="ALL">All Statuses</MenuItem>
            <MenuItem value="ACTIVE">ACTIVE</MenuItem>
            <MenuItem value="INACTIVE">INACTIVE</MenuItem>
          </Select>
        </FormControl>
      </Stack>

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
          <CircularProgress />
        </Box>
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow sx={{ bgcolor: '#f8fafc' }}>
                <TableCell sx={{ fontWeight: 700 }}>User</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Email Verified</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Role</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Active</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Datasets</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Queries</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Reports</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Last Active</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id} hover>
                  <TableCell>
                    <Typography variant="subtitle2">{u.name}</Typography>
                    <Typography variant="caption" color="text.secondary">{u.email}</Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={u.emailVerified ? 'Verified' : 'Pending OTP'}
                      color={u.emailVerified ? 'success' : 'warning'}
                      variant="outlined"
                    />
                  </TableCell>
                  <TableCell>
                    <Select
                      size="small"
                      value={u.role}
                      onChange={(e) => handleUpdate(u.id, { role: e.target.value })}
                    >
                      <MenuItem value="USER">USER</MenuItem>
                      <MenuItem value="ADMIN">ADMIN</MenuItem>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Switch
                        checked={u.status === 'ACTIVE'}
                        onChange={(e) => handleUpdate(u.id, { status: e.target.checked ? 'ACTIVE' : 'INACTIVE' })}
                        size="small"
                      />
                      <Chip size="small" label={u.status} color={u.status === 'ACTIVE' ? 'success' : 'default'} />
                    </Stack>
                  </TableCell>
                  <TableCell>{u._count?.datasets ?? 0}</TableCell>
                  <TableCell>{u._count?.queries ?? 0}</TableCell>
                  <TableCell>{u._count?.reports ?? 0}</TableCell>
                  <TableCell>{u.lastActiveAt ? new Date(u.lastActiveAt).toLocaleString() : 'Never'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <Box component="form" onSubmit={handleCreateUser}>
          <DialogTitle>Create New User</DialogTitle>
          <DialogContent>
            {createError && (
              <Alert severity="error" sx={{ mb: 2, mt: 0.5 }} onClose={() => setCreateError('')}>
                {createError}
              </Alert>
            )}
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="Full Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                fullWidth
                size="small"
              />
              <TextField
                label="Email Address"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
                fullWidth
                size="small"
              />
              <TextField
                label="Temporary Password (min 6 chars)"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                fullWidth
                size="small"
              />
              <Stack direction="row" spacing={2}>
                <FormControl fullWidth size="small">
                  <InputLabel>Role</InputLabel>
                  <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    <MenuItem value="USER">USER</MenuItem>
                    <MenuItem value="ADMIN">ADMIN</MenuItem>
                  </Select>
                </FormControl>
                <FormControl fullWidth size="small">
                  <InputLabel>Status</InputLabel>
                  <Select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <MenuItem value="ACTIVE">ACTIVE</MenuItem>
                    <MenuItem value="INACTIVE">INACTIVE</MenuItem>
                  </Select>
                </FormControl>
              </Stack>
              <Stack direction="row" spacing={2}>
                <TextField
                  label="Custom Dataset Quota (optional)"
                  type="number"
                  size="small"
                  fullWidth
                  inputProps={{ min: 0, max: 1000 }}
                  helperText="Leave blank or 0 for platform default"
                  value={form.datasetQuota}
                  onChange={(e) => setForm({ ...form, datasetQuota: e.target.value })}
                />
                <TextField
                  label="Daily Query Quota (optional)"
                  type="number"
                  size="small"
                  fullWidth
                  inputProps={{ min: 0, max: 10000 }}
                  helperText="Leave blank or 0 for platform default"
                  value={form.dailyQueryQuota}
                  onChange={(e) => setForm({ ...form, dailyQueryQuota: e.target.value })}
                />
              </Stack>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.requireEmailOtp}
                    onChange={(e) => setForm({ ...form, requireEmailOtp: e.target.checked })}
                  />
                }
                label="Send OTP email verification via Resend before first sign-in"
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating}>
              {creating ? 'Creating...' : 'Create User'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
