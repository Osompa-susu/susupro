// A customer's "code" is the ID printed on their susu card. Migrating from
// paper cards means these are now whatever the business
// already printed — letters and numbers, e.g. "OS-1042" or "A105" — as well
// as the auto-generated "SUS-000123" style for customers with no old card.
//
// Codes are always stored UPPERCASE with no spaces, so "os-1042" typed by a
// worker and "OS-1042" printed on the card are treated as the same ID.

const CUSTOMER_CODE_REGEX = /^[A-Z0-9][A-Z0-9\-/]{1,19}$/;
const CUSTOMER_CODE_MESSAGE = 'Card ID must be 2–20 characters: letters, numbers, dash or slash only.';

function normalizeCustomerCode(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value;
}

// Attach to any express-validator chain (body/param): normalizes, then checks.
function asCustomerCode(chain) {
  return chain
    .customSanitizer(normalizeCustomerCode)
    .matches(CUSTOMER_CODE_REGEX)
    .withMessage(CUSTOMER_CODE_MESSAGE);
}

module.exports = { CUSTOMER_CODE_REGEX, CUSTOMER_CODE_MESSAGE, normalizeCustomerCode, asCustomerCode };
