// ============================================
// SLA Monitor — Scheduled checker that scans open complaints and sends alerts
// ============================================

const logger = require('../utils/logger');
const { checkSlaStatus } = require('./slaEngine');
const sheets = require('../integrations/sheets');
const emailAlert = require('../integrations/emailAlert');
const telegram = require('../integrations/telegram');
const whatsapp = require('../integrations/whatsapp');

/**
 * Runs a full SLA check across all open complaints.
 * Called on a schedule (default: every 30 minutes).
 */
async function runSlaCheck() {
  logger.info('SLA Monitor — starting scheduled check');

  try {
    const openComplaints = await sheets.getOpenComplaints();
    if (!openComplaints || openComplaints.length === 0) {
      logger.info('SLA Monitor — no open complaints found');
      return { checked: 0, alerts: 0 };
    }

    let alertCount = 0;

    for (const complaint of openComplaints) {
      try {
        const { slaStatus, percentElapsed, alertsToSend } = checkSlaStatus(complaint);

        // Update SLA status in sheet
        if (slaStatus !== complaint['SLA Status']) {
          await sheets.updateComplaintField(complaint['Complaint ID'], 'SLA Status', slaStatus);
        }

        // Send alerts for each threshold
        for (const alertLabel of alertsToSend) {
          await sendSlaAlert(complaint, slaStatus, percentElapsed, alertLabel);

          // Mark alert as sent in the sheet
          await sheets.updateComplaintField(complaint['Complaint ID'], alertLabel, 'Yes');
          alertCount++;
        }
      } catch (err) {
        logger.error('SLA Monitor — error processing complaint', {
          id: complaint['Complaint ID'],
          error: err.message,
        });
      }
    }

    logger.info('SLA Monitor — check complete', { checked: openComplaints.length, alerts: alertCount });
    return { checked: openComplaints.length, alerts: alertCount };
  } catch (err) {
    logger.error('SLA Monitor — failed to run check', { error: err.message });
    throw err;
  }
}

/**
 * Sends SLA alert across all channels (fault-tolerant via Promise.allSettled).
 */
async function sendSlaAlert(complaint, slaStatus, percentElapsed, alertLabel) {
  const alertData = {
    complaintId: complaint['Complaint ID'],
    clientName: complaint['Client Name'],
    store: complaint['Store'],
    category: complaint['Category'],
    priority: complaint['Priority'],
    description: (complaint['Description'] || '').slice(0, 200),
    slaStatus,
    percentElapsed,
    alertType: alertLabel,
    responseDeadline: complaint['Response Deadline'],
    resolutionDeadline: complaint['Resolution Deadline'],
  };

  const priorityEmoji = alertData.priority === 'HIGH' ? '🔴' : alertData.priority === 'MEDIUM' ? '🟡' : '🟢';
  const subject = `${priorityEmoji} SLA ${alertLabel.replace(' Sent', '')} — ${alertData.complaintId} (${alertData.category})`;

  const body = [
    `⚠️ SLA Alert: ${alertLabel.replace(' Sent', '')}`,
    ``,
    `Complaint: ${alertData.complaintId}`,
    `Client: ${alertData.clientName} (${alertData.store || 'N/A'})`,
    `Category: ${alertData.category} | Priority: ${alertData.priority}`,
    `SLA Status: ${slaStatus} (${percentElapsed}% elapsed)`,
    `Resolution Deadline: ${alertData.resolutionDeadline}`,
    ``,
    `Description: ${alertData.description}`,
  ].join('\n');

  logger.info('Sending SLA alert', { complaintId: alertData.complaintId, alertType: alertLabel });

  const results = await Promise.allSettled([
    emailAlert.sendAlert(subject, body).catch((e) => {
      logger.warn('Email SLA alert failed', { error: e.message });
    }),
    telegram.sendAlert(body).catch((e) => {
      logger.warn('Telegram SLA alert failed', { error: e.message });
    }),
    whatsapp.sendAlert(body).catch((e) => {
      logger.warn('WhatsApp SLA alert failed', { error: e.message });
    }),
  ]);

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  logger.info('SLA alerts sent', { complaintId: alertData.complaintId, succeeded, total: results.length });
}

module.exports = { runSlaCheck };
