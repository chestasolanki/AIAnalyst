const prisma = require('../config/prisma');

function safeJsonParse(str, fallback = null) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function safeJsonStringify(val, fallback = '{}') {
  if (val === undefined || val === null) return fallback;
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val);
  } catch {
    return fallback;
  }
}

async function logAudit({ userId = null, actorEmail = null, action, resourceType = null, resourceId = null, details = null, ipAddress = null }) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        actorEmail,
        action,
        resourceType,
        resourceId,
        detailsJson: details ? safeJsonStringify(details, '{}') : null,
        ipAddress,
      },
    });
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

async function logSystemError({ source, severity = 'ERROR', message, stack = null, metadata = null }) {
  try {
    await prisma.systemErrorLog.create({
      data: {
        source,
        severity,
        message: String(message || 'Unknown error').slice(0, 1000),
        stack: stack ? String(stack).slice(0, 3000) : null,
        metadataJson: metadata ? safeJsonStringify(metadata, '{}') : null,
      },
    });
  } catch (err) {
    console.error('SystemErrorLog write error:', err.message);
  }
}

const DEFAULT_PERMISSIONS = {
  USER: {
    uploadDatasets: true,
    deleteOwnDatasets: true,
    runAiQueries: true,
    exportReports: true,
    viewInsights: true,
    accessAdminDashboard: false,
  },
  ADMIN: {
    uploadDatasets: true,
    deleteOwnDatasets: true,
    runAiQueries: true,
    exportReports: true,
    viewInsights: true,
    accessAdminDashboard: true,
    manageUsers: true,
    managePlatformSettings: true,
    viewAuditLogs: true,
  },
};

async function getPlatformSettings() {
  let settings = await prisma.platformSetting.findUnique({ where: { id: 'global' } });
  if (!settings) {
    settings = await prisma.platformSetting.create({
      data: {
        id: 'global',
        permissionsJson: JSON.stringify(DEFAULT_PERMISSIONS),
      },
    });
  }
  return {
    ...settings,
    allowedFormatsList: settings.allowedFormats
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    permissions: safeJsonParse(settings.permissionsJson, DEFAULT_PERMISSIONS),
  };
}

module.exports = {
  safeJsonParse,
  safeJsonStringify,
  logAudit,
  logSystemError,
  getPlatformSettings,
  DEFAULT_PERMISSIONS,
};
