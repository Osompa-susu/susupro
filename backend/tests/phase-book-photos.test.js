process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-not-for-production';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const request = require('supertest');
const { randomUUID } = require('crypto');
const app = require('../src/app');
const { pool, truncateAll, seedUser } = require('./testHelpers');

afterAll(() => pool.end());

// Not a real picture — just bytes that start with the JPEG signature,
// which is all the server checks.
function fakeJpeg(size = 2000) {
  const buf = Buffer.alloc(size, 7);
  buf[0] = 0xff; buf[1] = 0xd8; buf[2] = 0xff; buf[3] = 0xe0;
  return buf;
}
async function loginAs(user) {
  const res = await request(app).post('/api/auth/login').send({ phone: user.phone, password: user.password });
  return res.body.token;
}
const auth = (t) => ({ Authorization: `Bearer ${t}` });

describe('Book photo proof for deposits and withdrawals', () => {
  let worker, otherWorker, admin, wToken, oToken, aToken, customerCode;

  async function deposit(token, amount = 100) {
    const res = await request(app).post('/api/transactions/deposit').set(auth(token)).send({ customerCode, amount, idempotencyKey: randomUUID() });
    return res.body.transaction.transaction_code;
  }
  const upload = (token, code, buf = fakeJpeg()) =>
    request(app).post(`/api/book-photos/${code}`).set(auth(token)).set('Content-Type', 'image/jpeg').send(buf);

  beforeEach(async () => {
    await truncateAll();
    await pool.query(`UPDATE book_photo_policy SET effective_from = '2000-01-01'`); // count everything in tests
    worker = await seedUser({ phone: '0240000501', role: 'worker' });
    otherWorker = await seedUser({ phone: '0240000502', role: 'worker' });
    admin = await seedUser({ phone: '0240000503', role: 'admin' });
    wToken = await loginAs(worker); oToken = await loginAs(otherWorker); aToken = await loginAs(admin);
    const reg = await request(app).post('/api/customers').set(auth(wToken)).send({ fullName: 'Book Photo Customer', phone: '0270000501' });
    customerCode = reg.body.customer_code;
  });

  test('a new deposit is listed as missing a photo, and disappears from the list once one is attached', async () => {
    const code = await deposit(wToken);
    const before = await request(app).get('/api/book-photos/missing/mine').set(auth(wToken));
    expect(before.status).toBe(200);
    expect(before.body.missing.map(m => m.transaction_code)).toEqual([code]);

    const up = await upload(wToken, code);
    expect(up.status).toBe(201);

    const after = await request(app).get('/api/book-photos/missing/mine').set(auth(wToken));
    expect(after.body.missing).toEqual([]);
  });

  test('the stored photo comes back byte for byte, with no-store caching', async () => {
    const code = await deposit(wToken);
    const original = fakeJpeg(5000);
    await upload(wToken, code, original);

    const res = await request(app).get(`/api/book-photos/${code}`).set(auth(wToken)).buffer(true).parse((r, cb) => {
      const chunks = []; r.on('data', c => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/jpeg/);
    expect(res.headers['cache-control']).toMatch(/no-store/);
    expect(Buffer.compare(res.body, original)).toBe(0);
  });

  test('a file that is not a JPEG is rejected, even if it claims to be one', async () => {
    const code = await deposit(wToken);
    const notJpeg = Buffer.from('this is a text file pretending to be a photo');
    const res = await upload(wToken, code, notJpeg);
    expect(res.status).toBe(415);
    const asPng = await request(app).post(`/api/book-photos/${code}`).set(auth(wToken)).set('Content-Type', 'image/png').send(fakeJpeg());
    expect(asPng.status).toBe(415);
  });

  test('a photo over 1 MB is rejected', async () => {
    const code = await deposit(wToken);
    const res = await upload(wToken, code, fakeJpeg(1024 * 1024 + 10));
    expect(res.status).toBe(413);
  });

  test('a transaction can only have one photo; a second upload gets 409', async () => {
    const code = await deposit(wToken);
    expect((await upload(wToken, code)).status).toBe(201);
    expect((await upload(wToken, code)).status).toBe(409);
  });

  test('a worker cannot attach or view photos for another worker\'s transaction, but an admin can', async () => {
    const code = await deposit(wToken);
    expect((await upload(oToken, code)).status).toBe(403);
    await upload(wToken, code);
    expect((await request(app).get(`/api/book-photos/${code}`).set(auth(oToken))).status).toBe(403);
    expect((await request(app).get(`/api/book-photos/${code}`).set(auth(aToken))).status).toBe(200);
  });

  test('an admin can attach a photo to a worker\'s transaction (book brought to the office)', async () => {
    const code = await deposit(wToken);
    expect((await upload(aToken, code)).status).toBe(201);
    const row = await pool.query(`SELECT taken_by FROM book_photos`);
    expect(row.rows[0].taken_by).toBe(admin.id);
  });

  test('an approved withdrawal needs a photo too, and the reminder goes to the person who recorded it', async () => {
    await deposit(wToken, 200);
    const reqRes = await request(app).post('/api/withdrawals/request').set(auth(wToken)).send({ customerCode, amount: 50 });
    expect(reqRes.status).toBe(201);

    // Still only a request — no money moved yet, so nothing to photograph.
    const pending = await request(app).get('/api/book-photos/missing/mine').set(auth(wToken));
    expect(pending.body.missing.filter(m => m.entry_type === 'withdrawal')).toEqual([]);

    const decide = await request(app).post(`/api/withdrawals/${reqRes.body.requestId}/decide`).set(auth(aToken)).send({ decision: 'approve' });
    expect(decide.status).toBe(200);

    const mine = await request(app).get('/api/book-photos/missing/mine').set(auth(wToken));
    expect(mine.body.missing.map(m => m.entry_type).sort()).toEqual(['deposit', 'withdrawal']);
    const adminMine = await request(app).get('/api/book-photos/missing/mine').set(auth(aToken));
    expect(adminMine.body.missing).toEqual([]); // the admin only approved it; the worker handled the book
  });

  test('fees and corrections never need a book photo', async () => {
    const code = await deposit(wToken, 100);
    await request(app).post('/api/transactions/corrections').set(auth(aToken)).send({ originalTransactionCode: code, correctedAmount: 90, reason: 'Counted wrong' });
    const types = (await request(app).get('/api/book-photos/missing/mine').set(auth(wToken))).body.missing.map(m => m.entry_type);
    expect(types).toEqual(['deposit']);
  });

  test('the admin overview lists everyone\'s missing photos with a per-worker count; workers cannot see it', async () => {
    await deposit(wToken); await deposit(wToken); await deposit(oToken);
    const res = await request(app).get('/api/book-photos/missing').set(auth(aToken));
    expect(res.status).toBe(200);
    expect(res.body.rows.length).toBe(3);
    expect(res.body.summary[0].count).toBe(2);
    expect((await request(app).get('/api/book-photos/missing').set(auth(wToken))).status).toBe(403);
  });

  test('transactions recorded before the feature started are never flagged', async () => {
    await deposit(wToken);
    await pool.query(`UPDATE book_photo_policy SET effective_from = now() + interval '1 hour'`);
    const res = await request(app).get('/api/book-photos/missing/mine').set(auth(wToken));
    expect(res.body.missing).toEqual([]);
  });

  test('the customer history shows whether each transaction has a photo', async () => {
    const withPhoto = await deposit(wToken);
    const without = await deposit(wToken);
    await upload(wToken, withPhoto);
    const res = await request(app).get(`/api/customers/${customerCode}`).set(auth(wToken));
    const byCode = Object.fromEntries(res.body.history.map(h => [h.transaction_code, h.has_book_photo]));
    expect(byCode[withPhoto]).toBe(true);
    expect(byCode[without]).toBe(false);
  });

  test('a photo can never be changed or deleted, even directly in the database', async () => {
    const code = await deposit(wToken);
    await upload(wToken, code);
    await expect(pool.query(`UPDATE book_photos SET size_bytes = 1`)).rejects.toThrow(/immutable/);
    await expect(pool.query(`DELETE FROM book_photos`)).rejects.toThrow(/immutable/);
  });

  test('unauthenticated requests are refused', async () => {
    expect((await request(app).get('/api/book-photos/missing/mine')).status).toBe(401);
    expect((await request(app).post('/api/book-photos/TXN-20260101-00000001').set('Content-Type', 'image/jpeg').send(fakeJpeg())).status).toBe(401);
  });
});
