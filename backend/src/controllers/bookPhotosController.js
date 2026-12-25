const { validationResult } = require('express-validator');
const bookPhotoService = require('../services/bookPhotoService');

function handle(fn) {
  return async (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array() });
    try {
      await fn(req, res);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      next(err);
    }
  };
}

const attach = handle(async (req, res) => {
  // The route's raw-body parser only fills req.body with a Buffer when the
  // request really was image/jpeg; anything else leaves it as {}.
  const result = await bookPhotoService.attachPhoto({ transactionCode: req.params.transactionCode, image: req.body, user: req.user, ip: req.ip });
  res.status(201).json(result);
});

const view = handle(async (req, res) => {
  const photo = await bookPhotoService.getPhoto({ transactionCode: req.params.transactionCode, user: req.user });
  // Customer records: never let a browser or proxy keep a copy around.
  res.set({ 'Content-Type': photo.content_type, 'Cache-Control': 'private, no-store' });
  res.send(photo.image);
});

const missingMine = handle(async (req, res) => {
  res.json({ missing: await bookPhotoService.listMissingForUser(req.user.id) });
});

const missingAll = handle(async (req, res) => {
  res.json(await bookPhotoService.listMissingForEveryone());
});

module.exports = { attach, view, missingMine, missingAll };
