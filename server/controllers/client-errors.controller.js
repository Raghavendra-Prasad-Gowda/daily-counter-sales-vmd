const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const asyncHandler = require('../middleware/asyncHandler');
const { alertClientCrash } = require('../utils/errorAlerts');
const { validate, schemas } = require('../utils/validate');

/** The signed-in username when the report carries a valid session, else null. */
async function usernameOf(req) {
    const token = req.cookies?.token || req.headers.authorization?.split(' ')[1];
    if (!token) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded.mfaPending) return null;
        const user = await prisma.user.findUnique({ where: { id: decoded.id }, select: { username: true } });
        return user?.username ?? null;
    } catch {
        return null; // no valid session: report anonymously
    }
}

/** POST /api/errors/client — crash reports from the web app */
const reportClientError = asyncHandler(async (req, res) => {
    const data = validate(schemas.reportClientError, req, res);
    if (!data) return;
    const { message, stack, page, version, device } = data;
    const username = await usernameOf(req);

    logger.warn('Client error', { error: message, stack, page, clientVersion: version, device, username });
    void alertClientCrash({ message, stack, page, version, device, username });
    res.json({ success: true });
});

module.exports = { reportClientError };
