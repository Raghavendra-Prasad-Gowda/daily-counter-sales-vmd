const express = require('express');
const controller = require('../controllers/auth.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.post('/register', [verifyToken, isAdmin], controller.register);
router.post('/login', controller.login);
router.post('/logout', verifyToken, controller.logout);

module.exports = router;
