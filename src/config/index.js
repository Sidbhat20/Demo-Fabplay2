// ============================================
// Central Configuration — SLA Rules, Keywords, Priority Weights, Thresholds
// ============================================

require('dotenv').config();

const config = {
  // --- Server ---
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',

  // --- Google Service Account ---
  google: {
    serviceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    privateKey: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    projectId: process.env.GOOGLE_PROJECT_ID,
  },

  // --- Gmail ---
  gmail: {
    userEmail: process.env.GMAIL_USER_EMAIL,
    label: process.env.GMAIL_LABEL || 'INBOX',
    pollIntervalMinutes: parseInt(process.env.GMAIL_POLL_INTERVAL_MINUTES, 10) || 10,
  },

  // --- Google Sheets ---
  sheets: {
    spreadsheetId: process.env.TRACKER_SPREADSHEET_ID,
    trackerSheet: process.env.TRACKER_SHEET_NAME || 'Complaints',
    clientDbSheet: process.env.CLIENT_DB_SHEET_NAME || 'ClientDatabase',
    templatesSheet: process.env.TEMPLATES_SHEET_NAME || 'Templates',
    summarySheet: process.env.SUMMARY_SHEET_NAME || 'Summary',
    configSheet: process.env.CONFIG_SHEET_NAME || 'Config',
  },

  // --- WhatsApp ---
  whatsapp: {
    groups: (process.env.WHATSAPP_GROUPS || '').split(',').map((g) => g.trim()).filter(Boolean),
  },

  // --- Telegram ---
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    alertChatId: process.env.TELEGRAM_ALERT_CHAT_ID,
  },

  // --- SMTP (Email Alerts) ---
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    alertEmailTo: process.env.ALERT_EMAIL_TO,
  },

  // --- Scheduling ---
  slaCheckIntervalMinutes: parseInt(process.env.SLA_CHECK_INTERVAL_MINUTES, 10) || 30,
  reportCron: process.env.REPORT_CRON || '0 9 * * 1', // Monday 9 AM

  // =============================================
  // COMPLAINT DETECTION KEYWORDS
  // =============================================
  complaintKeywords: [
    'not working', 'broken', 'down', 'issue', 'problem', 'error',
    'complaint', 'outage', 'stopped', 'failed', 'failing', 'crash',
    'wrong', 'incorrect', 'missing', 'delayed', 'stuck', 'hang',
    'unresponsive', 'glitch', 'bug', 'fault', 'defect',
  ],

  // --- Ignore patterns (false positives) ---
  ignorePatterns: [
    'no issues', 'all good', 'everything is fine', 'no problem',
    'thank you', 'thanks', 'working fine', 'resolved', 'all clear',
    'no complaints', 'looks good', 'perfect',
  ],

  // =============================================
  // CATEGORY KEYWORDS
  // =============================================
  categoryKeywords: {
    Technical: [
      'audio', 'video', 'display', 'screen', 'speaker', 'amplifier',
      'offline', 'crash', 'reboot', 'freeze', 'connection', 'wifi',
      'network', 'hardware', 'software', 'device', 'power', 'signal',
      'static', 'noise', 'distortion', 'buffering',
    ],
    Content: [
      'playlist', 'content', 'music', 'song', 'track', 'schedule',
      'wrong song', 'wrong video', 'mismatch', 'outdated',
      'update content', 'change playlist', 'wrong content', 'approval',
    ],
    Billing: [
      'invoice', 'bill', 'payment', 'charge', 'overcharge', 'refund',
      'pricing', 'subscription', 'renewal', 'due', 'outstanding',
      'receipt', 'credit', 'debit', 'amount', 'fee',
    ],
  },

  // =============================================
  // SUB-CATEGORY KEYWORDS
  // =============================================
  subcategoryKeywords: {
    Technical: {
      Audio: ['audio', 'speaker', 'amplifier', 'static', 'noise', 'distortion', 'sound'],
      Video: ['video', 'display', 'screen', 'buffering', 'freeze', 'resolution'],
      Network: ['connection', 'wifi', 'network', 'offline', 'signal'],
      Hardware: ['hardware', 'device', 'power', 'reboot'],
      Software: ['software', 'crash', 'bug', 'glitch', 'update'],
    },
    Content: {
      Playlist: ['playlist', 'song', 'track', 'music', 'wrong song', 'change playlist'],
      Schedule: ['schedule', 'mismatch', 'outdated', 'update content'],
      Approval: ['approval', 'wrong content', 'wrong video'],
    },
    Billing: {
      Invoice: ['invoice', 'bill', 'receipt'],
      Payment: ['payment', 'charge', 'overcharge', 'refund', 'credit', 'debit'],
      Subscription: ['subscription', 'renewal', 'pricing', 'fee', 'amount', 'due', 'outstanding'],
    },
  },

  // =============================================
  // URGENCY KEYWORDS
  // =============================================
  urgencyKeywords: {
    high: ['urgent', 'emergency', 'down', 'not working', 'outage', 'critical', 'asap', 'immediately'],
    medium: ['issue', 'problem', 'error', 'broken', 'failing', 'stuck'],
    low: [], // default fallback
  },

  // =============================================
  // PRIORITY WEIGHTS
  // =============================================
  tierWeights: {
    Premium: 3,
    Standard: 2,
    Basic: 1,
  },

  severityWeights: {
    Technical: 3,
    Content: 2,
    Billing: 2,
    Other: 1,
  },

  urgencyWeights: {
    high: 3,
    medium: 2,
    low: 1,
  },

  priorityThresholds: {
    HIGH: 7,   // score >= 7
    MEDIUM: 4, // score >= 4
    // else LOW
  },

  // =============================================
  // SLA RULES (in hours)
  // =============================================
  slaRules: {
    Technical: { responseTime: 2, resolutionTime: 4 },
    Content:   { responseTime: 24, resolutionTime: 48 },
    Billing:   { responseTime: 24, resolutionTime: 72 },
    Other:     { responseTime: 24, resolutionTime: 48 },
  },

  // Premium clients get 50% tighter SLAs
  premiumSlaMultiplier: 0.5,

  // SLA alert thresholds (percentage of time elapsed)
  slaAlertThresholds: [
    { percent: 50, label: '50% Alert Sent' },
    { percent: 80, label: '80% Alert Sent' },
    { percent: 100, label: 'Breach Alert Sent' },
  ],

  // =============================================
  // TEMPLATE CACHING
  // =============================================
  templateCacheTTLMinutes: 30,

  // =============================================
  // SHEETS COLUMN HEADERS
  // =============================================
  trackerHeaders: [
    'Complaint ID', 'Timestamp', 'Client Name', 'Store', 'Category',
    'Priority', 'Description', 'Channel', 'Status', 'Assigned To',
    'Response Deadline', 'Resolution Deadline', 'Suggested Response',
    'SLA Status', '50% Alert Sent', '80% Alert Sent', 'Breach Alert Sent',
    'Resolved At', 'Resolution Notes',
  ],

  clientDbHeaders: [
    'Client Name', 'Email', 'Phone', 'Tier', 'Store',
    'Contact Person', 'Custom SLA', 'Notes',
  ],

  templatesHeaders: [
    'Category', 'Subcategory', 'Template Text', 'Notes',
  ],
};

module.exports = config;
