import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Avatar,
  Badge,
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import DashboardIcon from '@mui/icons-material/Dashboard';
import StorageIcon from '@mui/icons-material/Storage';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import BarChartIcon from '@mui/icons-material/BarChart';
import LightbulbIcon from '@mui/icons-material/Lightbulb';
import AssessmentIcon from '@mui/icons-material/Assessment';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import PeopleIcon from '@mui/icons-material/People';
import FolderSharedIcon from '@mui/icons-material/FolderShared';
import MemoryIcon from '@mui/icons-material/Memory';
import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import SecurityIcon from '@mui/icons-material/Security';
import LogoutIcon from '@mui/icons-material/Logout';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { useAuth } from '../context/AuthContext';

const DRAWER_WIDTH = 248;

const userNavItems = [
  { label: 'Overview', path: '/app/overview', icon: <DashboardIcon fontSize="small" /> },
  { label: 'Datasets', path: '/app/datasets', icon: <StorageIcon fontSize="small" /> },
  { label: 'AI Insights Chat', path: '/app/workspace', icon: <AutoAwesomeIcon fontSize="small" /> },
  { label: 'Visualization Studio', path: '/app/studio', icon: <BarChartIcon fontSize="small" /> },
  { label: 'AI Insights', path: '/app/insights', icon: <LightbulbIcon fontSize="small" /> },
  { label: 'Reports & History', path: '/app/reports', icon: <AssessmentIcon fontSize="small" /> },
];

const adminNavGroups = [
  {
    title: 'OVERVIEW',
    items: [{ label: 'Dashboard', path: '/admin/overview', icon: <DashboardIcon fontSize="small" /> }],
  },
  {
    title: 'ACCOUNTS & DATA',
    items: [
      { label: 'Manage Accounts', path: '/admin/users', icon: <PeopleIcon fontSize="small" /> },
      { label: 'Dataset Monitoring', path: '/admin/datasets', icon: <FolderSharedIcon fontSize="small" /> },
    ],
  },
  {
    title: 'SYSTEM',
    items: [
      { label: 'AI Usage Monitoring', path: '/admin/ai-usage', icon: <MemoryIcon fontSize="small" /> },
      { label: 'Monitor Performance', path: '/admin/system', icon: <MonitorHeartIcon fontSize="small" /> },
      { label: 'Security & Settings', path: '/admin/settings', icon: <SecurityIcon fontSize="small" /> },
    ],
  },
];

export default function Layout({ children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const isAdminRoute = location.pathname.startsWith('/admin');

  const drawerContent = (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: '#ffffff',
        color: '#0f172a',
        borderRight: '1px solid #e2e8f0',
      }}
    >
      {/* Brand Header */}
      <Box sx={{ px: 2.5, py: 2, display: 'flex', alignItems: 'center', gap: 1.4 }}>
        <Box
          sx={{
            width: 34,
            height: 34,
            borderRadius: 2,
            bgcolor: isAdminRoute ? '#ef4444' : '#6366f1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            boxShadow: isAdminRoute
              ? '0 4px 12px rgba(239, 68, 68, 0.25)'
              : '0 4px 12px rgba(99, 102, 241, 0.25)',
          }}
        >
          {isAdminRoute ? <AdminPanelSettingsIcon fontSize="small" /> : <QueryStatsIcon fontSize="small" />}
        </Box>
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#0f172a', lineHeight: 1.15 }}>
            Ask Your Data
          </Typography>
          <Typography variant="caption" sx={{ color: '#64748b', fontSize: 11 }}>
            {isAdminRoute ? 'AI Analytics • Admin' : 'AI Analytics'}
          </Typography>
        </Box>
      </Box>

      {/* Workspace Card for User UI (matching Image 1) */}
      {!isAdminRoute && (
        <Box sx={{ px: 2, pb: 1.5 }}>
          <Box
            sx={{
              p: 1.4,
              borderRadius: 2.5,
              background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              gap: 1.2,
            }}
          >
            <Avatar sx={{ width: 34, height: 34, bgcolor: 'rgba(255,255,255,0.2)', fontSize: 14, fontWeight: 700 }}>
              {(user?.name || 'U')[0].toUpperCase()}
            </Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Chip
                label="Professional"
                size="small"
                sx={{
                  height: 17,
                  fontSize: 10,
                  fontWeight: 700,
                  bgcolor: '#84cc16',
                  color: '#0f172a',
                  mb: 0.3,
                }}
              />
              <Typography variant="body2" noWrap sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                Analytics Workspace
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.85, fontSize: 11 }}>
                Role: {user?.role === 'ADMIN' ? 'Admin' : 'Analyst'}
              </Typography>
            </Box>
          </Box>
        </Box>
      )}

      <Divider sx={{ borderColor: '#f1f5f9' }} />

      {/* Navigation Links */}
      <Box sx={{ flex: 1, overflowY: 'auto', px: 1.5, py: 1.5 }}>
        {!isAdminRoute ? (
          <>
            <Typography variant="caption" sx={{ px: 1.5, color: '#94a3b8', fontWeight: 700, letterSpacing: 0.8 }}>
              ANALYTICS
            </Typography>
            <List dense sx={{ mt: 0.6 }}>
              {userNavItems.map((item) => {
                const active = location.pathname === item.path;
                return (
                  <ListItemButton
                    key={item.path}
                    onClick={() => {
                      navigate(item.path);
                      setMobileOpen(false);
                    }}
                    sx={{
                      borderRadius: 2,
                      mb: 0.4,
                      color: active ? '#4f46e5' : '#475569',
                      bgcolor: active ? '#eef2ff' : 'transparent',
                      '&:hover': { bgcolor: active ? '#e0e7ff' : '#f8fafc' },
                    }}
                  >
                    <ListItemIcon sx={{ color: active ? '#6366f1' : '#64748b', minWidth: 34 }}>{item.icon}</ListItemIcon>
                    <ListItemText
                      primary={item.label}
                      primaryTypographyProps={{ fontSize: 13.5, fontWeight: active ? 600 : 500 }}
                    />
                  </ListItemButton>
                );
              })}
            </List>
          </>
        ) : (
          adminNavGroups.map((grp) => (
            <Box key={grp.title} sx={{ mb: 2 }}>
              <Typography variant="caption" sx={{ px: 1.5, color: '#94a3b8', fontWeight: 700, letterSpacing: 0.8, fontSize: 10.5 }}>
                {grp.title}
              </Typography>
              <List dense sx={{ mt: 0.5 }}>
                {grp.items.map((item) => {
                  const active = location.pathname === item.path;
                  return (
                    <ListItemButton
                      key={item.path}
                      onClick={() => {
                        navigate(item.path);
                        setMobileOpen(false);
                      }}
                      sx={{
                        borderRadius: 2,
                        mb: 0.4,
                        color: active ? '#dc2626' : '#475569',
                        bgcolor: active ? '#fef2f2' : 'transparent',
                        '&:hover': { bgcolor: active ? '#fee2e2' : '#f8fafc' },
                      }}
                    >
                      <ListItemIcon sx={{ color: active ? '#ef4444' : '#64748b', minWidth: 34 }}>{item.icon}</ListItemIcon>
                      <ListItemText
                        primary={item.label}
                        primaryTypographyProps={{ fontSize: 13.5, fontWeight: active ? 600 : 500 }}
                      />
                    </ListItemButton>
                  );
                })}
              </List>
            </Box>
          ))
        )}
      </Box>

      {/* Switcher + User Footer */}
      <Box sx={{ p: 1.5, borderTop: '1px solid #f1f5f9' }}>
        {user?.role === 'ADMIN' && (
          <Button
            fullWidth
            size="small"
            variant="outlined"
            color={isAdminRoute ? 'primary' : 'error'}
            startIcon={<SwapHorizIcon />}
            onClick={() => {
              navigate(isAdminRoute ? '/app/overview' : '/admin/overview');
              setMobileOpen(false);
            }}
            sx={{ mb: 1.5, justifyContent: 'flex-start', borderRadius: 2 }}
          >
            {isAdminRoute ? 'Switch to User Workspace' : 'Open Admin Dashboard'}
          </Button>
        )}

        <Box
          sx={{
            p: 1.2,
            borderRadius: 2.5,
            bgcolor: '#f8fafc',
            border: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, minWidth: 0 }}>
            <Badge
              overlap="circular"
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              variant="dot"
              sx={{ '& .MuiBadge-badge': { bgcolor: '#10b981', width: 9, height: 9, borderRadius: '50%', border: '1.5px solid #fff' } }}
            >
              <Avatar
                sx={{
                  width: 32,
                  height: 32,
                  bgcolor: isAdminRoute ? '#ef4444' : '#6366f1',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {(user?.name || 'U')[0].toUpperCase()}
              </Avatar>
            </Badge>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" noWrap sx={{ fontWeight: 600, fontSize: 13 }}>
                {user?.name}
              </Typography>
              <Typography variant="caption" noWrap sx={{ color: '#64748b', display: 'block', fontSize: 11 }}>
                {user?.role === 'ADMIN' ? 'Admin User' : 'Analyst'}
              </Typography>
            </Box>
          </Box>
          <Tooltip title="Sign out">
            <IconButton size="small" onClick={logout} sx={{ color: '#64748b', '&:hover': { color: '#ef4444' } }}>
              <LogoutIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: '#f8fafc' }}>
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          ml: { md: `${DRAWER_WIDTH}px` },
          bgcolor: '#ffffff',
          color: 'text.primary',
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <Toolbar sx={{ justifyContent: 'space-between', minHeight: '60px !important' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <IconButton color="inherit" edge="start" onClick={() => setMobileOpen(!mobileOpen)} sx={{ display: { md: 'none' } }}>
              <MenuIcon />
            </IconButton>
            <Chip
              size="small"
              icon={<StorageIcon sx={{ fontSize: '15px !important' }} />}
              label={isAdminRoute ? 'Ask Your Data – AI Analytics (Admin)' : 'Ask Your Data – AI Analytics'}
              variant="outlined"
              sx={{
                fontWeight: 600,
                borderColor: '#e2e8f0',
                bgcolor: '#f8fafc',
              }}
            />
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <IconButton size="small" sx={{ color: '#64748b' }}>
              <NotificationsNoneIcon fontSize="small" />
            </IconButton>
            <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 1 }}>
              <Avatar
                sx={{
                  width: 30,
                  height: 30,
                  bgcolor: isAdminRoute ? '#ef4444' : '#6366f1',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {(user?.name || 'U')[0].toUpperCase()}
              </Avatar>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.15, fontSize: 12.5 }}>
                  {user?.name}
                </Typography>
                <Typography variant="caption" sx={{ color: '#64748b', display: 'block', lineHeight: 1.1, fontSize: 11 }}>
                  {user?.email}
                </Typography>
              </Box>
            </Box>
          </Box>
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: 'block', md: 'none' },
            '& .MuiDrawer-paper': { boxSizing: 'border-box', width: DRAWER_WIDTH },
          }}
        >
          {drawerContent}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', md: 'block' },
            '& .MuiDrawer-paper': { boxSizing: 'border-box', width: DRAWER_WIDTH, borderRight: 'none' },
          }}
          open
        >
          {drawerContent}
        </Drawer>
      </Box>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minWidth: 0,
          overflowX: 'hidden',
          p: { xs: 2, md: 3 },
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          mt: 7.5,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}
