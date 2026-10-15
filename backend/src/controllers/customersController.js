const { validationResult } = require('express-validator');
const customerService = require('../services/customerService');

async function register(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array() });
  try {
    const customer = await customerService.register({
      fullName: req.body.fullName.trim(), phone: req.body.phone.trim().replace(/\s+/g, ''),
      customerCode: req.body.customerCode || undefined,
      community: req.body.community, savingsPlan: req.body.savingsPlan,
      smsNotificationsEnabled: req.body.smsNotificationsEnabled,
      registeredBy: req.user.id, ip: req.ip,
    });
    res.status(201).json(customer);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

// Admin-only (enforced in the route): fix a typo in a customer's name,
// phone, community or card ID after registration.
async function update(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array() });
  try {
    const b = req.body;
    const updated = await customerService.updateCustomer({
      customerCode: req.params.customerCode,
      fullName: b.fullName !== undefined ? b.fullName.trim() : undefined,
      phone: b.phone !== undefined ? b.phone.trim().replace(/\s+/g, '') : undefined,
      community: b.community !== undefined ? (b.community || '').trim() : undefined,
      newCustomerCode: b.newCustomerCode || undefined,
      changedBy: req.user.id, ip: req.ip,
    });
    res.json(updated);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

// Lets the registration form warn a worker before submitting, when a
// phone number is already on another customer's account. Phones are
// no longer unique (migration 012 — household members often share
// one), so this is a confirmation prompt, not a hard block.
async function findByPhone(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array() });
  try {
    const matches = await customerService.findByPhone(req.params.phone.trim().replace(/\s+/g, ''));
    res.json({ matches });
  } catch (err) { next(err); }
}

async function search(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array() });
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const results = await customerService.search({ query: req.query.q, limit, offset });
    res.json({ results, limit, offset });
  } catch (err) { next(err); }
}

async function getByCode(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Customer not found' }); // malformed code -> same as not-found, no format hints leaked
  try {
    res.json(await customerService.getByCode(req.params.customerCode));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

async function setSmsConsent(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array() });
  try {
    const result = await customerService.setSmsConsent({
      customerCode: req.params.customerCode, enabled: req.body.enabled, changedBy: req.user.id, ip: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

module.exports = { register, update, search, getByCode, setSmsConsent, findByPhone };
