// ============================================
// SLA Engine — Deadline Calculation / Status Checking / Alert Thresholds
// ============================================

const config = require('../config');
const logger = require('../utils/logger');

/**
 * Calculates SLA deadlines for a complaint.
 *
 * @param {Object} params
 * @param {string} params.category — Technical / Content / Billing / Other
 * @param {string} params.tier — Premium / Standard / Basic
 * @param {string|null} params.customSla — Custom SLA JSON string from client DB (e.g. '{"responseTime":1,"resolutionTime":2}')
 * @param {Date} [params.timestamp] — Complaint creation time (defaults to now)
 * @returns {{ responseDeadline: string, resolutionDeadline: string, responseTimeHours: number, resolutionTimeHours: number }}
 */
function calculateDeadlines({ category, tier, customSla, timestamp }) {
  const now = timestamp ? new Date(timestamp) : new Date();

  // --- Base SLA from config ---
  const baseSla = config.slaRules[category] || config.slaRules.Other;
  let responseTimeHours = baseSla.responseTime;
  let resolutionTimeHours = baseSla.resolutionTime;

  // --- Custom SLA override ---
  if (customSla) {
    try {
      const custom = typeof customSla === 'string' ? JSON.parse(customSla) : customSla;
      if (custom.responseTime) responseTimeHours = custom.responseTime;
      if (custom.resolutionTime) resolutionTimeHours = custom.resolutionTime;
      logger.debug('Custom SLA applied', { custom });
    } catch (err) {
      logger.warn('Failed to parse custom SLA, using defaults', { customSla, error: err.message });
    }
  } else if (tier === 'Premium') {
    // Premium clients get 50% tighter SLAs
    responseTimeHours *= config.premiumSlaMultiplier;
    resolutionTimeHours *= config.premiumSlaMultiplier;
    logger.debug('Premium SLA multiplier applied', { responseTimeHours, resolutionTimeHours });
  }

  const responseDeadline = new Date(now.getTime() + responseTimeHours * 60 * 60 * 1000);
  const resolutionDeadline = new Date(now.getTime() + resolutionTimeHours * 60 * 60 * 1000);

  return {
    responseDeadline: responseDeadline.toISOString(),
    resolutionDeadline: resolutionDeadline.toISOString(),
    responseTimeHours,
    resolutionTimeHours,
  };
}

/**
 * Checks current SLA status for a complaint row.
 *
 * @param {Object} complaint — Complaint row data from Sheets
 * @returns {{ slaStatus: string, percentElapsed: number, alertsToSend: string[] }}
 */
function checkSlaStatus(complaint) {
  const now = new Date();
  const status = complaint['Status'];

  // Already resolved — no alerts needed
  if (status === 'Resolved' || status === 'Closed') {
    return { slaStatus: 'Resolved', percentElapsed: 0, alertsToSend: [] };
  }

  const resolutionDeadline = new Date(complaint['Resolution Deadline']);
  const timestamp = new Date(complaint['Timestamp']);

  if (isNaN(resolutionDeadline.getTime()) || isNaN(timestamp.getTime())) {
    logger.warn('Invalid dates in complaint for SLA check', { id: complaint['Complaint ID'] });
    return { slaStatus: 'Unknown', percentElapsed: 0, alertsToSend: [] };
  }

  const totalDuration = resolutionDeadline.getTime() - timestamp.getTime();
  const elapsed = now.getTime() - timestamp.getTime();
  const percentElapsed = totalDuration > 0 ? Math.round((elapsed / totalDuration) * 100) : 100;

  // --- Determine which alerts need to be sent ---
  const alertsToSend = [];
  for (const threshold of config.slaAlertThresholds) {
    const alreadySent = complaint[threshold.label] === 'Yes';
    if (percentElapsed >= threshold.percent && !alreadySent) {
      alertsToSend.push(threshold.label);
    }
  }

  // Determine SLA status label
  let slaStatus;
  if (percentElapsed >= 100) {
    slaStatus = 'Breached';
  } else if (percentElapsed >= 80) {
    slaStatus = 'At Risk';
  } else if (percentElapsed >= 50) {
    slaStatus = 'Warning';
  } else {
    slaStatus = 'On Track';
  }

  logger.debug('SLA status checked', {
    id: complaint['Complaint ID'],
    slaStatus,
    percentElapsed,
    alertsToSend,
  });

  return { slaStatus, percentElapsed, alertsToSend };
}

module.exports = { calculateDeadlines, checkSlaStatus };
