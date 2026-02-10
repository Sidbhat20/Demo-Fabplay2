// ============================================
// Complaint Detection Engine
// Keyword matching + confidence scoring + false-positive filtering
// ============================================

const config = require('../config');
const logger = require('../utils/logger');

/**
 * Detects whether a message is a complaint.
 *
 * @param {string} text — Raw message text
 * @returns {{ isComplaint: boolean, confidence: number, matchedKeywords: string[] }}
 */
function detectComplaint(text) {
  if (!text || typeof text !== 'string') {
    return { isComplaint: false, confidence: 0, matchedKeywords: [] };
  }

  const normalized = text.toLowerCase().trim();

  // --- False-positive check ---
  for (const pattern of config.ignorePatterns) {
    if (normalized.includes(pattern)) {
      logger.debug('Complaint detection — ignore pattern matched', { pattern, text: normalized.slice(0, 120) });
      return { isComplaint: false, confidence: 0, matchedKeywords: [] };
    }
  }

  // --- Keyword matching ---
  const matchedKeywords = [];
  for (const keyword of config.complaintKeywords) {
    // Use word-boundary-aware matching for single words, includes for multi-word
    if (keyword.includes(' ')) {
      if (normalized.includes(keyword)) {
        matchedKeywords.push(keyword);
      }
    } else {
      const regex = new RegExp(`\\b${escapeRegex(keyword)}\\b`, 'i');
      if (regex.test(normalized)) {
        matchedKeywords.push(keyword);
      }
    }
  }

  const isComplaint = matchedKeywords.length > 0;

  // Confidence: 0-1 scale based on number of matched keywords (max out at 5 keywords)
  const confidence = Math.min(matchedKeywords.length / 5, 1);

  if (isComplaint) {
    logger.debug('Complaint detected', {
      matchedKeywords,
      confidence: confidence.toFixed(2),
      textPreview: normalized.slice(0, 120),
    });
  }

  return { isComplaint, confidence, matchedKeywords };
}

/**
 * Escape special regex characters in a string.
 */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { detectComplaint };
