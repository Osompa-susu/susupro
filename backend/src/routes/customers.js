const express = require('express');
const controller = require('../controllers/customersController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { registerValidator, updateValidator, searchValidator, customerCodeValidator, smsConsentValidator, findByPhoneValidator } = require('../validators/customerValidators');

const router = express.Router();
router.use(requireAuth, requireRole('admin', 'worker'));
// ASSUMPTION (docs/unresolved-questions.md #1): both roles can
// register/search/view customers by default. Confirm with the owner.

router.post('/', registerValidator, controller.register);
router.get('/search', searchValidator, controller.search);
// Must come before /:customerCode — otherwise Express would match
// "by-phone" as a customerCode value and 400 it via customerCodeValidator.
router.get('/by-phone/:phone', findByPhoneValidator, controller.findByPhone);
router.get('/:customerCode', customerCodeValidator, controller.getByCode);
// Admin-only: correct a customer's name/phone/card ID after registration.
router.patch('/:customerCode', requireRole('admin'), updateValidator, controller.update);
router.patch('/:customerCode/sms-notifications', smsConsentValidator, controller.setSmsConsent);

module.exports = router;
