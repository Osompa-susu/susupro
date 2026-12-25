const { param } = require('express-validator');

const transactionCodeValidator = [
  param('transactionCode').isString().trim().matches(/^TXN-\d{8}-\d{8}$/).withMessage('Invalid transaction ID.'),
];

module.exports = { transactionCodeValidator };
