// ============================================
// Gmail Integration — Polling, email parsing, body extraction, mark-as-read
// ============================================

const config = require('../config');
const logger = require('../utils/logger');
const { getGmailClient } = require('../utils/googleAuth');
const { processMessage } = require('../modules/pipeline');

let pollingInterval = null;
let lastCheckTimestamp = null;

/**
 * Start Gmail polling.
 */
function startPolling() {
  const intervalMs = config.gmail.pollIntervalMinutes * 60 * 1000;

  logger.info('Gmail polling started', { intervalMinutes: config.gmail.pollIntervalMinutes });
  lastCheckTimestamp = new Date();

  // Immediately check once
  checkGmail();

  // Then schedule recurring checks
  pollingInterval = setInterval(checkGmail, intervalMs);
}

/**
 * Stop Gmail polling.
 */
function stopPolling() {
  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
    logger.info('Gmail polling stopped');
  }
}

/**
 * Check Gmail for new unread complaint emails.
 */
async function checkGmail() {
  const gmail = getGmailClient();
  if (!gmail) {
    logger.debug('Gmail client unavailable — skipping check');
    return;
  }

  try {
    logger.debug('Checking Gmail for new messages');

    // Build query: unread messages in the configured label, after last check
    const query = buildQuery();

    const listResponse = await gmail.users.messages.list({
      userId: 'me',
      q: query,
      maxResults: 20,
    });

    const messages = listResponse.data.messages || [];
    if (messages.length === 0) {
      logger.debug('No new Gmail messages found');
      lastCheckTimestamp = new Date();
      return;
    }

    logger.info(`Found ${messages.length} new Gmail messages`);

    for (const msg of messages) {
      try {
        await processGmailMessage(gmail, msg.id);
      } catch (err) {
        logger.error('Failed to process Gmail message', { messageId: msg.id, error: err.message });
      }
    }

    lastCheckTimestamp = new Date();
  } catch (err) {
    logger.error('Gmail check failed', { error: err.message });
  }
}

/**
 * Build Gmail search query.
 */
function buildQuery() {
  const parts = ['is:unread'];

  if (config.gmail.label && config.gmail.label !== 'INBOX') {
    parts.push(`label:${config.gmail.label}`);
  }

  if (lastCheckTimestamp) {
    // Gmail search uses epoch seconds
    const epoch = Math.floor(lastCheckTimestamp.getTime() / 1000);
    parts.push(`after:${epoch}`);
  }

  return parts.join(' ');
}

/**
 * Process a single Gmail message.
 */
async function processGmailMessage(gmail, messageId) {
  // Fetch full message
  const msgResponse = await gmail.users.messages.get({
    userId: 'me',
    id: messageId,
    format: 'full',
  });

  const message = msgResponse.data;
  const headers = message.payload?.headers || [];

  const from = getHeader(headers, 'From') || '';
  const subject = getHeader(headers, 'Subject') || '';
  const body = extractBody(message.payload);

  const senderName = extractNameFromEmail(from);
  const senderEmail = extractEmailAddress(from);

  const fullText = `${subject}\n\n${body}`;

  logger.info('Processing Gmail message', {
    messageId,
    from: senderEmail,
    subject: subject.slice(0, 80),
  });

  // Process through pipeline
  const result = await processMessage({
    text: fullText,
    senderName,
    senderContact: senderEmail,
    channel: 'Gmail',
  });

  // Mark as read
  try {
    await gmail.users.messages.modify({
      userId: 'me',
      id: messageId,
      requestBody: {
        removeLabelIds: ['UNREAD'],
      },
    });
    logger.debug('Gmail message marked as read', { messageId });
  } catch (err) {
    logger.warn('Failed to mark Gmail message as read', { messageId, error: err.message });
  }

  return result;
}

/**
 * Extract body text from a Gmail message payload.
 */
function extractBody(payload) {
  if (!payload) return '';

  // Simple text/plain body
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }

  // Multipart — look for text/plain first, then text/html
  if (payload.parts) {
    // Try text/plain
    const textPart = payload.parts.find((p) => p.mimeType === 'text/plain');
    if (textPart?.body?.data) {
      return decodeBase64Url(textPart.body.data);
    }

    // Fallback to text/html (strip tags)
    const htmlPart = payload.parts.find((p) => p.mimeType === 'text/html');
    if (htmlPart?.body?.data) {
      const html = decodeBase64Url(htmlPart.body.data);
      return stripHtml(html);
    }

    // Recurse into nested multipart
    for (const part of payload.parts) {
      const body = extractBody(part);
      if (body) return body;
    }
  }

  return '';
}

/**
 * Decode base64url encoded string.
 */
function decodeBase64Url(data) {
  const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64, 'base64').toString('utf-8');
}

/**
 * Basic HTML tag stripping.
 */
function stripHtml(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Get a header value by name.
 */
function getHeader(headers, name) {
  const header = headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return header?.value || '';
}

/**
 * Extract display name from "Name <email>" format.
 */
function extractNameFromEmail(fromStr) {
  const match = fromStr.match(/^"?([^"<]+)"?\s*</);
  return match ? match[1].trim() : fromStr.split('@')[0];
}

/**
 * Extract email address from "Name <email>" format.
 */
function extractEmailAddress(fromStr) {
  const match = fromStr.match(/<([^>]+)>/);
  return match ? match[1] : fromStr;
}

module.exports = { startPolling, stopPolling, checkGmail };
