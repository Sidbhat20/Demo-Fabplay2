// ============================================
// Main Processing Pipeline
// Ties all modules together end-to-end
// ============================================

const crypto = require('crypto');
const logger = require('../utils/logger');
const { detectComplaint } = require('./detector');
const { categorizeComplaint } = require('./categorizer');
const { calculatePriority } = require('./prioritizer');
const { calculateDeadlines } = require('./slaEngine');
const { suggestResponse } = require('./responseSuggester');
const sheets = require('../integrations/sheets');
const emailAlert = require('../integrations/emailAlert');
const telegram = require('../integrations/telegram');
const whatsapp = require('../integrations/whatsapp');

/**
 * Generate a unique complaint ID.
 */
function generateComplaintId() {
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `FP-${datePart}-${randomPart}`;
}

/**
 * Main processing pipeline for incoming messages.
 *
 * @param {Object} params
 * @param {string} params.text — Message body
 * @param {string} params.senderName — Sender name or identifier
 * @param {string} params.senderContact — Email / phone used to resolve client
 * @param {string} params.channel — WhatsApp / Telegram / Gmail / API / Webhook
 * @returns {Promise<Object|null>} — Processed complaint result or null if not a complaint
 */
async function processMessage({ text, senderName, senderContact, channel }) {
  const startTime = Date.now();

  logger.info('Pipeline — processing message', {
    channel,
    senderName,
    textPreview: (text || '').slice(0, 100),
  });

  // ---- Step 1: Detect complaint ----
  const detection = detectComplaint(text);
  if (!detection.isComplaint) {
    logger.debug('Pipeline — message is not a complaint, skipping');
    return null;
  }

  // ---- Step 2: Categorize ----
  const { category, subcategory, scores: categoryScores } = categorizeComplaint(text);

  // ---- Step 3: Resolve client ----
  let client = null;
  try {
    client = await sheets.resolveClient(senderName, senderContact);
  } catch (err) {
    logger.warn('Pipeline — failed to resolve client', { error: err.message });
  }

  const clientName = client?.['Client Name'] || senderName || 'Unknown';
  const clientTier = client?.['Tier'] || 'Basic';
  const store = client?.['Store'] || '';
  const customSla = client?.['Custom SLA'] || null;

  // ---- Step 4: Calculate priority ----
  const { priority, score: priorityScore, breakdown } = calculatePriority({
    category,
    tier: clientTier,
    text,
  });

  // ---- Step 5: Calculate SLA deadlines ----
  const timestamp = new Date();
  const deadlines = calculateDeadlines({
    category,
    tier: clientTier,
    customSla,
    timestamp,
  });

  // ---- Step 6: Suggest response ----
  const complaintId = generateComplaintId();
  let suggestedResponse = '';
  try {
    suggestedResponse = await suggestResponse({
      category,
      subcategory,
      variables: {
        clientName,
        store,
        complaintId,
        category,
        subcategory,
      },
    });
  } catch (err) {
    logger.warn('Pipeline — failed to suggest response', { error: err.message });
  }

  // ---- Step 7: Log complaint to Google Sheets ----
  const complaintData = {
    'Complaint ID': complaintId,
    'Timestamp': timestamp.toISOString(),
    'Client Name': clientName,
    'Store': store,
    'Category': category,
    'Priority': priority,
    'Description': text,
    'Channel': channel,
    'Status': 'Open',
    'Assigned To': '',
    'Response Deadline': deadlines.responseDeadline,
    'Resolution Deadline': deadlines.resolutionDeadline,
    'Suggested Response': suggestedResponse,
    'SLA Status': 'On Track',
    '50% Alert Sent': 'No',
    '80% Alert Sent': 'No',
    'Breach Alert Sent': 'No',
    'Resolved At': '',
    'Resolution Notes': '',
  };

  try {
    await sheets.logComplaint(complaintData);
    logger.info('Pipeline — complaint logged to Sheets', { complaintId });
  } catch (err) {
    logger.error('Pipeline — failed to log complaint to Sheets', { complaintId, error: err.message });
  }

  // ---- Step 8: Send alerts (parallel, fault-tolerant) ----
  const priorityEmoji = priority === 'HIGH' ? '🔴' : priority === 'MEDIUM' ? '🟡' : '🟢';
  const alertSubject = `${priorityEmoji} New ${priority} Complaint — ${complaintId} (${category})`;
  const alertBody = [
    `🆕 New Complaint Detected`,
    ``,
    `ID: ${complaintId}`,
    `Client: ${clientName} (${store || 'N/A'})`,
    `Tier: ${clientTier}`,
    `Channel: ${channel}`,
    `Category: ${category} → ${subcategory}`,
    `Priority: ${priority} (score: ${priorityScore})`,
    ``,
    `Response Deadline: ${deadlines.responseDeadline}`,
    `Resolution Deadline: ${deadlines.resolutionDeadline}`,
    ``,
    `Description: ${(text || '').slice(0, 300)}`,
    ``,
    `Suggested Response: ${(suggestedResponse || '').slice(0, 200)}`,
  ].join('\n');

  try {
    const alertResults = await Promise.allSettled([
      emailAlert.sendAlert(alertSubject, alertBody).catch((e) => {
        logger.warn('Pipeline — email alert failed', { error: e.message });
      }),
      telegram.sendAlert(alertBody).catch((e) => {
        logger.warn('Pipeline — Telegram alert failed', { error: e.message });
      }),
      whatsapp.sendAlert(alertBody).catch((e) => {
        logger.warn('Pipeline — WhatsApp alert failed', { error: e.message });
      }),
    ]);

    const succeeded = alertResults.filter((r) => r.status === 'fulfilled').length;
    logger.info('Pipeline — alerts sent', { complaintId, succeeded, total: alertResults.length });
  } catch (err) {
    logger.error('Pipeline — alert sending failed', { error: err.message });
  }

  const duration = Date.now() - startTime;
  logger.info('Pipeline — processing complete', { complaintId, duration: `${duration}ms` });

  // ---- Return result ----
  return {
    complaintId,
    timestamp: timestamp.toISOString(),
    clientName,
    store,
    clientTier,
    category,
    subcategory,
    priority,
    priorityScore,
    priorityBreakdown: breakdown,
    detection,
    deadlines,
    suggestedResponse,
    channel,
    processingTimeMs: duration,
  };
}

module.exports = { processMessage, generateComplaintId };
