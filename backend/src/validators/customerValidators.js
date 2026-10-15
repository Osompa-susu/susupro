const { body, query, param } = require('express-validator');
const { asCustomerCode } = require('./customerCode');

const registerValidator = [
  body('fullName').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters.'),
  body('phone').isString().trim().isLength({ min: 9, max: 15 }).withMessage('Enter a valid phone number.'),
  // Optional: the ID already printed on the customer's old susu card. Left
  // blank, the system auto-generates one (SUS-000123 style).
  asCustomerCode(body('customerCode').optional({ nullable: true, checkFalsy: true }).isString()),
  body('community').optional({ nullable: true }).isString().trim().isLength({ max: 100 }).withMessage('Community name is too long.'),
  body('savingsPlan').optional({ nullable: true }).isString().trim().isLength({ max: 50 }).withMessage('Invalid savings plan.'),
  body('smsNotificationsEnabled').optional({ nullable: true }).isBoolean().withMessage('SMS preference must be true or false.'),
];

// Admin correction of a customer's details after registration. Every field
// is optional (send only what changed) but at least one must be present.
const updateValidator = [
  asCustomerCode(param('customerCode')),
  body('fullName').optional().isString().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters.'),
  body('phone').optional().isString().trim().isLength({ min: 9, max: 15 }).withMessage('Enter a valid phone number.'),
  body('community').optional({ nullable: true }).isString().trim().isLength({ max: 100 }).withMessage('Community name is too long.'),
  asCustomerCode(body('newCustomerCode').optional({ nullable: true, checkFalsy: true }).isString()),
  body().custom((value) => {
    const keys = ['fullName', 'phone', 'community', 'newCustomerCode'];
    if (!keys.some((k) => value && value[k] !== undefined)) throw new Error('Nothing to update.');
    return true;
  }),
];

const searchValidator = [
  query('q').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Enter a search term.'),
];

const findByPhoneValidator = [
  param('phone').isString().trim().isLength({ min: 9, max: 15 }).withMessage('Enter a valid phone number.'),
];

const customerCodeValidator = [
  asCustomerCode(param('customerCode')),
];

const smsConsentValidator = [
  asCustomerCode(param('customerCode')),
  body('enabled').isBoolean().withMessage('SMS preference must be true or false.'),
];

module.exports = { registerValidator, updateValidator, searchValidator, customerCodeValidator, smsConsentValidator, findByPhoneValidator };
