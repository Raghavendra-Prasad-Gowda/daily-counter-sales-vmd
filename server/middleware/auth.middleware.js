const jwt = require('jsonwebtoken');

const verifyToken = (req, res, next) => {
    const token = req.headers['authorization']?.split(' ')[1];

    if (!token) {
        return res.status(403).send({ message: 'No token provided!' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) {
            return res.status(401).send({ message: 'Unauthorized!' });
        }
        req.userId = decoded.id;
        req.userRole = decoded.role;
        req.isSuperAdmin = decoded.isSuperAdmin || false;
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
