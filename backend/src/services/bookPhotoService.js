const { pool } = require('../db/pool');
const { logAudit } = require('../utils/audit');

const MAX_PHOTO_BYTES = 1024 * 1024; // keep in step with the table's CHECK and the route's body limit

function makeAppError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Every photo is re-encoded to JPEG by the app before upload (which also
// strips camera metadata such as GPS). Checking the real file signature
// here means the server never trusts the Content-Type header alone.
function looksLikeJpeg(buf) {
  return Buffer.isBuffer(buf) && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

// Only deposits and withdrawals are written in the customer's book, so
// only those are covered — never fees, corrections, or SMS charges.
async function findEntry(transactionCode) {
  const { rows } = await pool.query(
    `SELECT id, entry_type, performed_by FROM ledger_entries
      WHERE transaction_code = $1 AND status = 'completed' AND entry_type IN ('deposit', 'withdrawal')`,
    [transactionCode]
  );
  if (rows.length === 0) throw makeAppError(404, 'Transaction not found, or it does not need a book photo.');
  return rows[0];
}

// A worker can only attach/view photos for transactions they recorded;
// an admin can for any (e.g. when the book is brought to the office).
function assertCanAccess(entry, user) {
  if (user.role !== 'admin' && entry.performed_by !== user.id) {
    throw makeAppError(403, 'You can only use book photos for transactions you recorded.');
  }
}

async function attachPhoto({ transactionCode, image, user, ip }) {
  if (!looksLikeJpeg(image)) throw makeAppError(415, 'The photo must be a JPEG image.');
  if (image.length > MAX_PHOTO_BYTES) throw makeAppError(413, 'The photo is too large.');

  const entry = await findEntry(transactionCode);
  assertCanAccess(entry, user);

  try {
    await pool.query(
      `INSERT INTO book_photos (ledger_entry_id, image, size_bytes, taken_by) VALUES ($1, $2, $3, $4)`,
      [entry.id, image, image.length, user.id]
    );
  } catch (err) {
    if (err.code === '23505') throw makeAppError(409, 'This transaction already has a book photo.');
    throw err;
  }

  await logAudit(pool, {
    actorUserId: user.id, action: 'BOOK_PHOTO_ATTACHED', entityType: 'ledger_entry', entityId: entry.id,
    details: { transactionCode, bytes: image.length }, ip,
  });
  return { transactionCode, attached: true };
}

async function getPhoto({ transactionCode, user }) {
  const entry = await findEntry(transactionCode);
  assertCanAccess(entry, user);
  const { rows } = await pool.query(`SELECT image, content_type FROM book_photos WHERE ledger_entry_id = $1`, [entry.id]);
  if (rows.length === 0) throw makeAppError(404, 'No book photo has been added for this transaction yet.');
  return rows[0];
}

const MISSING_SELECT = `
  SELECT le.transaction_code, le.entry_type, le.signed_amount, le.created_at,
         c.full_name AS customer_name, c.customer_code, u.full_name AS worker_name, le.performed_by
    FROM ledger_entries le
    JOIN accounts a ON a.id = le.account_id
    JOIN customers c ON c.id = a.customer_id
    JOIN users u ON u.id = le.performed_by
   WHERE le.entry_type IN ('deposit', 'withdrawal') AND le.status = 'completed'
     AND le.created_at >= (SELECT effective_from FROM book_photo_policy)
     AND NOT EXISTS (SELECT 1 FROM book_photos bp WHERE bp.ledger_entry_id = le.id)`;

async function listMissingForUser(userId) {
  const { rows } = await pool.query(`${MISSING_SELECT} AND le.performed_by = $1 ORDER BY le.created_at DESC LIMIT 200`, [userId]);
  return rows;
}

async function listMissingForEveryone() {
  const { rows } = await pool.query(`${MISSING_SELECT} ORDER BY le.created_at DESC LIMIT 500`);
  // Grouped by worker id, not name — two workers can share a name.
  const byWorker = new Map();
  for (const r of rows) {
    const entry = byWorker.get(r.performed_by) || { workerName: r.worker_name, count: 0 };
    entry.count += 1;
    byWorker.set(r.performed_by, entry);
  }
  return { rows, summary: [...byWorker.values()].sort((a, b) => b.count - a.count) };
}

module.exports = { attachPhoto, getPhoto, listMissingForUser, listMissingForEveryone, MAX_PHOTO_BYTES };
