'use strict';

/** Turns a request or response body into a log-safe string: secrets masked, long bodies cut. */

const MASK = '***';
const MAX_LENGTH = 2000;

const SENSITIVE = /password|^pin|pin$|token|secret|backup_?codes|otpauth|qrcode|phone|mobile|authorization/i;

/** `extraKeys` are field names that are secret only in this body, e.g. the MFA `code` of a request. */
function maskBody(body, extraKeys = []) {
  if (body === undefined || body === null) return undefined;
  const text = JSON.stringify(body, (key, value) =>
    SENSITIVE.test(key) || extraKeys.includes(key) ? MASK : value
  );
  if (text === '{}') return undefined;
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…[cut]` : text;
}

module.exports = { maskBody, MASK, MAX_LENGTH };
