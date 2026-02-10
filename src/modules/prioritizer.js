// ============================================
// Priority Calculator
// Score = tierWeight + severityWeight + urgencyWeight
// ============================================

const config = require('../config');
const logger = require('../utils/logger');

/**
 * Calculates priority for a complaint.
 *
 * @param {Object} params
 * @param {string} params.category — Technical / Content / Billing / Other
 * @param {string} params.tier — Premium / Standard / Basic
 * @param {string} params.text — Raw message text (for urgency keyword scanning)
 * @returns {{ priority: string, score: number, breakdown: Object }}
 */
function calculatePriority({ category, tier, text }) {
  const tierWeight = config.tierWeights[tier] || config.tierWeights.Basic;
  const severityWeight = config.severityWeights[category] || config.severityWeights.Other;
  const urgencyLevel = detectUrgency(text);
  const urgencyWeight = config.urgencyWeights[urgencyLevel];

  const score = tierWeight + severityWeight + urgencyWeight;

  let priority;
  if (score >= config.priorityThresholds.HIGH) {
    priority = 'HIGH';
  } else if (score >= config.priorityThresholds.MEDIUM) {
    priority = 'MEDIUM';
  } else {
    priority = 'LOW';
  }

  const breakdown = {
    tier: `${tier} (${tierWeight})`,
    severity: `${category} (${severityWeight})`,
    urgency: `${urgencyLevel} (${urgencyWeight})`,
  };

  logger.debug('Priority calculated', { priority, score, breakdown });

  return { priority, score, breakdown };
}

/**
 * Detect urgency level from message text.
 *
 * @param {string} text
 * @returns {'high' | 'medium' | 'low'}
 */
function detectUrgency(text) {
  if (!text || typeof text !== 'string') return 'low';
  const normalized = text.toLowerCase();

  for (const keyword of config.urgencyKeywords.high) {
    if (normalized.includes(keyword)) return 'high';
  }
  for (const keyword of config.urgencyKeywords.medium) {
    if (normalized.includes(keyword)) return 'medium';
  }
  return 'low';
}

module.exports = { calculatePriority, detectUrgency };
