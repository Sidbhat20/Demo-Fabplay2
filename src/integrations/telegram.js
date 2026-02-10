// ============================================
// Telegram Integration — Telegraf Bot
// Commands: /start /help /status /stats /open /report
// Message processing + alert sending
// ============================================

const { Telegraf } = require('telegraf');
const config = require('../config');
const logger = require('../utils/logger');

let bot = null;
let isRunning = false;

/**
 * Initialize and launch the Telegram bot.
 */
async function initialize() {
  if (!config.telegram.botToken) {
    logger.info('Telegram — bot token not configured, skipping initialization');
    return;
  }

  bot = new Telegraf(config.telegram.botToken);

  // --- /start ---
  bot.start((ctx) => {
    ctx.reply(
      `👋 Welcome to the Fabplay Complaint Triage Bot!\n\n` +
      `I monitor complaints and track SLA deadlines.\n\n` +
      `Available commands:\n` +
      `/status — System health\n` +
      `/stats — Today's complaint statistics\n` +
      `/open — List open complaints\n` +
      `/report — Generate weekly summary\n` +
      `/help — Show this help message`
    );
  });

  // --- /help ---
  bot.help((ctx) => {
    ctx.reply(
      `📋 Fabplay Bot Commands:\n\n` +
      `/status — System health (WhatsApp, polling, uptime)\n` +
      `/stats — Today's complaint statistics\n` +
      `/open — List open complaints with priority indicators\n` +
      `/report — Generate & display weekly summary\n` +
      `/help — Show this message\n\n` +
      `💡 You can also forward messages to this bot — they'll be processed as potential complaints.`
    );
  });

  // --- /status ---
  bot.command('status', async (ctx) => {
    try {
      const whatsapp = require('./whatsapp');
      const waStatus = whatsapp.getStatus();

      const uptime = process.uptime();
      const hours = Math.floor(uptime / 3600);
      const minutes = Math.floor((uptime % 3600) / 60);

      ctx.reply(
        `📊 System Status\n\n` +
        `WhatsApp: ${waStatus.connected ? '✅ Connected' : '❌ Disconnected'}\n` +
        `  Groups: ${waStatus.monitoredGroups}/${waStatus.configuredGroups}\n` +
        `Telegram: ✅ Running\n` +
        `Gmail Polling: Every ${config.gmail.pollIntervalMinutes} min\n` +
        `SLA Check: Every ${config.slaCheckIntervalMinutes} min\n` +
        `Uptime: ${hours}h ${minutes}m\n` +
        `Environment: ${config.nodeEnv}`
      );
    } catch (err) {
      logger.error('Telegram /status error', { error: err.message });
      ctx.reply('❌ Failed to fetch status.');
    }
  });

  // --- /stats ---
  bot.command('stats', async (ctx) => {
    try {
      const sheets = require('./sheets');
      const allComplaints = await sheets.getAllComplaints();

      const today = new Date().toISOString().slice(0, 10);
      const todayComplaints = allComplaints.filter((c) =>
        (c['Timestamp'] || '').startsWith(today)
      );

      const open = todayComplaints.filter((c) => c['Status'] !== 'Resolved' && c['Status'] !== 'Closed');
      const resolved = todayComplaints.filter((c) => c['Status'] === 'Resolved' || c['Status'] === 'Closed');

      const byPriority = { HIGH: 0, MEDIUM: 0, LOW: 0 };
      todayComplaints.forEach((c) => {
        if (byPriority[c['Priority']] !== undefined) byPriority[c['Priority']]++;
      });

      ctx.reply(
        `📈 Today's Statistics (${today})\n\n` +
        `Total: ${todayComplaints.length}\n` +
        `Open: ${open.length}\n` +
        `Resolved: ${resolved.length}\n\n` +
        `By Priority:\n` +
        `🔴 HIGH: ${byPriority.HIGH}\n` +
        `🟡 MEDIUM: ${byPriority.MEDIUM}\n` +
        `🟢 LOW: ${byPriority.LOW}`
      );
    } catch (err) {
      logger.error('Telegram /stats error', { error: err.message });
      ctx.reply('❌ Failed to fetch statistics.');
    }
  });

  // --- /open ---
  bot.command('open', async (ctx) => {
    try {
      const sheets = require('./sheets');
      const openComplaints = await sheets.getOpenComplaints();

      if (openComplaints.length === 0) {
        ctx.reply('✅ No open complaints. All clear!');
        return;
      }

      const lines = openComplaints.slice(0, 15).map((c) => {
        const emoji = c['Priority'] === 'HIGH' ? '🔴' : c['Priority'] === 'MEDIUM' ? '🟡' : '🟢';
        return `${emoji} ${c['Complaint ID']}\n   ${c['Client Name']} | ${c['Category']} | ${c['SLA Status'] || 'N/A'}`;
      });

      const moreText = openComplaints.length > 15
        ? `\n\n... and ${openComplaints.length - 15} more`
        : '';

      ctx.reply(
        `📋 Open Complaints (${openComplaints.length})\n\n` +
        lines.join('\n\n') +
        moreText
      );
    } catch (err) {
      logger.error('Telegram /open error', { error: err.message });
      ctx.reply('❌ Failed to fetch open complaints.');
    }
  });

  // --- /report ---
  bot.command('report', async (ctx) => {
    try {
      ctx.reply('⏳ Generating weekly report...');

      const sheets = require('./sheets');
      const summary = await sheets.generateWeeklySummary();

      ctx.reply(
        `📊 Weekly Report (${summary.periodStart} to ${summary.periodEnd})\n\n` +
        `Total Complaints: ${summary.total}\n` +
        `Resolved: ${summary.resolved}\n` +
        `Open: ${summary.open}\n` +
        `SLA Compliance: ${summary.slaCompliancePercent}%\n` +
        `Avg Resolution: ${summary.avgResolutionTimeHours}h\n\n` +
        `By Category:\n` +
        Object.entries(summary.byCategory).map(([k, v]) => `  ${k}: ${v}`).join('\n') +
        `\n\nBy Priority:\n` +
        Object.entries(summary.byPriority).map(([k, v]) => `  ${k}: ${v}`).join('\n')
      );
    } catch (err) {
      logger.error('Telegram /report error', { error: err.message });
      ctx.reply('❌ Failed to generate report.');
    }
  });

  // --- Text messages (potential complaints) ---
  bot.on('text', async (ctx) => {
    // Ignore commands
    if (ctx.message.text.startsWith('/')) return;

    const text = ctx.message.text;
    const senderName = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ') || ctx.from.username || 'Unknown';

    logger.info('Telegram — text message received', {
      sender: senderName,
      textPreview: text.slice(0, 100),
    });

    // Lazy-require to avoid circular dependency
    const { processMessage } = require('../modules/pipeline');

    const result = await processMessage({
      text,
      senderName,
      senderContact: ctx.from.username ? `@${ctx.from.username}` : '',
      channel: 'Telegram',
    });

    if (result) {
      const emoji = result.priority === 'HIGH' ? '🔴' : result.priority === 'MEDIUM' ? '🟡' : '🟢';
      ctx.reply(
        `✅ Complaint logged!\n\n` +
        `${emoji} ID: ${result.complaintId}\n` +
        `Category: ${result.category}\n` +
        `Priority: ${result.priority}\n` +
        `Resolution Deadline: ${result.deadlines.resolutionDeadline}`
      );
    } else {
      ctx.reply(`ℹ️ Message received but not identified as a complaint. If this is a complaint, please include more details.`);
    }
  });

  // --- Launch bot ---
  try {
    await bot.launch();
    isRunning = true;
    logger.info('Telegram bot launched');
  } catch (err) {
    logger.error('Telegram bot launch failed', { error: err.message });
  }
}

/**
 * Send an alert message to the configured alert chat.
 *
 * @param {string} message
 */
async function sendAlert(message) {
  if (!bot || !config.telegram.alertChatId) {
    logger.debug('Telegram — bot or alert chat not configured, alert not sent');
    return;
  }

  try {
    await bot.telegram.sendMessage(config.telegram.alertChatId, message, {
      parse_mode: undefined, // plain text
    });
    logger.info('Telegram — alert sent');
  } catch (err) {
    logger.error('Telegram — failed to send alert', { error: err.message });
    throw err;
  }
}

/**
 * Get bot status.
 */
function getStatus() {
  return {
    running: isRunning,
    alertChatConfigured: !!config.telegram.alertChatId,
  };
}

/**
 * Gracefully stop the bot.
 */
function stop() {
  if (bot) {
    bot.stop('SIGTERM');
    isRunning = false;
    logger.info('Telegram bot stopped');
  }
}

module.exports = { initialize, sendAlert, getStatus, stop };
