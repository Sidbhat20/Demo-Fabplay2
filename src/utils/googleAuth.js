// ============================================
// Google JWT Auth — Gmail + Sheets Clients
// ============================================

const { google } = require('googleapis');
const config = require('../config');
const logger = require('./logger');

let authClient = null;
let sheetsClient = null;
let gmailClient = null;

/**
 * Returns a cached or freshly created JWT auth client.
 */
function getAuth() {
  if (authClient) return authClient;

  if (!config.google.serviceAccountEmail || !config.google.privateKey) {
    logger.warn('Google service account credentials not configured — Sheets/Gmail integrations will be unavailable');
    return null;
  }

  authClient = new google.auth.JWT(
    config.google.serviceAccountEmail,
    null,
    config.google.privateKey,
    [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.modify',
    ],
    config.gmail.userEmail // subject — impersonate this user for Gmail
  );

  logger.info('Google JWT auth client created');
  return authClient;
}

/**
 * Returns the Google Sheets API client (v4).
 */
function getSheetsClient() {
  if (sheetsClient) return sheetsClient;
  const auth = getAuth();
  if (!auth) return null;
  sheetsClient = google.sheets({ version: 'v4', auth });
  logger.debug('Google Sheets client initialized');
  return sheetsClient;
}

/**
 * Returns the Gmail API client (v1).
 */
function getGmailClient() {
  if (gmailClient) return gmailClient;
  const auth = getAuth();
  if (!auth) return null;
  gmailClient = google.gmail({ version: 'v1', auth });
  logger.debug('Gmail client initialized');
  return gmailClient;
}

module.exports = { getAuth, getSheetsClient, getGmailClient };
