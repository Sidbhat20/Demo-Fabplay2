// ============================================
// Complaint Categorizer
// Scores each category by keyword hits, picks the highest
// ============================================

const config = require('../config');
const logger = require('../utils/logger');

/**
 * Categorizes a complaint into Technical / Content / Billing / Other
 * and determines subcategory.
 *
 * @param {string} text — Raw message text
 * @returns {{ category: string, subcategory: string, scores: Object }}
 */
function categorizeComplaint(text) {
  if (!text || typeof text !== 'string') {
    return { category: 'Other', subcategory: 'General', scores: {} };
  }

  const normalized = text.toLowerCase().trim();
  const scores = {};

  // --- Score each category ---
  for (const [category, keywords] of Object.entries(config.categoryKeywords)) {
    let score = 0;
    for (const keyword of keywords) {
      if (keyword.includes(' ')) {
        // Multi-word: simple includes
        if (normalized.includes(keyword)) score++;
      } else {
        const regex = new RegExp(`\\b${escapeRegex(keyword)}\\b`, 'i');
        if (regex.test(normalized)) score++;
      }
    }
    scores[category] = score;
  }

  // --- Pick winning category ---
  let bestCategory = 'Other';
  let bestScore = 0;
  for (const [category, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  }

  // Fallback to Other if no keywords matched
  if (bestScore === 0) {
    bestCategory = 'Other';
  }

  // --- Determine subcategory ---
  const subcategory = determineSubcategory(normalized, bestCategory);

  logger.debug('Complaint categorized', { category: bestCategory, subcategory, scores });

  return { category: bestCategory, subcategory, scores };
}

/**
 * Determines subcategory within a category.
 */
function determineSubcategory(normalizedText, category) {
  const subcategories = config.subcategoryKeywords[category];
  if (!subcategories) return 'General';

  let bestSub = 'General';
  let bestScore = 0;

  for (const [sub, keywords] of Object.entries(subcategories)) {
    let score = 0;
    for (const keyword of keywords) {
      if (keyword.includes(' ')) {
        if (normalizedText.includes(keyword)) score++;
      } else {
        const regex = new RegExp(`\\b${escapeRegex(keyword)}\\b`, 'i');
        if (regex.test(normalizedText)) score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestSub = sub;
    }
  }

  return bestSub;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { categorizeComplaint };
