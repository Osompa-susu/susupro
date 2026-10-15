const { body } = require('express-validator');
const { asCustomerCode } = require('./customerCode');

const depositValidator = [
  asCustomerCode(body('customerCode').isString()),
  body('amount').isFloat({ gt: 0, lt: 1000000 }).withMessage('Enter an amount greater than 0 and less than GHS 1,000,000.'),
  body('idempotencyKey').isString().trim().isLength({ min: 10, max: 100 }).withMessage('Missing or invalid request identifier — please try again.'),
];

module.exports = { depositValidator };