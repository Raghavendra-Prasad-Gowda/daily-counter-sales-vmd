const express = require('express');
const router = express.Router();
const controller = require('../controllers/categories.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

router.get('/', verifyToken, controller.getCategories);
router.post('/', verifyToken, isAdmin, controller.createCategory);
router.put('/:id', verifyToken, isAdmin, controller.updateCategory);
router.delete('/:id', verifyToken, isAdmin, controller.deleteCategory);
router.patch('/reorder', [verifyToken, isAdmin], controller.updateCategoryOrder);

module.exports = router;
