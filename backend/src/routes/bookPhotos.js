const express = require('express');
const controller = require('../controllers/bookPhotosController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { transactionCodeValidator } = require('../validators/bookPhotoValidators');
const { MAX_PHOTO_BYTES } = require('../services/bookPhotoService');

const router = express.Router();
router.use(requireAuth, requireRole('admin', 'worker'));

// Reminder lists. These fixed paths must stay ABOVE the /:transactionCode
// routes, or "missing" would be read as a transaction ID.
router.get('/missing/mine', controller.missingMine);
router.get('/missing', requireRole('admin'), controller.missingAll);

// The photo is sent as the raw request body (not JSON, not multipart).
// The global JSON parser ignores image/jpeg, so this parser is the only
// one that reads it, and it refuses anything over the size limit.
const rawJpeg = express.raw({ type: 'image/jpeg', limit: MAX_PHOTO_BYTES });
router.post('/:transactionCode', transactionCodeValidator, rawJpeg, controller.attach);
router.get('/:transactionCode', transactionCodeValidator, controller.view);

module.exports = router;
