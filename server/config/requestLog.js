'use strict';

/**
 * Access log: one structured line per request, with the request and response bodies (secrets masked, see
 * utils/maskBody.js). No IP, query string or user agent; the signed-in user is logged as role and internal id.
 */

const morgan = require('morgan');
const logger = require('./logger');
const { REQUEST_MESSAGE } = require('./lokiTransport');
const { maskBody } = require('../utils/maskBody');

const pathOf = (req) => req.originalUrl.split('?')[0];

/** Ids and dates collapsed so calls to the same endpoint group together. */
const routeOf = (path) => path
  .replace(/\/\d{4}-\d{2}-\d{2}(?=\/|$)/g, '/:date')
  .replace(/\/\d+(?=\/|$)/g, '/:id');

function formatRequest(tokens, req, res) {
  const path = pathOf(req);
  // res.locals.signedIn is set where a session is issued; req.user by `verifyToken`.
  const { signedIn } = res.locals ?? {};
  const user = signedIn ?? req.user;
  return JSON.stringify({
    ...(user && { role: user.role, userId: user.id }),
    ...(signedIn && { signIn: true }),
    method: req.method,
    path,
    route: routeOf(path),
    status: res.statusCode,
    ms: Number(tokens['response-time'](req, res) ?? 0),
    // `code` is the MFA code in a request, but the error code in a response.
    reqBody: maskBody(req.body, ['code']),
    resBody: maskBody(res.locals?.body),
  });
}

const accessLog = morgan(formatRequest, {
  skip: (req) => pathOf(req).startsWith('/health') || pathOf(req) === '/', // uptime pings would bury real traffic
  stream: { write: (line) => logger.info(REQUEST_MESSAGE, JSON.parse(line)) },
});

module.exports = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    res.locals.body = body;
    return json(body);
  };
  accessLog(req, res, next);
};
