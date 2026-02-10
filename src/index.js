// ============================================
// Main Entry Point — Boot Sequence, Express Server, Cron Jobs
// ============================================

require('dotenv').config();

const express = require('express');
const cron = require('node-cron');
const config = require('./config');
const logger = require('./utils/logger');

// --- Integrations ---
const gmail = require('./integrations/gmail');
const whatsapp = require('./integrations/whatsapp');
const telegram = require('./integrations/telegram');
const emailAlert = require('./integrations/emailAlert');
const sheets = require('./integrations/sheets');

// --- Modules ---
const { processMessage } = require('./modules/pipeline');
const { runSlaCheck } = require('./modules/slaMonitor');

const app = express();
app.use(express.json());

// =============================================
// REST API ENDPOINTS
// =============================================

/**
 * GET /health — System health + integration status
 */
app.get('/health', (req, res) => {
  const waStatus = whatsapp.getStatus();
  const tgStatus = telegram.getStatus();

  res.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    environment: config.nodeEnv,
    integrations: {
      whatsapp: waStatus,
      telegram: tgStatus,
      gmail: { pollIntervalMinutes: config.gmail.pollIntervalMinutes },
      sheets: { spreadsheetId: config.sheets.spreadsheetId ? 'configured' : 'not configured' },
      smtp: { configured: !!(config.smtp.user && config.smtp.pass) },
    },
    scheduling: {
      gmailPollMinutes: config.gmail.pollIntervalMinutes,
      slaCheckMinutes: config.slaCheckIntervalMinutes,
      reportCron: config.reportCron,
    },
  });
});

/**
 * POST /webhook/whatsapp — Webhook receiver for Make.com/Zapier
 * Expects: { from, senderName, body, groupName? }
 */
app.post('/webhook/whatsapp', async (req, res) => {
  try {
    const { from, senderName, body, groupName } = req.body;

    if (!body) {
      return res.status(400).json({ error: 'Missing "body" field' });
    }

    logger.info('Webhook — WhatsApp message received', {
      from,
      senderName,
      textPreview: body.slice(0, 100),
    });

    const result = await processMessage({
      text: body,
      senderName: senderName || from || 'Webhook',
      senderContact: from || '',
      channel: 'WhatsApp (Webhook)',
    });

    if (result) {
      res.json({ success: true, complaint: result });
    } else {
      res.json({ success: true, complaint: null, message: 'Not identified as a complaint' });
    }
  } catch (err) {
    logger.error('Webhook — WhatsApp error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /webhook/telegram — Webhook receiver for Telegram (alternative to polling)
 */
app.post('/webhook/telegram', async (req, res) => {
  try {
    const update = req.body;
    const message = update?.message;

    if (!message?.text) {
      return res.json({ ok: true });
    }

    const senderName = [message.from?.first_name, message.from?.last_name]
      .filter(Boolean)
      .join(' ') || message.from?.username || 'Unknown';

    logger.info('Webhook — Telegram message received', {
      sender: senderName,
      textPreview: message.text.slice(0, 100),
    });

    const result = await processMessage({
      text: message.text,
      senderName,
      senderContact: message.from?.username ? `@${message.from.username}` : '',
      channel: 'Telegram (Webhook)',
    });

    res.json({ ok: true, complaint: result });
  } catch (err) {
    logger.error('Webhook — Telegram error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/complaints — Manual complaint submission
 * Expects: { from, senderName, body, channel }
 */
app.post('/api/complaints', async (req, res) => {
  try {
    const { from, senderName, body, channel } = req.body;

    if (!body) {
      return res.status(400).json({ error: 'Missing "body" field' });
    }

    logger.info('API — manual complaint submission', {
      senderName,
      channel: channel || 'API',
    });

    const result = await processMessage({
      text: body,
      senderName: senderName || from || 'API User',
      senderContact: from || '',
      channel: channel || 'API',
    });

    if (result) {
      res.json({ success: true, complaint: result });
    } else {
      res.json({ success: true, complaint: null, message: 'Not identified as a complaint' });
    }
  } catch (err) {
    logger.error('API — complaint submission error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/complaints/open — List all open (unresolved) complaints
 */
app.get('/api/complaints/open', async (req, res) => {
  try {
    const openComplaints = await sheets.getOpenComplaints();
    res.json({ success: true, count: openComplaints.length, complaints: openComplaints });
  } catch (err) {
    logger.error('API — fetch open complaints error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/sla/check — Trigger manual SLA check
 */
app.post('/api/sla/check', async (req, res) => {
  try {
    logger.info('API — manual SLA check triggered');
    const result = await runSlaCheck();
    res.json({ success: true, ...result });
  } catch (err) {
    logger.error('API — SLA check error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/reports/weekly — Trigger manual weekly report generation
 */
app.post('/api/reports/weekly', async (req, res) => {
  try {
    logger.info('API — manual weekly report triggered');
    const summary = await sheets.generateWeeklySummary();

    // Also send via email
    try {
      await emailAlert.sendWeeklyReport(summary);
    } catch (e) {
      logger.warn('Failed to send weekly report email', { error: e.message });
    }

    res.json({ success: true, summary });
  } catch (err) {
    logger.error('API — weekly report error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =============================================
// BOOT SEQUENCE
// =============================================

async function boot() {
  logger.info('========================================');
  logger.info('Fabplay Backend — Starting...');
  logger.info('========================================');

  // 1. Start Express server
  const server = app.listen(config.port, () => {
    logger.info(`Express server listening on port ${config.port}`);
  });

  // 2. Initialize integrations (parallel, fault-tolerant)
  const initResults = await Promise.allSettled([
    whatsapp.initialize().catch((err) => {
      logger.error('WhatsApp initialization failed', { error: err.message });
    }),
    telegram.initialize().catch((err) => {
      logger.error('Telegram initialization failed', { error: err.message });
    }),
  ]);

  logger.info('Integrations initialized', {
    results: initResults.map((r) => r.status),
  });

  // 3. Start Gmail polling
  try {
    gmail.startPolling();
  } catch (err) {
    logger.error('Gmail polling failed to start', { error: err.message });
  }

  // 4. Schedule SLA monitoring
  const slaIntervalMs = config.slaCheckIntervalMinutes * 60 * 1000;
  setInterval(async () => {
    try {
      await runSlaCheck();
    } catch (err) {
      logger.error('Scheduled SLA check failed', { error: err.message });
    }
  }, slaIntervalMs);
  logger.info(`SLA monitoring scheduled — every ${config.slaCheckIntervalMinutes} minutes`);

  // 5. Schedule weekly report
  if (cron.validate(config.reportCron)) {
    cron.schedule(config.reportCron, async () => {
      logger.info('Weekly report cron triggered');
      try {
        const summary = await sheets.generateWeeklySummary();
        await emailAlert.sendWeeklyReport(summary).catch((e) => {
          logger.warn('Weekly report email failed', { error: e.message });
        });
        logger.info('Weekly report generated and sent');
      } catch (err) {
        logger.error('Weekly report generation failed', { error: err.message });
      }
    });
    logger.info(`Weekly report scheduled — cron: ${config.reportCron}`);
  } else {
    logger.warn('Invalid report cron expression', { cron: config.reportCron });
  }

  logger.info('========================================');
  logger.info('Fabplay Backend — Ready');
  logger.info('========================================');

  // --- Graceful shutdown ---
  const shutdown = async (signal) => {
    logger.info(`Received ${signal} — shutting down gracefully`);

    gmail.stopPolling();
    telegram.stop();
    await whatsapp.destroy();

    server.close(() => {
      logger.info('Express server closed');
      process.exit(0);
    });

    // Force exit after 10 seconds
    setTimeout(() => {
      logger.warn('Forced exit after timeout');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  // Unhandled rejections
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', { reason: reason?.message || reason });
  });

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { error: err.message, stack: err.stack });
    process.exit(1);
  });
}

// Run
boot().catch((err) => {
  logger.error('Boot failed', { error: err.message });
  process.exit(1);
});

module.exports = app; // export for testing
