const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');

const prisma = new PrismaClient();

const register = async (req, res) => {
    try {
        const { username, mobile, password, role } = req.body;

        if (!username || !password) {
            return res.status(400).send({ message: "Username and password are required" });
        }

        if (password.length < 6) {
            return res.status(400).send({ message: "Password must be at least 6 characters long" });
        }

        // Role creation permissions:
        // - Super admins can create 'admin' and 'salesperson' users
        // - Regular admins can only create 'salesperson' users
        if (role === 'admin' && !req.user.is_super_admin) {
            return res.status(403).send({ message: "Only super admins can create admin users" });
        }

        // Regular admins can only create salesperson users
        if (!req.user.is_super_admin && role !== 'salesperson') {
            return res.status(403).send({ message: "You can only create salesperson users" });
        }

        const existingUser = await prisma.user.findUnique({
            where: { username }
        });

        if (existingUser) {
            return res.status(400).send({ message: "Username already exists" });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const user = await prisma.user.create({
            data: {
                username,
                mobile,
                password_hash: passwordHash,
                role: role || 'salesperson' // Default to salesperson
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
        const { username, password } = req.body;

        const user = await prisma.user.findUnique({
            where: { username }
        });

        // Generic error message for security - don't reveal if username exists
        if (!user) {
            return res.status(401).send({ message: "Invalid username or password" });
        }

        if (!user.is_active) {
            return res.status(401).send({ message: "Account is inactive" });
        }

        const passwordIsValid = await bcrypt.compare(password, user.password_hash);

        // Generic error message for security - don't reveal if password is wrong
        if (!passwordIsValid) {
            return res.status(401).send({ message: "Invalid username or password" });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role, isSuperAdmin: user.is_super_admin },
            process.env.JWT_SECRET,
            { expiresIn: 7200 } // 2 hours
        );

        res.status(200).send({
            id: user.id,
            username: user.username,
            mobile: user.mobile,
            roles: user.role,
            isSuperAdmin: user.is_super_admin,
            accessToken: token
        });
    } catch (error) {
        logger.error('Error in login:', error);
        res.status(500).send({ message: "Internal server error" });
    }
};

module.exports = {
    register,
    login
};
