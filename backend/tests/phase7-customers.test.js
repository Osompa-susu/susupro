process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-not-for-production';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const request = require('supertest');
const app = require('../src/app');
const { pool, truncateAll, seedUser } = require('./testHelpers');

afterAll(() => pool.end());

async function loginAs(user) {
  const res = await request(app).post('/api/auth/login').send({ phone: user.phone, password: user.password });
  return res.body.token;
}

describe('Phase 7 — Customer Management', () => {
  let worker, token;

  beforeEach(async () => {
    await truncateAll();
    worker = await seedUser({ phone: '0240000201', role: 'worker' });
    token = await loginAs(worker);
  });

  test('full registration flow: validate -> create customer -> create account -> generate ID -> audit event', async () => {
    const res = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Ama Mensah', phone: '0209990001', community: 'Madina' });
    expect(res.status).toBe(201);
    expect(res.body.customer_code).toMatch(/^SUS-\d{6}$/);

    const audit = await pool.query(`SELECT * FROM audit_logs WHERE action = 'CUSTOMER_REGISTERED'`);
    expect(audit.rows.length).toBe(1);

    const account = await pool.query(`SELECT * FROM accounts WHERE customer_id = (SELECT id FROM customers WHERE customer_code = $1)`, [res.body.customer_code]);
    expect(account.rows.length).toBe(1);
  });

  test('two different customers are allowed to share a phone number (migration 012)', async () => {
    const first = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Ama Mensah', phone: '0209990002' });
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Household Member', phone: '0209990002' });
    expect(second.status).toBe(201);
    const count = await pool.query(`SELECT COUNT(*)::int AS n FROM customers WHERE phone = '0209990002'`);
    expect(count.rows[0].n).toBe(2);
  });

  test('by-phone lookup returns every customer on a shared number, oldest first', async () => {
    const first = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'First Registered', phone: '0209990010' });
    const second = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Second Registered', phone: '0209990010' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const res = await request(app).get('/api/customers/by-phone/0209990010').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.matches.map(m => m.full_name)).toEqual(['First Registered', 'Second Registered']);
  });

  test('by-phone lookup returns no matches for an unused number', async () => {
    const res = await request(app).get('/api/customers/by-phone/0209990099').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.matches).toEqual([]);
  });

  test('by-phone route is checked before the customerCode route', async () => {
    const res = await request(app).get('/api/customers/by-phone/0209990010').set('Authorization', `Bearer ${token}`);
    expect(res.status).not.toBe(400); // would 400 if matched against customerCodeValidator instead
  });

  test('a customer can be registered with the ID from their old card (normalized to uppercase)', async () => {
    const res = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Old Card Customer', phone: '0209990020', customerCode: 'os-1042' });
    expect(res.status).toBe(201);
    expect(res.body.customer_code).toBe('OS-1042');
    const found = await request(app).get('/api/customers/os-1042').set('Authorization', `Bearer ${token}`);
    expect(found.status).toBe(200);
    expect(found.body.customer.full_name).toBe('Old Card Customer');
  });

  test('a card ID already in use is rejected with 409', async () => {
    await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'First', phone: '0209990021', customerCode: 'OS-2001' });
    const dup = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Second', phone: '0209990022', customerCode: 'os-2001' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatch(/card ID/i);
  });

  test('leaving the card ID blank auto-generates one', async () => {
    const res = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'No Card', phone: '0209990023', customerCode: '' });
    expect(res.status).toBe(201);
    expect(res.body.customer_code).toMatch(/^SUS-\d{6}$/);
  });

  test('a malformed card ID is rejected', async () => {
    const res = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Bad Card', phone: '0209990024', customerCode: 'ab_#' });
    expect(res.status).toBe(400);
  });

  test('an admin can correct a customer name, phone and card ID; the change is audited', async () => {
    const admin = await seedUser({ phone: '0240000299', role: 'admin' });
    const adminToken = await loginAs(admin);
    await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Typo Name', phone: '0209990030', customerCode: 'OS-3000' });

    const res = await request(app).patch('/api/customers/OS-3000').set('Authorization', `Bearer ${adminToken}`)
      .send({ fullName: 'Correct Name', phone: '0209990031', newCustomerCode: 'os-3001' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ customer_code: 'OS-3001', full_name: 'Correct Name', phone: '0209990031' });

    const audit = await pool.query(`SELECT details FROM audit_logs WHERE action = 'CUSTOMER_UPDATED'`);
    expect(audit.rows.length).toBe(1);
    expect(audit.rows[0].details.before.fullName).toBe('Typo Name');
    expect(audit.rows[0].details.after.fullName).toBe('Correct Name');
  });

  test('editing a card ID to one already in use is rejected, and a worker cannot edit at all', async () => {
    const admin = await seedUser({ phone: '0240000298', role: 'admin' });
    const adminToken = await loginAs(admin);
    await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Customer A', phone: '0209990040', customerCode: 'OS-4000' });
    await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Customer B', phone: '0209990041', customerCode: 'OS-4001' });

    const clash = await request(app).patch('/api/customers/OS-4000').set('Authorization', `Bearer ${adminToken}`).send({ newCustomerCode: 'OS-4001' });
    expect(clash.status).toBe(409);

    const asWorker = await request(app).patch('/api/customers/OS-4000').set('Authorization', `Bearer ${token}`).send({ fullName: 'Hacked' });
    expect(asWorker.status).toBe(403);
  });

  test('customer IDs are unique under concurrent registration', async () => {
    const attempts = Array.from({ length: 8 }, (_, i) =>
      request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: `Concurrent ${i}`, phone: `021888${1000 + i}` })
    );
    const results = await Promise.all(attempts);
    const codes = results.map(r => r.body.customer_code);
    expect(new Set(codes).size).toBe(8);
  });

  test('invalid input is rejected before touching the database', async () => {
    const res = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'A', phone: '123' });
    expect(res.status).toBe(400);
    const count = await pool.query(`SELECT COUNT(*)::int AS n FROM customers`);
    expect(count.rows[0].n).toBe(0);
  });

  test('search by ID, phone, and name all work', async () => {
    const reg = await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Findable Person', phone: '0277001122' });
    const byId = await request(app).get(`/api/customers/search?q=${reg.body.customer_code}`).set('Authorization', `Bearer ${token}`);
    const byPhone = await request(app).get('/api/customers/search?q=0277001122').set('Authorization', `Bearer ${token}`);
    const byName = await request(app).get('/api/customers/search?q=Findable').set('Authorization', `Bearer ${token}`);
    expect(byId.body.results.length).toBe(1);
    expect(byPhone.body.results.length).toBe(1);
    expect(byName.body.results.length).toBe(1);
  });

  test('search results do not include full transaction history (thin projection)', async () => {
    await request(app).post('/api/customers').set('Authorization', `Bearer ${token}`).send({ fullName: 'Privacy Test', phone: '0277003344' });
    const res = await request(app).get('/api/customers/search?q=Privacy').set('Authorization', `Bearer ${token}`);
    expect(res.body.results[0]).not.toHaveProperty('history');
  });

  test('an unauthenticated request cannot register a customer', async () => {
    const res = await request(app).post('/api/customers').send({ fullName: 'Nope', phone: '0277009999' });
    expect(res.status).toBe(401);
  });

  test('a malformed customer code in the URL returns 404-equivalent, not a raw validation error', async () => {
    const res = await request(app).get('/api/customers/bad!code').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Customer not found'); // no format hint leaked
  });

  test('a well-formed card ID that does not exist is a plain 404', async () => {
    const res = await request(app).get('/api/customers/NOT-A-REAL-CODE').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});
