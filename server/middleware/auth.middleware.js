const jwt = require('jsonwebtoken');

const verifyToken = (req, res, next) => {
    // Prefer httpOnly cookie (set on login); fall back to Authorization header
    // for clients that still send the header (e.g. mobile apps, API tools).
    const token = req.cookies?.token
        || req.headers['authorization']?.split(' ')[1]
        || req.headers['x-access-token'];

    if (!token) {
        return res.status(403).send({ message: 'No token provided!' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) {
            return res.status(401).send({ message: 'Unauthorized!' });
        }
        // Set both old format (for backward compatibility) and new req.user object
        req.userId = decoded.id;
        req.userRole = decoded.role;
        req.isSuperAdmin = decoded.isSuperAdmin || false;

        // New format: req.user object
        req.user = {
            id: decoded.id,
            role: decoded.role,
            is_super_admin: decoded.isSuperAdmin || false
        };
        next();
    });
};

const isAdmin = (req, res, next) => {
    if (req.userRole !== 'admin') {
        return res.status(403).send({ message: 'Require Admin Role!' });
    }
    next();
};

const isSuperAdmin = (req, res, next) => {
    if (req.userRole !== 'admin' || !req.isSuperAdmin) {
        return res.status(403).send({ message: 'Require Super Admin Role!' });
    }
    next();
};

module.exports = {
    verifyToken,
    isAdmin,
    isSuperAdmin
};
