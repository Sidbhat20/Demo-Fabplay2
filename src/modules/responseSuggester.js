// ============================================
// Response Suggester — Template-based response generation with variable substitution
// ============================================

const logger = require('../utils/logger');
const sheets = require('../integrations/sheets');
const config = require('../config');

// In-memory template cache
let templateCache = null;
let cacheTimestamp = null;

/**
 * Suggest a response for a complaint based on category/subcategory templates.
 *
 * @param {Object} params
 * @param {string} params.category — Technical / Content / Billing / Other
 * @param {string} params.subcategory — e.g. Audio, Playlist, Invoice
 * @param {Object} params.variables — Variables for template substitution { clientName, store, complaintId, ... }
 * @returns {Promise<string>} — Suggested response text
 */
async function suggestResponse({ category, subcategory, variables = {} }) {
  try {
    const templates = await getTemplates();

    // Try exact match: category + subcategory
    let template = templates.find(
      (t) => t.category === category && t.subcategory === subcategory
    );

    // Fallback: category only
    if (!template) {
      template = templates.find(
        (t) => t.category === category && (!t.subcategory || t.subcategory === 'General')
      );
    }

    // Final fallback: generic
    if (!template) {
      template = templates.find((t) => t.category === 'Other');
    }

    if (!template) {
      logger.debug('No template found, using default response', { category, subcategory });
      return buildDefaultResponse(variables);
    }

    // Variable substitution
    const response = substituteVariables(template.templateText, variables);
    logger.debug('Response suggested', { category, subcategory, templateUsed: !!template });
    return response;
  } catch (err) {
    logger.error('Failed to suggest response', { error: err.message });
    return buildDefaultResponse(variables);
  }
}

/**
 * Get templates — from cache or fresh from Sheets.
 */
async function getTemplates() {
  const now = Date.now();
  const ttl = config.templateCacheTTLMinutes * 60 * 1000;

  if (templateCache && cacheTimestamp && (now - cacheTimestamp) < ttl) {
    logger.debug('Using cached templates');
    return templateCache;
  }

  logger.info('Refreshing template cache from Google Sheets');
  try {
    const raw = await sheets.getTemplates();
    templateCache = raw.map((row) => ({
      category: row['Category'] || '',
      subcategory: row['Subcategory'] || '',
      templateText: row['Template Text'] || '',
      notes: row['Notes'] || '',
    }));
    cacheTimestamp = now;
    logger.info(`Template cache refreshed — ${templateCache.length} templates loaded`);
    return templateCache;
  } catch (err) {
    logger.error('Failed to load templates from Sheets', { error: err.message });
    // Return stale cache if available
    if (templateCache) {
      logger.warn('Returning stale template cache');
      return templateCache;
    }
    return [];
  }
}

/**
 * Substitute {{variable}} placeholders in template text.
 */
function substituteVariables(templateText, variables) {
  return templateText.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? variables[key] : match;
  });
}

/**
 * Build a default response when no template is available.
 */
function buildDefaultResponse(variables) {
  const name = variables.clientName || 'Valued Customer';
  return `Dear ${name},\n\nThank you for reaching out. We have received your complaint (ID: ${variables.complaintId || 'N/A'}) and our team is looking into it. We will get back to you as soon as possible.\n\nBest regards,\nFabplay Support Team`;
}

/**
 * Force-clear the template cache (e.g. after template updates).
 */
function clearCache() {
  templateCache = null;
  cacheTimestamp = null;
  logger.info('Template cache cleared');
}

module.exports = { suggestResponse, clearCache };
