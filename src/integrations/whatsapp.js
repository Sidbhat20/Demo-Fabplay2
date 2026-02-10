// ============================================
// WhatsApp Integration — whatsapp-web.js client
// Group monitoring, message handling, alert sending
// ============================================

const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const config = require('../config');
const logger = require('../utils/logger');
const path = require('path');

let waClient = null;
let isReady = false;
let monitoredGroupIds = [];

/**
 * Initialize and start the WhatsApp client.
 */
async function initialize() {
  if (config.whatsapp.groups.length === 0) {
    logger.info('WhatsApp — no groups configured, skipping initialization');
    return;
  }

  logger.info('WhatsApp — initializing client');

  waClient = new Client({
    authStrategy: new LocalAuth({
      dataPath: path.resolve(__dirname, '../../.wwebjs_auth'),
    }),
    puppeteer: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--disable-gpu',
      ],
    },
  });

  // --- QR Code ---
  waClient.on('qr', (qr) => {
    logger.info('WhatsApp — QR code received, scan to authenticate');
    qrcode.generate(qr, { small: true });
  });

  // --- Ready ---
  waClient.on('ready', async () => {
    isReady = true;
    logger.info('WhatsApp — client ready and authenticated');

    // Resolve group IDs from group names
    try {
      const chats = await waClient.getChats();
      monitoredGroupIds = chats
        .filter((chat) => chat.isGroup && config.whatsapp.groups.includes(chat.name))
        .map((chat) => chat.id._serialized);

      logger.info('WhatsApp — monitoring groups', {
        configured: config.whatsapp.groups,
        resolved: monitoredGroupIds.length,
      });
    } catch (err) {
      logger.error('WhatsApp — failed to resolve groups', { error: err.message });
    }
  });

  // --- Messages ---
  waClient.on('message', async (msg) => {
    try {
      await handleMessage(msg);
    } catch (err) {
      logger.error('WhatsApp — message handling error', { error: err.message });
    }
  });

  // --- Auth failure ---
  waClient.on('auth_failure', (msg) => {
    isReady = false;
    logger.error('WhatsApp — authentication failed', { message: msg });
  });

  // --- Disconnected ---
  waClient.on('disconnected', (reason) => {
    isReady = false;
    logger.warn('WhatsApp — disconnected', { reason });
  });

  try {
    await waClient.initialize();
  } catch (err) {
    logger.error('WhatsApp — initialization failed', { error: err.message });
  }
}

/**
 * Handle incoming WhatsApp message.
 */
async function handleMessage(msg) {
  // Only process messages from monitored groups
  const chatId = msg.from;
  if (!monitoredGroupIds.includes(chatId)) return;

  // Skip messages from this client
  if (msg.fromMe) return;

  const contact = await msg.getContact();
  const senderName = contact.pushname || contact.name || contact.number || 'Unknown';
  const text = msg.body;

  if (!text || text.trim().length === 0) return;

  logger.info('WhatsApp — message received from group', {
    sender: senderName,
    textPreview: text.slice(0, 100),
  });

  // Lazy-require to avoid circular dependency
  const { processMessage } = require('../modules/pipeline');

  await processMessage({
    text,
    senderName,
    senderContact: contact.number || '',
    channel: 'WhatsApp',
  });
}

/**
 * Send an alert message to the first monitored group (or all groups).
 *
 * @param {string} message — Alert text
 */
async function sendAlert(message) {
  if (!waClient || !isReady) {
    logger.debug('WhatsApp — client not ready, alert not sent');
    return;
  }

  if (monitoredGroupIds.length === 0) {
    logger.debug('WhatsApp — no monitored groups, alert not sent');
    return;
  }

  // Send to first monitored group
  const targetGroupId = monitoredGroupIds[0];

  try {
    await waClient.sendMessage(targetGroupId, message);
    logger.info('WhatsApp — alert sent to group');
  } catch (err) {
    logger.error('WhatsApp — failed to send alert', { error: err.message });
    throw err;
  }
}

/**
 * Check if WhatsApp client is connected and ready.
 */
function getStatus() {
  return {
    connected: isReady,
    monitoredGroups: monitoredGroupIds.length,
    configuredGroups: config.whatsapp.groups.length,
  };
}

/**
 * Gracefully destroy the client.
 */
async function destroy() {
  if (waClient) {
    try {
      await waClient.destroy();
      isReady = false;
      logger.info('WhatsApp — client destroyed');
    } catch (err) {
      logger.error('WhatsApp — destroy error', { error: err.message });
    }
  }
}

module.exports = { initialize, sendAlert, getStatus, destroy };
