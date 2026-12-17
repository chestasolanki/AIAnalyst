import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Grid2,
  IconButton,
  InputAdornment,
  Link,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SendIcon from '@mui/icons-material/Send';
import MarkEmailReadIcon from '@mui/icons-material/MarkEmailRead';
import LockResetIcon from '@mui/icons-material/LockReset';
import PersonIcon from '@mui/icons-material/Person';
import SettingsIcon from '@mui/icons-material/Settings';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import EqualizerIcon from '@mui/icons-material/Equalizer';
import BoltIcon from '@mui/icons-material/Bolt';
import BarChartIcon from '@mui/icons-material/BarChart';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { useAuth } from '../context/AuthContext';

const PREVIEW_BARS = [24, 34, 42, 48, 56, 70, 88, 80];
const DONUT_LEGEND = [
  { label: 'Electronics', pct: '42%', color: '#818cf8' },
  { label: 'Fashion', pct: '28%', color: '#38bdf8' },
  { label: 'Home', pct: '18%', color: '#a855f7' },
  { label: 'Others', pct: '12%', color: '#34d399' },
];

export default function LoginPage() {
  // mode: 'signin' | 'register' | 'verify-otp' | 'forgot-email' | 'forgot-reset'
  const [mode, setMode] = useState('signin');
  const [portal, setPortal] = useState('USER');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { login, register, verifyRegistrationOtp, resendOtp, forgotPassword, resetPassword } = useAuth();
  const navigate = useNavigate();

  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const user = await login(email, password, portal);
      navigate(portal === 'ADMIN' && user.role === 'ADMIN' ? '/admin/overview' : '/app/overview');
    } catch (err) {
      const data = err.response?.data;
      if (data?.requiresVerification) {
        setEmail(data.email || email);
        setMode('verify-otp');
        setInfo('Your account needs email verification. Enter your 6-digit OTP or click Resend OTP.');
      } else {
        setError(data?.message || data?.error || 'Authentication failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      const res = await register(name, email, password);
      setOtp('');
      setMode('verify-otp');
      const devHint = res.devOtp ? ` (Dev mode OTP: ${res.devOtp})` : '';
      setInfo(`${res.message}${devHint}`);
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyRegistrationOtp = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await verifyRegistrationOtp(email, otp);
      navigate(user.role === 'ADMIN' ? '/admin/overview' : '/app/overview');
    } catch (err) {
      setError(err.response?.data?.error || 'Invalid or expired OTP');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async (type) => {
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await resendOtp(email, type);
      const devHint = res.devOtp ? ` (Dev mode OTP: ${res.devOtp})` : '';
      setInfo(`${res.message}${devHint}`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to resend OTP');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotEmail = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await forgotPassword(email);
      setOtp('');
      setPassword('');
      setConfirmPassword('');
      setMode('forgot-reset');
      const devHint = res.devOtp ? ` (Dev mode OTP: ${res.devOtp})` : '';
      setInfo(`${res.message}${devHint}`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to send reset OTP');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (password !== confirmPassword) {
      setError('New passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      const res = await resetPassword(email, otp, password);
      setMode('signin');
      setPassword('');
      setConfirmPassword('');
      setOtp('');
      setInfo(res.message);
    } catch (err) {
      setError(err.response?.data?.error || 'Password reset failed');
    } finally {
      setSubmitting(false);
    }
  };

  const quickDemoLogin = async (demoEmail, demoPassword, targetPortal) => {
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      await login(demoEmail, demoPassword, targetPortal);
      navigate(targetPortal === 'ADMIN' ? '/admin/overview' : '/app/overview');
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const activeTab = mode === 'register' || mode === 'verify-otp' ? 1 : 0;

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        position: 'relative',
        overflow: 'hidden',
        background:
          'radial-gradient(circle at 20% 20%, rgba(109, 40, 217, 0.35) 0%, transparent 45%), radial-gradient(circle at 80% 80%, rgba(79, 70, 229, 0.3) 0%, transparent 50%), linear-gradient(135deg, #0b091e 0%, #190e42 52%, #31176b 100%)',
        p: { xs: 2.5, md: 5 },
      }}
    >
      <Grid2 container spacing={{ xs: 4, md: 6 }} alignItems="center" sx={{ maxWidth: 1140, mx: 'auto', width: '100%', position: 'relative', zIndex: 1 }}>
        {/* Left Hero & Glassmorphic Analytics Preview */}
        <Grid2 size={{ xs: 12, md: 6.5 }} sx={{ color: '#fff' }}>
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 2.5 }}>
            <Box
              sx={{
                width: 38,
                height: 38,
                borderRadius: 2.5,
                background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 6px 20px rgba(99, 102, 241, 0.45)',
              }}
            >
              <TrendingUpIcon sx={{ color: '#fff', fontSize: 21 }} />
            </Box>
            <Typography variant="h5" sx={{ fontWeight: 800, letterSpacing: '-0.01em' }}>
              Ask Your Data
            </Typography>
            <Chip
              size="small"
              label="AI Analytics"
              sx={{
                bgcolor: 'rgba(139, 92, 246, 0.22)',
                color: '#e0e7ff',
                border: '1px solid rgba(167, 139, 250, 0.4)',
                fontWeight: 600,
                fontSize: 12,
              }}
            />
          </Stack>

          <Typography
            variant="h2"
            sx={{
              fontWeight: 800,
              fontSize: { xs: '2.1rem', md: '2.85rem' },
              lineHeight: 1.12,
              letterSpacing: '-0.03em',
              mb: 1.5,
            }}
          >
            Turn your data into
            <br />
            clear{' '}
            <Box
              component="span"
              sx={{
                background: 'linear-gradient(90deg, #818cf8 0%, #c084fc 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              insights
            </Box>
          </Typography>

          <Typography variant="body1" sx={{ color: '#cbd5e1', mb: 3, maxWidth: 480, lineHeight: 1.55 }}>
            Upload your data, ask questions in natural language, and get accurate answers, visualizations, and reports.
          </Typography>

          {/* Glassmorphic Analytics Window */}
          <Box
            sx={{
              maxWidth: 500,
              borderRadius: 4,
              p: 2.2,
              mb: 3,
              background: 'rgba(22, 18, 56, 0.68)',
              backdropFilter: 'blur(18px)',
              border: '1px solid rgba(139, 92, 246, 0.35)',
              boxShadow: '0 24px 60px rgba(10, 6, 32, 0.65), 0 0 40px rgba(99, 102, 241, 0.2)',
            }}
          >
            <Stack direction="row" spacing={0.8} sx={{ mb: 1.8 }}>
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: '#ef4444' }} />
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: '#f59e0b' }} />
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: '#10b981' }} />
            </Stack>

            {/* 3 KPI Mini-Cards */}
            <Grid2 container spacing={1.2} sx={{ mb: 1.6 }}>
              {[
                { icon: <EqualizerIcon sx={{ fontSize: 16, color: '#60a5fa' }} />, title: 'Revenue', val: '₹24.8 L', delta: '↑ +12%' },
                { icon: <Inventory2OutlinedIcon sx={{ fontSize: 16, color: '#c084fc' }} />, title: 'Orders', val: '1,240', delta: '↑ +8%' },
                { icon: <LayersOutlinedIcon sx={{ fontSize: 16, color: '#a5b4fc' }} />, title: 'Avg. Value', val: '₹2,000', delta: '↑ +5%' },
              ].map((kpi, i) => (
                <Grid2 size={{ xs: 4 }} key={i}>
                  <Box
                    sx={{
                      p: 1.2,
                      borderRadius: 2.5,
                      bgcolor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.09)',
                    }}
                  >
                    <Stack direction="row" spacing={0.6} alignItems="center" sx={{ mb: 0.3 }}>
                      {kpi.icon}
                      <Typography variant="caption" sx={{ color: '#94a3b8', fontSize: 10.5 }}>
                        {kpi.title}
                      </Typography>
                    </Stack>
                    <Typography variant="subtitle2" sx={{ color: '#fff', fontWeight: 700, fontSize: 13.5 }}>
                      {kpi.val}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#34d399', fontWeight: 600, fontSize: 10.5 }}>
                      {kpi.delta}
                    </Typography>
                  </Box>
                </Grid2>
              ))}
            </Grid2>

            {/* Bar + Donut + Legend */}
            <Grid2 container spacing={1.2} sx={{ mb: 1.6 }}>
              <Grid2 size={{ xs: 6 }}>
                <Box
                  sx={{
                    height: 112,
                    p: 1.5,
                    borderRadius: 2.5,
                    bgcolor: 'rgba(255, 255, 255, 0.04)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    gap: 0.8,
                  }}
                >
                  {PREVIEW_BARS.map((h, idx) => (
                    <Box
                      key={idx}
                      sx={{
                        flex: 1,
                        height: `${h}%`,
                        borderRadius: '4px 4px 0 0',
                        background: 'linear-gradient(180deg, #818cf8 0%, #4f46e5 100%)',
                        opacity: 0.8 + idx * 0.025,
                      }}
                    />
                  ))}
                </Box>
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <Box
                  sx={{
                    height: 112,
                    px: 1.4,
                    borderRadius: 2.5,
                    bgcolor: 'rgba(255, 255, 255, 0.04)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                  }}
                >
                  <Box
                    sx={{
                      width: 60,
                      height: 60,
                      flexShrink: 0,
                      borderRadius: '50%',
                      background: 'conic-gradient(#818cf8 0% 42%, #38bdf8 42% 70%, #a855f7 70% 88%, #34d399 88% 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Box sx={{ width: 30, height: 30, borderRadius: '50%', bgcolor: '#1b1444' }} />
                  </Box>
                  <Stack spacing={0.4} sx={{ flex: 1, minWidth: 0 }}>
                    {DONUT_LEGEND.map((item) => (
                      <Stack key={item.label} direction="row" justifyContent="space-between" alignItems="center" spacing={0.5}>
                        <Stack direction="row" spacing={0.6} alignItems="center" sx={{ minWidth: 0 }}>
                          <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: item.color, flexShrink: 0 }} />
                          <Typography variant="caption" noWrap sx={{ color: '#cbd5e1', fontSize: 10.5 }}>
                            {item.label}
                          </Typography>
                        </Stack>
                        <Typography variant="caption" sx={{ color: '#94a3b8', fontSize: 10.5, fontWeight: 600 }}>
                          {item.pct}
                        </Typography>
                      </Stack>
                    ))}
                  </Stack>
                </Box>
              </Grid2>
            </Grid2>

            {/* Embedded Query Prompt Pill */}
            <Box
              sx={{
                p: 0.8,
                pl: 1.5,
                borderRadius: 2.5,
                bgcolor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(167, 139, 250, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <AutoAwesomeIcon sx={{ fontSize: 16, color: '#a5b4fc' }} />
                <Typography variant="body2" sx={{ color: '#e2e8f0', fontSize: 13 }}>
                  Which category performed the best?
                </Typography>
              </Stack>
              <Box
                sx={{
                  width: 30,
                  height: 30,
                  borderRadius: 1.8,
                  background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <SendIcon sx={{ fontSize: 15, color: '#fff' }} />
              </Box>
            </Box>
          </Box>

          {/* 3 Bottom Feature Highlights */}
          <Stack direction="row" spacing={3} flexWrap="wrap" useFlexGap>
            {[
              { icon: <BoltIcon sx={{ fontSize: 17, color: '#a5b4fc' }} />, line1: 'Ask in', line2: 'English' },
              { icon: <BarChartIcon sx={{ fontSize: 17, color: '#a5b4fc' }} />, line1: 'Get', line2: 'Visuals' },
              { icon: <DescriptionOutlinedIcon sx={{ fontSize: 17, color: '#a5b4fc' }} />, line1: 'Download', line2: 'Reports' },
            ].map((feat, idx) => (
              <Stack key={idx} direction="row" spacing={1.2} alignItems="center">
                <Box
                  sx={{
                    width: 32,
                    height: 32,
                    borderRadius: 2,
                    bgcolor: 'rgba(139, 92, 246, 0.2)',
                    border: '1px solid rgba(167, 139, 250, 0.25)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {feat.icon}
                </Box>
                <Box>
                  <Typography variant="caption" sx={{ color: '#e2e8f0', display: 'block', lineHeight: 1.2, fontWeight: 600 }}>
                    {feat.line1}
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#cbd5e1', display: 'block', lineHeight: 1.2 }}>
                    {feat.line2}
                  </Typography>
                </Box>
              </Stack>
            ))}
          </Stack>
        </Grid2>

        {/* Right Authentication Card */}
        <Grid2 size={{ xs: 12, md: 5.5 }}>
          <Card
            sx={{
              maxWidth: 430,
              mx: 'auto',
              borderRadius: 4,
              boxShadow: '0 25px 60px rgba(7, 4, 24, 0.5)',
              border: 'none',
              p: 1,
            }}
          >
            <CardContent sx={{ p: { xs: 2.5, sm: 3.5 } }}>
              {(mode === 'signin' || mode === 'register') && (
                <Tabs
                  value={activeTab}
                  onChange={(_, v) => {
                    setError('');
                    setInfo('');
                    setMode(v === 0 ? 'signin' : 'register');
                  }}
                  variant="fullWidth"
                  sx={{
                    mb: 2.5,
                    borderBottom: '1px solid #e2e8f0',
                    '& .MuiTab-root': { fontWeight: 600, fontSize: 14.5 },
                  }}
                >
                  <Tab label="Sign In" />
                  <Tab label="Register" />
                </Tabs>
              )}

              {error && (
                <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>
                  {error}
                </Alert>
              )}
              {info && (
                <Alert severity="info" sx={{ mb: 2 }} onClose={() => setInfo('')}>
                  {info}
                </Alert>
              )}

              {mode === 'signin' && (
                <Box component="form" onSubmit={handleSignIn}>
                  <Stack spacing={2}>
                    <Box>
                      <Typography variant="caption" sx={{ display: 'block', mb: 1, fontWeight: 700, color: '#0f172a', fontSize: 12.5 }}>
                        Choose your portal
                      </Typography>
                      <Grid2 container spacing={1.5}>
                        <Grid2 size={{ xs: 6 }}>
                          <Button
                            fullWidth
                            onClick={() => {
                              setPortal('USER');
                              setError('');
                            }}
                            sx={{
                              py: 1,
                              px: 1.2,
                              borderRadius: 2.5,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              bgcolor: portal === 'USER' ? '#ede9fe' : '#ffffff',
                              color: portal === 'USER' ? '#4f46e5' : '#334155',
                              border: portal === 'USER' ? '1.5px solid #a5b4fc' : '1px solid #e2e8f0',
                              '&:hover': { bgcolor: portal === 'USER' ? '#e0e7ff' : '#f8fafc' },
                            }}
                          >
                            <Stack direction="row" spacing={0.6} alignItems="center">
                              <PersonIcon sx={{ fontSize: 16 }} />
                              <Typography variant="body2" fontWeight={700}>
                                User
                              </Typography>
                            </Stack>
                            <Typography variant="caption" sx={{ fontSize: 10.5, color: portal === 'USER' ? '#6366f1' : '#64748b' }}>
                              Analyze your data
                            </Typography>
                          </Button>
                        </Grid2>
                        <Grid2 size={{ xs: 6 }}>
                          <Button
                            fullWidth
                            onClick={() => {
                              setPortal('ADMIN');
                              setError('');
                            }}
                            sx={{
                              py: 1,
                              px: 1.2,
                              borderRadius: 2.5,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              bgcolor: portal === 'ADMIN' ? '#e0f2fe' : '#ffffff',
                              color: portal === 'ADMIN' ? '#0369a1' : '#334155',
                              border: portal === 'ADMIN' ? '1.5px solid #7dd3fc' : '1px solid #e2e8f0',
                              '&:hover': { bgcolor: portal === 'ADMIN' ? '#bae6fd' : '#f8fafc' },
                            }}
                          >
                            <Stack direction="row" spacing={0.6} alignItems="center">
                              <SettingsIcon sx={{ fontSize: 16 }} />
                              <Typography variant="body2" fontWeight={700}>
                                Admin
                              </Typography>
                            </Stack>
                            <Typography variant="caption" sx={{ fontSize: 10.5, color: portal === 'ADMIN' ? '#0284c7' : '#64748b' }}>
                              Manage users &amp; platform
                            </Typography>
                          </Button>
                        </Grid2>
                      </Grid2>
                    </Box>

                    <TextField
                      placeholder="Email Address"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      fullWidth
                      size="small"
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <MailOutlineIcon fontSize="small" sx={{ color: '#94a3b8' }} />
                          </InputAdornment>
                        ),
                      }}
                    />

                    <TextField
                      placeholder="Password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      fullWidth
                      size="small"
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <LockOutlinedIcon fontSize="small" sx={{ color: '#94a3b8' }} />
                          </InputAdornment>
                        ),
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton size="small" onClick={() => setShowPassword(!showPassword)} edge="end">
                              {showPassword ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                            </IconButton>
                          </InputAdornment>
                        ),
                      }}
                    />

                    <Box sx={{ textAlign: 'right', mt: -0.8 }}>
                      <Link
                        component="button"
                        type="button"
                        variant="caption"
                        sx={{ fontWeight: 600, color: '#4f46e5', textDecoration: 'none' }}
                        onClick={() => {
                          setError('');
                          setInfo('');
                          setMode('forgot-email');
                        }}
                      >
                        Forgot password?
                      </Link>
                    </Box>

                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      disabled={submitting}
                      endIcon={<ArrowForwardIcon />}
                      fullWidth
                      sx={{
                        py: 1.2,
                        borderRadius: 2.5,
                        background: 'linear-gradient(90deg, #5b46e5 0%, #7c3aed 100%)',
                        boxShadow: '0 8px 20px rgba(99, 102, 241, 0.35)',
                        '&:hover': {
                          background: 'linear-gradient(90deg, #4f46e5 0%, #6d28d9 100%)',
                        },
                      }}
                    >
                      {submitting ? 'Signing In...' : portal === 'ADMIN' ? 'Sign In as Admin' : 'Sign In'}
                    </Button>
                  </Stack>
                </Box>
              )}

              {mode === 'register' && (
                <Box component="form" onSubmit={handleRegister}>
                  <Stack spacing={2}>
                    <TextField
                      label="Full Name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <TextField
                      label="Email Address"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <TextField
                      label="Password (min 6 chars)"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <TextField
                      label="Confirm Password"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      disabled={submitting}
                      fullWidth
                      sx={{
                        py: 1.2,
                        borderRadius: 2.5,
                        background: 'linear-gradient(90deg, #5b46e5 0%, #7c3aed 100%)',
                      }}
                    >
                      {submitting ? 'Sending OTP...' : 'Register & Send OTP'}
                    </Button>
                  </Stack>
                </Box>
              )}

              {mode === 'verify-otp' && (
                <Box component="form" onSubmit={handleVerifyRegistrationOtp}>
                  <Stack spacing={2}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <MarkEmailReadIcon color="primary" />
                      <Typography variant="h6">Verify Registration Email</Typography>
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      Enter the 6-digit confirmation OTP sent to <strong>{email}</strong>.
                    </Typography>
                    <TextField
                      label="6-Digit OTP Code"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      fullWidth
                      size="small"
                      inputProps={{ maxLength: 6, inputMode: 'numeric' }}
                    />
                    <Button type="submit" variant="contained" size="large" disabled={submitting || otp.length !== 6} fullWidth>
                      {submitting ? 'Verifying...' : 'Verify & Activate Account'}
                    </Button>
                    <Stack direction="row" justifyContent="space-between">
                      <Button size="small" onClick={() => handleResend('REGISTER_VERIFY')} disabled={submitting}>
                        Resend OTP
                      </Button>
                      <Button size="small" color="inherit" onClick={() => setMode('signin')}>
                        Back to Sign In
                      </Button>
                    </Stack>
                  </Stack>
                </Box>
              )}

              {mode === 'forgot-email' && (
                <Box component="form" onSubmit={handleForgotEmail}>
                  <Stack spacing={2}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <LockResetIcon color="primary" />
                      <Typography variant="h6">Forgot Password</Typography>
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      Enter your account email and we will send a 6-digit verification OTP via Resend.
                    </Typography>
                    <TextField
                      label="Account Email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <Button type="submit" variant="contained" size="large" disabled={submitting} fullWidth>
                      {submitting ? 'Sending OTP...' : 'Send Reset OTP'}
                    </Button>
                    <Button size="small" color="inherit" onClick={() => setMode('signin')}>
                      Back to Sign In
                    </Button>
                  </Stack>
                </Box>
              )}

              {mode === 'forgot-reset' && (
                <Box component="form" onSubmit={handleResetPassword}>
                  <Stack spacing={2}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <LockResetIcon color="primary" />
                      <Typography variant="h6">Reset Your Password</Typography>
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      Enter the 6-digit OTP sent to <strong>{email}</strong> and choose a new password.
                    </Typography>
                    <TextField
                      label="6-Digit OTP Code"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      fullWidth
                      size="small"
                      inputProps={{ maxLength: 6, inputMode: 'numeric' }}
                    />
                    <TextField
                      label="New Password (min 6 chars)"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <TextField
                      label="Confirm New Password"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      fullWidth
                      size="small"
                    />
                    <Button type="submit" variant="contained" size="large" disabled={submitting || otp.length !== 6} fullWidth>
                      {submitting ? 'Resetting...' : 'Verify OTP & Reset Password'}
                    </Button>
                    <Stack direction="row" justifyContent="space-between">
                      <Button size="small" onClick={() => handleResend('PASSWORD_RESET')} disabled={submitting}>
                        Resend OTP
                      </Button>
                      <Button size="small" color="inherit" onClick={() => setMode('signin')}>
                        Back to Sign In
                      </Button>
                    </Stack>
                  </Stack>
                </Box>
              )}

              <Divider sx={{ my: 2.5 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                  Or try a demo
                </Typography>
              </Divider>

              <Grid2 container spacing={1.5}>
                <Grid2 size={{ xs: 6 }}>
                  <Button
                    fullWidth
                    disabled={submitting}
                    onClick={() => quickDemoLogin('analyst@askyourdata.ai', 'Analyst123!', 'USER')}
                    sx={{
                      py: 0.9,
                      px: 1.2,
                      borderRadius: 2.5,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      bgcolor: '#f5f3ff',
                      color: '#4f46e5',
                      border: '1px solid #ddd6fe',
                      '&:hover': { bgcolor: '#ede9fe' },
                    }}
                  >
                    <Stack direction="row" spacing={0.6} alignItems="center">
                      <PersonIcon sx={{ fontSize: 16 }} />
                      <Typography variant="body2" fontWeight={700}>
                        User Demo
                      </Typography>
                    </Stack>
                    <Typography variant="caption" sx={{ fontSize: 10.5, color: '#6366f1' }}>
                      Explore analytics
                    </Typography>
                  </Button>
                </Grid2>
                <Grid2 size={{ xs: 6 }}>
                  <Button
                    fullWidth
                    disabled={submitting}
                    onClick={() => quickDemoLogin('admin@askyourdata.ai', 'Admin123!', 'ADMIN')}
                    sx={{
                      py: 0.9,
                      px: 1.2,
                      borderRadius: 2.5,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      bgcolor: '#f0f9ff',
                      color: '#0369a1',
                      border: '1px solid #bae6fd',
                      '&:hover': { bgcolor: '#e0f2fe' },
                    }}
                  >
                    <Stack direction="row" spacing={0.6} alignItems="center">
                      <SettingsIcon sx={{ fontSize: 16 }} />
                      <Typography variant="body2" fontWeight={700}>
                        Admin Demo
                      </Typography>
                    </Stack>
                    <Typography variant="caption" sx={{ fontSize: 10.5, color: '#0284c7' }}>
                      Explore admin console
                    </Typography>
                  </Button>
                </Grid2>
              </Grid2>
            </CardContent>
          </Card>
        </Grid2>
      </Grid2>
    </Box>
  );
}
