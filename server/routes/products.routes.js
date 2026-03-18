const express = require('express');
const router = express.Router();
const controller = require('../controllers/products.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

router.get('/', verifyToken, controller.getAllProducts);
router.get('/:id', verifyToken, controller.getProductById);
router.post('/', [verifyToken, isAdmin], controller.createProduct);
router.put('/:id', [verifyToken, isAdmin], controller.updateProduct);
router.delete('/:id', [verifyToken, isAdmin], controller.deleteProduct);
router.patch('/reorder', [verifyToken, isAdmin], controller.updateProductOrder);

module.exports = router;
