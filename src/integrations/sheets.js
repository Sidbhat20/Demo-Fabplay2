// ============================================
// Google Sheets Integration
// Log complaints, update rows, client lookup, templates, reports
// ============================================

const config = require('../config');
const logger = require('../utils/logger');
const { getSheetsClient } = require('../utils/googleAuth');

/**
 * Append a complaint row to the Tracker sheet.
 *
 * @param {Object} complaintData — Key-value pairs matching tracker headers
 */
async function logComplaint(complaintData) {
  const sheets = getSheetsClient();
  if (!sheets) {
    logger.warn('Sheets client unavailable — complaint not logged');
    return;
  }

  const row = config.trackerHeaders.map((header) => complaintData[header] || '');

  try {
    await sheets.spreadsheets.values.append({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.trackerSheet}!A:S`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [row] },
    });
    logger.info('Complaint logged to Sheets', { id: complaintData['Complaint ID'] });
  } catch (err) {
    logger.error('Failed to log complaint to Sheets', { error: err.message });
    throw err;
  }
}

/**
 * Get all open (unresolved) complaints from the Tracker sheet.
 *
 * @returns {Promise<Object[]>} — Array of complaint objects
 */
async function getOpenComplaints() {
  const sheets = getSheetsClient();
  if (!sheets) {
    logger.warn('Sheets client unavailable — cannot fetch open complaints');
    return [];
  }

  try {
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.trackerSheet}!A:S`,
    });

    const rows = response.data.values;
    if (!rows || rows.length < 2) return [];

    const headers = rows[0];
    const complaints = rows.slice(1).map((row) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] || ''; });
      return obj;
    });

    // Filter to open complaints
    return complaints.filter(
      (c) => c['Status'] !== 'Resolved' && c['Status'] !== 'Closed'
    );
  } catch (err) {
    logger.error('Failed to fetch open complaints', { error: err.message });
    throw err;
  }
}

/**
 * Get all complaints (including resolved).
 */
async function getAllComplaints() {
  const sheets = getSheetsClient();
  if (!sheets) return [];

  try {
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.trackerSheet}!A:S`,
    });

    const rows = response.data.values;
    if (!rows || rows.length < 2) return [];

    const headers = rows[0];
    return rows.slice(1).map((row) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] || ''; });
      return obj;
    });
  } catch (err) {
    logger.error('Failed to fetch all complaints', { error: err.message });
    return [];
  }
}

/**
 * Update a specific field for a complaint by its ID.
 *
 * @param {string} complaintId
 * @param {string} fieldName — Column header name
 * @param {string} value — New value
 */
async function updateComplaintField(complaintId, fieldName, value) {
  const sheets = getSheetsClient();
  if (!sheets) {
    logger.warn('Sheets client unavailable — cannot update complaint');
    return;
  }

  try {
    // First, fetch all rows to find the correct one
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.trackerSheet}!A:S`,
    });

    const rows = response.data.values;
    if (!rows || rows.length < 2) return;

    const headers = rows[0];
    const colIndex = headers.indexOf(fieldName);
    if (colIndex === -1) {
      logger.warn('Field not found in tracker headers', { fieldName });
      return;
    }

    // Find the row with matching complaint ID
    const rowIndex = rows.findIndex((row, i) => i > 0 && row[0] === complaintId);
    if (rowIndex === -1) {
      logger.warn('Complaint not found in sheet', { complaintId });
      return;
    }

    // Convert column index to letter
    const colLetter = String.fromCharCode(65 + colIndex);
    const cellRange = `${config.sheets.trackerSheet}!${colLetter}${rowIndex + 1}`;

    await sheets.spreadsheets.values.update({
      spreadsheetId: config.sheets.spreadsheetId,
      range: cellRange,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [[value]] },
    });

    logger.debug('Complaint field updated', { complaintId, fieldName, value });
  } catch (err) {
    logger.error('Failed to update complaint field', { complaintId, fieldName, error: err.message });
    throw err;
  }
}

/**
 * Resolve a client from the ClientDatabase sheet by name or contact.
 *
 * @param {string} senderName
 * @param {string} senderContact — email or phone
 * @returns {Promise<Object|null>}
 */
async function resolveClient(senderName, senderContact) {
  const sheets = getSheetsClient();
  if (!sheets) return null;

  try {
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.clientDbSheet}!A:H`,
    });

    const rows = response.data.values;
    if (!rows || rows.length < 2) return null;

    const headers = rows[0];
    const clients = rows.slice(1).map((row) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] || ''; });
      return obj;
    });

    // Match by name (case-insensitive) or contact (email/phone)
    const normalizedName = (senderName || '').toLowerCase().trim();
    const normalizedContact = (senderContact || '').toLowerCase().trim();

    const match = clients.find((c) => {
      const clientName = (c['Client Name'] || '').toLowerCase().trim();
      const clientEmail = (c['Email'] || '').toLowerCase().trim();
      const clientPhone = (c['Phone'] || '').replace(/\D/g, '');
      const contactPhone = normalizedContact.replace(/\D/g, '');

      return (
        clientName === normalizedName ||
        clientEmail === normalizedContact ||
        (contactPhone && clientPhone && clientPhone.includes(contactPhone))
      );
    });

    if (match) {
      logger.debug('Client resolved', { clientName: match['Client Name'], tier: match['Tier'] });
    } else {
      logger.debug('Client not found in database', { senderName, senderContact });
    }

    return match || null;
  } catch (err) {
    logger.error('Failed to resolve client', { error: err.message });
    return null;
  }
}

/**
 * Get templates from the Templates sheet.
 *
 * @returns {Promise<Object[]>}
 */
async function getTemplates() {
  const sheets = getSheetsClient();
  if (!sheets) return [];

  try {
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.templatesSheet}!A:D`,
    });

    const rows = response.data.values;
    if (!rows || rows.length < 2) return [];

    const headers = rows[0];
    return rows.slice(1).map((row) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] || ''; });
      return obj;
    });
  } catch (err) {
    logger.error('Failed to fetch templates', { error: err.message });
    return [];
  }
}

/**
 * Write weekly summary report to the Summary sheet.
 *
 * @param {Object} summaryData
 */
async function writeSummaryReport(summaryData) {
  const sheets = getSheetsClient();
  if (!sheets) {
    logger.warn('Sheets client unavailable — cannot write summary');
    return;
  }

  try {
    const rows = [
      ['--- Weekly Summary Report ---'],
      ['Generated At', summaryData.generatedAt],
      ['Period', `${summaryData.periodStart} to ${summaryData.periodEnd}`],
      [''],
      ['Total Complaints', summaryData.total],
      ['Resolved', summaryData.resolved],
      ['Open', summaryData.open],
      ['SLA Compliance %', summaryData.slaCompliancePercent],
      ['Avg Resolution Time (hrs)', summaryData.avgResolutionTimeHours],
      [''],
      ['--- By Category ---'],
      ...Object.entries(summaryData.byCategory || {}).map(([k, v]) => [k, v]),
      [''],
      ['--- By Priority ---'],
      ...Object.entries(summaryData.byPriority || {}).map(([k, v]) => [k, v]),
      [''],
      ['--- By Channel ---'],
      ...Object.entries(summaryData.byChannel || {}).map(([k, v]) => [k, v]),
    ];

    await sheets.spreadsheets.values.append({
      spreadsheetId: config.sheets.spreadsheetId,
      range: `${config.sheets.summarySheet}!A:B`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: rows },
    });

    logger.info('Weekly summary written to Sheets');
  } catch (err) {
    logger.error('Failed to write summary to Sheets', { error: err.message });
    throw err;
  }
}

/**
 * Generate weekly summary data from complaints.
 */
async function generateWeeklySummary() {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const allComplaints = await getAllComplaints();
  const weekComplaints = allComplaints.filter((c) => {
    const ts = new Date(c['Timestamp']);
    return ts >= weekAgo && ts <= now;
  });

  const resolved = weekComplaints.filter((c) => c['Status'] === 'Resolved' || c['Status'] === 'Closed');
  const open = weekComplaints.filter((c) => c['Status'] !== 'Resolved' && c['Status'] !== 'Closed');

  // SLA compliance: resolved within deadline
  const slaCompliant = resolved.filter((c) => {
    if (!c['Resolved At'] || !c['Resolution Deadline']) return false;
    return new Date(c['Resolved At']) <= new Date(c['Resolution Deadline']);
  });
  const slaCompliancePercent = resolved.length > 0
    ? Math.round((slaCompliant.length / resolved.length) * 100)
    : 100;

  // Avg resolution time
  const resolutionTimes = resolved
    .filter((c) => c['Resolved At'] && c['Timestamp'])
    .map((c) => {
      const start = new Date(c['Timestamp']).getTime();
      const end = new Date(c['Resolved At']).getTime();
      return (end - start) / (1000 * 60 * 60); // hours
    });
  const avgResolutionTimeHours = resolutionTimes.length > 0
    ? Math.round((resolutionTimes.reduce((a, b) => a + b, 0) / resolutionTimes.length) * 10) / 10
    : 0;

  // Breakdowns
  const byCategory = {};
  const byPriority = {};
  const byChannel = {};
  for (const c of weekComplaints) {
    byCategory[c['Category']] = (byCategory[c['Category']] || 0) + 1;
    byPriority[c['Priority']] = (byPriority[c['Priority']] || 0) + 1;
    byChannel[c['Channel']] = (byChannel[c['Channel']] || 0) + 1;
  }

  const summaryData = {
    generatedAt: now.toISOString(),
    periodStart: weekAgo.toISOString().slice(0, 10),
    periodEnd: now.toISOString().slice(0, 10),
    total: weekComplaints.length,
    resolved: resolved.length,
    open: open.length,
    slaCompliancePercent,
    avgResolutionTimeHours,
    byCategory,
    byPriority,
    byChannel,
  };

  // Write to Sheets
  await writeSummaryReport(summaryData);

  return summaryData;
}

module.exports = {
  logComplaint,
  getOpenComplaints,
  getAllComplaints,
  updateComplaintField,
  resolveClient,
  getTemplates,
  writeSummaryReport,
  generateWeeklySummary,
};
