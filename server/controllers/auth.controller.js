const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');
const { schemas, validate } = require('../utils/validate');
const { MIN_PASSWORD_LENGTH, JWT_EXPIRES_IN } = require('../utils/constants');

// Cookie is SameSite=None + Secure in production (cross-origin: Vercel → Render),
// SameSite=Lax in development (same-host localhost).
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: JWT_EXPIRES_IN * 1000 // convert seconds → milliseconds
};

const prisma = new PrismaClient();

const register = async (req, res) => {
    try {
        const data = validate(schemas.register, req, res);
        if (!data) return;

        const { username, mobile, password, role } = data;

        if (password.length < MIN_PASSWORD_LENGTH) {
            return res.status(400).send({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long` });
        }

        // Role creation permissions:
        // - Super admins can create 'admin' and 'salesperson' users
        // - Regular admins can only create 'salesperson' users
        if (role === 'admin' && !req.user.is_super_admin) {
            return res.status(403).send({ message: "Only super admins can create admin users" });
        }

        if (!req.user.is_super_admin && role !== 'salesperson') {
            return res.status(403).send({ message: "You can only create salesperson users" });
        }

        const existingUser = await prisma.user.findUnique({ where: { username } });

        if (existingUser) {
            return res.status(400).send({ message: "Username already exists" });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        await prisma.user.create({
            data: {
                username,
                mobile,
                password_hash: passwordHash,
                role: role || 'salesperson'
            }
        });

        res.status(201).send({ message: "User registered successfully" });
    } catch (error) {
        logger.error('Error in register:', error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const login = async (req, res) => {
    try {
        const data = validate(schemas.login, req, res);
        if (!data) return;

        const { username, password } = data;

        const user = await prisma.user.findUnique({ where: { username } });

        // Generic message — do not reveal whether username or password was wrong
        if (!user) {
            return res.status(401).send({ message: "Invalid username or password" });
        }

        if (!user.is_active) {
            return res.status(401).send({ message: "Account is inactive" });
        }

        const passwordIsValid = await bcrypt.compare(password, user.password_hash);

        if (!passwordIsValid) {
            return res.status(401).send({ message: "Invalid username or password" });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role, isSuperAdmin: user.is_super_admin },
            process.env.JWT_SECRET,
            { expiresIn: JWT_EXPIRES_IN }
        );

        // Set token as httpOnly cookie — JS on the client cannot read it,
        // which protects against XSS token theft.
        res.cookie('token', token, cookieOptions);

        // Return only non-sensitive user info (no token in the body)
        res.status(200).send({
            id: user.id,
            username: user.username,
            mobile: user.mobile,
            roles: user.role,
            isSuperAdmin: user.is_super_admin
        });
    } catch (error) {
        logger.error('Error in login:', error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const logout = (req, res) => {
    // Clear the cookie by overwriting it with an already-expired one
    res.clearCookie('token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
    });
    res.status(200).send({ message: 'Logged out successfully' });
};

module.exports = { register, login, logout };
