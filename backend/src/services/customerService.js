const { pool } = require('../db/pool');
const { logAudit } = require('../utils/audit');

function makeAppError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function register({ fullName, phone, customerCode, community, savingsPlan, smsNotificationsEnabled, registeredBy, ip }) {
  try {
    // customerCode = the ID printed on the customer's old susu card. When
    // blank we pass NULL through COALESCE-style branching so the column's
    // DEFAULT (auto-generated SUS-000123) applies.
    const hasCode = !!customerCode;
    const custRes = await pool.query(
      hasCode
        ? `INSERT INTO customers (customer_code, full_name, phone, community, savings_plan, sms_notifications_enabled, registered_by)
           VALUES ($7, $1, $2, $3, $4, $5, $6) RETURNING id, customer_code`
        : `INSERT INTO customers (full_name, phone, community, savings_plan, sms_notifications_enabled, registered_by)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, customer_code`,
      [fullName, phone, community || null, savingsPlan || 'standard', !!smsNotificationsEnabled, registeredBy, ...(hasCode ? [customerCode] : [])]
    );
    const customer = custRes.rows[0];
    // A customer never exists without an account — both inserts
    // happen back-to-back; if the second fails, the pg driver's
    // implicit per-statement behavior still leaves us with an orphan
    // customer, which is exactly why Phase 8+ wraps every FINANCIAL
    // operation in withTransaction(). Registration itself is wrapped
    // too, for the same reason.
    await pool.query(`INSERT INTO accounts (customer_id) VALUES ($1)`, [customer.id]);
    await logAudit(pool, { actorUserId: registeredBy, action: 'CUSTOMER_REGISTERED', entityType: 'customer', entityId: customer.id, details: { customerCode: customer.customer_code }, ip });
    return customer;
  } catch (err) {
    // Phones are no longer unique (migration 012), so the only unique
    // column that can collide here is the card ID.
    if (err.code === '23505') throw makeAppError(409, 'That card ID is already used by another customer.');
    throw err;
  }
}

// Admin correction of details typed wrong at registration. Only fields
// actually supplied are changed; the old and new values are written to the
// audit log. The card ID can be corrected too — money history is linked by
// the customer's internal id, not the printed code, so nothing is orphaned.
async function updateCustomer({ customerCode, fullName, phone, community, newCustomerCode, changedBy, ip }) {
  const sets = [];
  const values = [];
  const add = (column, value) => { values.push(value); sets.push(`${column} = $${values.length}`); };
  if (fullName !== undefined) add('full_name', fullName);
  if (phone !== undefined) add('phone', phone);
  if (community !== undefined) add('community', community || null);
  if (newCustomerCode) add('customer_code', newCustomerCode);
  if (sets.length === 0) throw makeAppError(400, 'Nothing to update.');

  const existing = await pool.query(
    `SELECT id, customer_code, full_name, phone, community FROM customers WHERE customer_code = $1`,
    [customerCode]
  );
  if (existing.rows.length === 0) throw makeAppError(404, 'Customer not found');
  const before = existing.rows[0];

  values.push(before.id);
  let updated;
  try {
    const res = await pool.query(
      `UPDATE customers SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}
       RETURNING customer_code, full_name, phone, community`,
      values
    );
    updated = res.rows[0];
  } catch (err) {
    if (err.code === '23505') throw makeAppError(409, 'That card ID is already used by another customer.');
    throw err;
  }

  await logAudit(pool, {
    actorUserId: changedBy, action: 'CUSTOMER_UPDATED', entityType: 'customer', entityId: before.id,
    details: {
      before: { customerCode: before.customer_code, fullName: before.full_name, phone: before.phone, community: before.community },
      after: { customerCode: updated.customer_code, fullName: updated.full_name, phone: updated.phone, community: updated.community },
    },
    ip,
  });
  return updated;
}

// Used by the registration form to warn a worker BEFORE they submit,
// when a phone number is already on another customer's account —
// phones are no longer unique (migration 012, household members often
// share one), so this is a confirmation prompt, not a hard block.
async function findByPhone(phone) {
  const { rows } = await pool.query(
    `SELECT customer_code, full_name, status FROM customers WHERE phone = $1 ORDER BY created_at ASC`,
    [phone]
  );
  return rows;
}

async function search({ query, limit = 20, offset = 0 }) {
  const { rows } = await pool.query(
    `SELECT c.customer_code, c.full_name, c.phone, c.status, COALESCE(ab.balance, 0) AS balance
       FROM customers c
       JOIN accounts a ON a.customer_id = c.id
       LEFT JOIN account_balances ab ON ab.account_id = a.id
      WHERE c.customer_code ILIKE $1 OR c.phone ILIKE $1 OR c.full_name ILIKE $1
      ORDER BY c.created_at DESC LIMIT $2 OFFSET $3`,
    [`%${query}%`, limit, offset]
  );
  return rows;
}

async function getByCode(customerCode) {
  const { rows: custRows } = await pool.query(
    `SELECT c.*, a.id AS account_id, COALESCE(ab.balance, 0) AS balance
       FROM customers c JOIN accounts a ON a.customer_id = c.id
       LEFT JOIN account_balances ab ON ab.account_id = a.id
      WHERE c.customer_code = $1`,
    [customerCode]
  );
  if (custRows.length === 0) throw makeAppError(404, 'Customer not found');
  const customer = custRows[0];

  const { rows: history } = await pool.query(
    `SELECT le.transaction_code, le.entry_type, le.signed_amount, le.status, le.created_at, u.full_name AS worker_name,
            le.performed_by,
            EXISTS (SELECT 1 FROM book_photos bp WHERE bp.ledger_entry_id = le.id) AS has_book_photo
       FROM ledger_entries le JOIN users u ON u.id = le.performed_by
      WHERE le.account_id = $1
      ORDER BY le.created_at DESC LIMIT 100`,
    [customer.account_id]
  );
  return { customer, history };
}

async function setSmsConsent({ customerCode, enabled, changedBy, ip }) {
  const { rows } = await pool.query(
    `UPDATE customers SET sms_notifications_enabled = $1, updated_at = now() WHERE customer_code = $2 RETURNING id, customer_code, sms_notifications_enabled`,
    [enabled, customerCode]
  );
  if (rows.length === 0) throw makeAppError(404, 'Customer not found');
  await logAudit(pool, {
    actorUserId: changedBy, action: 'SMS_CONSENT_CHANGED', entityType: 'customer', entityId: rows[0].id,
    details: { customerCode, enabled }, ip,
  });
  return rows[0];
}

module.exports = { register, updateCustomer, search, getByCode, setSmsConsent, findByPhone };
