const express = require('express');
const db = require('../../db/db');
const requireAuth = require('../../middleware/require-auth');
const terms = require('./review-terms.json');

const router = express.Router();
const enabled = () => process.env.HAMONYM_LEGAL_LOCAL_REVIEW === '1' && process.env.NODE_ENV !== 'production';

async function ensureVersion() {
  await db.query(
    'INSERT INTO legal_terms_versions (version, terms_text) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING',
    [terms.version, terms.text]
  );
  const { rows } = await db.query('SELECT terms_text FROM legal_terms_versions WHERE version = $1', [terms.version]);
  if (rows[0]?.terms_text !== terms.text) throw new Error('Legal terms version content mismatch');
}

async function hasAccepted(userId) {
  const result = await db.query(
    'SELECT 1 FROM legal_terms_acceptances WHERE version IN ($1, $3) AND user_id = $2',
    [terms.version, userId, '1.0-review']
  );
  return result.rowCount > 0;
}

router.use((req, res, next) => enabled() ? next() : res.sendStatus(404));
router.use(requireAuth);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.user.impersonatedBy) return res.sendStatus(403);
  next();
});

router.get('/terms', async (req, res) => {
  res.json({ version: terms.version, accepted: await hasAccepted(req.user.id) });
});

router.post('/terms', async (req, res) => {
  if (req.body?.version !== terms.version || req.body?.accepted !== true) return res.sendStatus(400);
  await ensureVersion();
  await db.query(
    'INSERT INTO legal_terms_acceptances (version, user_id) VALUES ($1, $2) ON CONFLICT (version, user_id) DO NOTHING',
    [terms.version, req.user.id]
  );
  res.json({ version: terms.version, accepted: true });
});

module.exports = { router, enabled, ensureVersion, hasAccepted, version: terms.version };
