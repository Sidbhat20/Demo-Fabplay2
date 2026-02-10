// ============================================
// Email Alert Integration — Nodemailer SMTP
// New complaint alerts, SLA alerts, weekly reports
// ============================================

const nodemailer = require('nodemailer');
const config = require('../config');
const logger = require('../utils/logger');

let transporter = null;

/**
 * Get or create the nodemailer transporter.
 */
function getTransporter() {
  if (transporter) return transporter;

  if (!config.smtp.user || !config.smtp.pass) {
    logger.warn('SMTP credentials not configured — email alerts unavailable');
    return null;
  }

  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });

  logger.info('Nodemailer transporter created', { host: config.smtp.host, port: config.smtp.port });
  return transporter;
}

/**
 * Send an alert email.
 *
 * @param {string} subject
 * @param {string} body — Plain text body
 * @param {string} [to] — Override recipient (defaults to ALERT_EMAIL_TO)
 */
async function sendAlert(subject, body, to) {
  const t = getTransporter();
  if (!t) {
    logger.debug('Email transporter unavailable — alert not sent');
    return;
  }

  const recipient = to || config.smtp.alertEmailTo;
  if (!recipient) {
    logger.warn('No email recipient configured — alert not sent');
    return;
  }

  try {
    const info = await t.sendMail({
      from: `"Fabplay Alerts" <${config.smtp.user}>`,
      to: recipient,
      subject,
      text: body,
    });

    logger.info('Email alert sent', { messageId: info.messageId, to: recipient });
    return info;
  } catch (err) {
    logger.error('Failed to send email alert', { error: err.message, to: recipient });
    throw err;
  }
}

/**
 * Send formatted weekly report email.
 *
 * @param {Object} summaryData — Weekly summary data
 */
async function sendWeeklyReport(summaryData) {
  const subject = `📊 Fabplay Weekly Complaint Report — ${summaryData.periodStart} to ${summaryData.periodEnd}`;

  const body = [
    `FABPLAY WEEKLY COMPLAINT REPORT`,
    `================================`,
    `Period: ${summaryData.periodStart} to ${summaryData.periodEnd}`,
    `Generated: ${summaryData.generatedAt}`,
    ``,
    `SUMMARY`,
    `-------`,
    `Total Complaints: ${summaryData.total}`,
    `Resolved: ${summaryData.resolved}`,
    `Open: ${summaryData.open}`,
    `SLA Compliance: ${summaryData.slaCompliancePercent}%`,
    `Avg Resolution Time: ${summaryData.avgResolutionTimeHours} hours`,
    ``,
    `BY CATEGORY`,
    `-----------`,
    ...Object.entries(summaryData.byCategory || {}).map(([k, v]) => `  ${k}: ${v}`),
    ``,
    `BY PRIORITY`,
    `-----------`,
    ...Object.entries(summaryData.byPriority || {}).map(([k, v]) => `  ${k}: ${v}`),
    ``,
    `BY CHANNEL`,
    `----------`,
    ...Object.entries(summaryData.byChannel || {}).map(([k, v]) => `  ${k}: ${v}`),
  ].join('\n');

  return sendAlert(subject, body);
}

/**
 * Verify SMTP connection.
 */
async function verifyConnection() {
  const t = getTransporter();
  if (!t) return false;

  try {
    await t.verify();
    logger.info('SMTP connection verified');
    return true;
  } catch (err) {
    logger.error('SMTP connection verification failed', { error: err.message });
    return false;
  }
}

module.exports = { sendAlert, sendWeeklyReport, verifyConnection };
