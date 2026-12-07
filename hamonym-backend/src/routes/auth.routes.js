const { enabled: sandboxEnabled, permitted: permittedSandboxEmail, issueSandboxCookie } = require('../middleware/sandbox-access');
const { safeErrorMeta } = require('../middleware/safe-log');

const {
  OAuth2Client
} = require(
  'google-auth-library'
);

const googleClient =
  new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID
  );

const express =
  require('express');

const bcrypt =
  require('bcrypt');

const jwt =
  require('jsonwebtoken');

const crypto =
  require('crypto');

const pool =
  require('../db/db');

const requireAuth =
  require('../middleware/require-auth');

const router =
  express.Router();

/* REGISTER */

router.post(
  '/register',
  async (req, res) => {

    try {

      const {
        email,
        password,
        full_name
      } = req.body;

      if (!email || !password) {

        return res.status(400).json({
          error: 'Missing fields'
        });

      }

      const existingUser =
        await pool.query(

          `
          SELECT id
          FROM users
          WHERE LOWER(email) = LOWER($1)
          `,

          [email]

        );

      if (
        existingUser.rows.length > 0
      ) {

        return res.status(409).json({
          error: 'Email already exists'
        });

      }

      const passwordHash =
        await bcrypt.hash(
          password,
          10
        );

      const result =
        await pool.query(

          `
          INSERT INTO users (

            role_id,
            email,
            password_hash,
            full_name

          )

          VALUES (
            $1,
            $2,
            $3,
            $4
          )

          RETURNING
            id,
            email,
            full_name
          `,

          [
            1,
            email,
            passwordHash,
            full_name || null
          ]

        );

      const user =
        result.rows[0];

      const token =
        jwt.sign(

          {
            userId: user.id
          },

          process.env.JWT_SECRET,

          {
            expiresIn: '7d'
          }

        );

      res.json({
        token,
        user,
        hasEntities: false
      });

    } catch (err) {

      console.error('[auth] request failed', safeErrorMeta(err));

      res.status(500).json({
        error: 'Register failed'
      });

    }

  }
);

/* LOGIN */

router.post(
  '/login',
  async (req, res) => {

    try {

      const __loginT0 = Date.now();
      const __mark = (label) => console.log(`[LOGIN TIMING] ${label}: ${Date.now() - __loginT0}ms (total so far)`);
      console.log('[LOGIN TIMING] === request start ===');

      const {
        email,
        password
      } = req.body;

      const result =
        await pool.query(

          `
          SELECT *
          FROM users
          WHERE LOWER(email) = LOWER($1)
          LIMIT 1
          `,

          [email]

        );
      __mark('1) SELECT user');

      if (
        result.rows.length === 0
      ) {

        return res.status(401).json({
          error: 'Invalid credentials'
        });

      }

      const user =
        result.rows[0];

      if (sandboxEnabled() && !permittedSandboxEmail(user.email)) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const validPassword =
        await bcrypt.compare(
          password,
          user.password_hash
        );
      __mark('2) bcrypt.compare');

      if (!validPassword) {

        return res.status(401).json({
          error: 'Invalid credentials'
        });

      }

      if (user.deleted_at) {

        return res.status(403).json({
          error: 'Account not found'
        });

      }

      if (!user.is_active) {

        return res.status(403).json({
          error: 'Account disabled'
        });

      }

      // These three are independent of each other — run them together
      // instead of paying a separate network round trip for each in turn.
      const __sub = (label, promise) => {
        const t0 = Date.now();
        return promise.then((r) => { console.log(`[LOGIN TIMING]   - ${label}: ${Date.now() - t0}ms`); return r; });
      };
      const [, , entities] = await Promise.all([
        __sub('update last_login_at', pool.query(
          `UPDATE users SET last_login_at = NOW() WHERE id = $1`,
          [user.id]
        )),
        // Catches donations made as a guest with this email since the last login.
        __sub('link guest donations', pool.query(
          `UPDATE donations
           SET donor_user_id = $1
           WHERE LOWER(donor_email) = LOWER($2) AND donor_user_id IS NULL
             AND EXISTS(SELECT 1 FROM users u WHERE u.id=$1 AND u.email_verified_at IS NOT NULL AND LOWER(u.donation_verified_email)=LOWER(u.email))`,
          [user.id, user.email]
        )),
        __sub('check user_entities', pool.query(
          `SELECT 1 FROM user_entities WHERE user_id = $1 LIMIT 1`,
          [user.id]
        )),
      ]);
      __mark('3) Promise.all(update last_login, link donations, check entities)');

      const hasEntities =
        entities.rows.length > 0;

      const token =
        jwt.sign(

          {
            userId: user.id,
            roleId: user.role_id,
            isSuperAdmin: user.is_super_admin,
            platformPermissions: user.platform_permissions || [],
            donationProofVersion: user.email_verified_at && user.donation_verified_email?.toLowerCase() === user.email.toLowerCase()
              ? user.donation_proof_version : null
          },

          process.env.JWT_SECRET,

          {
            expiresIn: '7d'
          }

        );
      __mark('4) jwt.sign');
      console.log('[LOGIN TIMING] === request end, total:', Date.now() - __loginT0, 'ms ===');
      issueSandboxCookie(res, token);

      res.json({

        token,

        user: {

          id:
            user.id,

          email:
            user.email,

          full_name:
            user.full_name,

          role_id:
            user.role_id,

          picture:
            user.picture ?? null,

          is_super_admin:
            user.is_super_admin,

          platform_permissions:
            user.platform_permissions || []

        },

        hasEntities

      });

    } catch (err) {

      console.error('[auth] request failed', safeErrorMeta(err));

      res.status(500).json({
        error: 'Login failed'
      });

    }

  }
);

/* RESET PASSWORD (consumes a link generated by a platform admin) */

router.post(
  '/reset-password',
  async (req, res) => {

    try {

      const { token, newPassword } = req.body;

      if (!token || !newPassword || newPassword.length < 8) {
        return res.status(400).json({ error: 'Invalid request' });
      }

      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

      const result = await pool.query(
        `SELECT id FROM users
         WHERE password_reset_token = $1
         AND password_reset_expires_at > NOW()
         AND deleted_at IS NULL
         LIMIT 1`,
        [tokenHash]
      );

      if (!result.rows.length) {
        return res.status(400).json({ error: 'Invalid or expired token' });
      }

      const passwordHash = await bcrypt.hash(newPassword, 10);

      await pool.query(
        `UPDATE users
         SET password_hash = $1, password_reset_token = NULL, password_reset_expires_at = NULL, updated_at = NOW()
         WHERE id = $2`,
        [passwordHash, result.rows[0].id]
      );

      res.json({ success: true });

    } catch (err) {

      console.error('[auth] request failed', safeErrorMeta(err));

      res.status(500).json({
        error: 'Reset failed'
      });

    }

  }
);

/* Refresh a profile picture missing from an existing browser session. */
router.get('/me/picture', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT picture FROM users WHERE id = $1 AND is_active AND deleted_at IS NULL',
      [req.user.id]
    );
    if (!rows.length) return res.sendStatus(404);
    res.set('Cache-Control', 'no-store').json({ picture: rows[0].picture ?? null });
  } catch (err) {
    console.error('[auth] request failed', safeErrorMeta(err));
    res.sendStatus(500);
  }
});

/* UPDATE MY PROFILE (full name) */
router.patch('/me', requireAuth, async (req, res) => {
  try {
    const fullName = (req.body.full_name || '').trim();
    if (!fullName) {
      return res.status(400).json({ error: 'שם מלא נדרש' });
    }

    const result = await pool.query(
      `UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2
       RETURNING id, email, full_name, role_id, picture, is_super_admin, platform_permissions`,
      [fullName, req.user.id]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: 'משתמש לא נמצא' });
    }

    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('[auth] request failed', safeErrorMeta(err));
    res.status(500).json({ error: 'שגיאה בעדכון הפרופיל' });
  }
});

/* CHANGE MY PASSWORD — the JWT bearer token is already proof of identity
   (same trust level as every other self-service action in this app), so
   this doesn't re-ask for the current password. */
router.post('/me/change-password', requireAuth, async (req, res) => {
  try {
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'הסיסמה החדשה חייבת להכיל לפחות 8 תווים' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const result = await pool.query(
      `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
      [passwordHash, req.user.id]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: 'משתמש לא נמצא' });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[auth] request failed', safeErrorMeta(err));
    res.status(500).json({ error: 'שגיאה בעדכון הסיסמה' });
  }
});

/* GOOGLE LOGIN */

router.post(
  '/google',
  async (req, res) => {

    try {

      const {
        credential
      } = req.body;

      if (!credential) {

        return res.status(400).json({
          error: 'Missing credential'
        });

      }

      const audience = process.env.GOOGLE_CLIENT_ID;
      if (!audience) return res.status(503).json({ error: 'Google login unavailable' });
      let ticket;
      try {
        ticket = await googleClient.verifyIdToken({ idToken: credential, audience });
      } catch {
        return res.status(401).json({ error: 'Invalid Google credential' });
      }

      const payload =
        ticket.getPayload();

      if (payload.email_verified !== true) return res.status(403).json({ error: 'Email ownership not verified' });

      const email =
        payload.email;

      if (sandboxEnabled() && !permittedSandboxEmail(email)) {
        return res.status(403).json({ error: 'Account is not allowed in sandbox' });
      }

      const fullName =
        payload.name;

      const googleId =
        payload.sub;

      const picture =
        typeof payload.picture === 'string' && /^https:\/\//i.test(payload.picture.trim())
          ? payload.picture.trim()
          : null;

      let userResult =
        await pool.query(

          `
          SELECT *
          FROM users
          WHERE LOWER(email) = LOWER($1)
          LIMIT 1
          `,

          [email]

        );

      let user =
        userResult.rows[0];

      if (sandboxEnabled()) {
        const domain = email.toLowerCase().split('@').pop();
        const googleManagesEmail = domain === 'gmail.com' || payload.hd?.toLowerCase() === domain;
        if (!user || (user.google_id ? user.google_id !== googleId : !googleManagesEmail)) {
          return res.status(403).json({ error: 'Account is not allowed in sandbox' });
        }
      }

      /* CREATE USER */

      if (!user) {

        const createdUser =
          await pool.query(

            `
            INSERT INTO users (

              role_id,
              email,
              full_name,
              google_id,
              picture

            )

            VALUES (
              $1,
              $2,
              $3,
              $4,
              $5
            )

            RETURNING *
            `,

            [
              1,
              email,
              fullName,
              googleId,
              picture
            ]

          );

        user =
          createdUser.rows[0];

      }

      if (user.deleted_at) {

        return res.status(403).json({
          error: 'Account not found'
        });

      }

      if (!user.is_active) {

        return res.status(403).json({
          error: 'Account disabled'
        });

      }

      const donorProof = await pool.query('UPDATE users SET email_verified=true, email_verified_at=COALESCE(email_verified_at,NOW()), donation_verified_email=email, donation_proof_version=gen_random_uuid() WHERE id=$1 RETURNING donation_proof_version', [user.id]);
      await pool.query(`UPDATE donations SET donor_user_id=$1 WHERE donor_user_id IS NULL AND LOWER(donor_email)=LOWER($2)`, [user.id, user.email]);

      /* UPDATE LAST LOGIN + sync picture, and CHECK ENTITIES — independent, run together */

      const [profile, entities] = await Promise.all([
        pool.query(
          `UPDATE users
           SET last_login_at = NOW(),
               picture = CASE WHEN NULLIF(BTRIM(picture), '') IS NULL THEN $2 ELSE picture END
           WHERE id = $1
           RETURNING picture`,
          [user.id, picture]
        ),
        pool.query(
          `SELECT 1 FROM user_entities WHERE user_id = $1 LIMIT 1`,
          [user.id]
        ),
      ]);

      const hasEntities =
        entities.rows.length > 0;

      /* CREATE JWT */

      const token =
        jwt.sign(

          {

            userId:
              user.id,

            roleId:
              user.role_id,

            isSuperAdmin:
              user.is_super_admin,

            donationProofVersion: donorProof.rows[0].donation_proof_version,

            platformPermissions:
              user.platform_permissions || []

          },

          process.env.JWT_SECRET,

          {

            expiresIn:
              '7d'

          }

        );

      issueSandboxCookie(res, token);
      res.json({

        token,

        user: {

          id:
            user.id,

          email:
            user.email,

          full_name:
            user.full_name,

          role_id:
            user.role_id,

          picture:
            profile.rows[0].picture ?? null,

          is_super_admin:
            user.is_super_admin,

          platform_permissions:
            user.platform_permissions || []

        },

        hasEntities

      });

    } catch (err) {

      console.error('[auth] request failed', safeErrorMeta(err));

      res.status(500).json({
        error: 'Google login failed'
      });

    }

  }
);

router.get('/me/donation-verification', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT email, (email_verified_at IS NOT NULL AND LOWER(donation_verified_email) = LOWER(email)
      AND donation_proof_version::text = $2) AS verified
     FROM users WHERE id = $1 AND is_active AND deleted_at IS NULL`,
    [req.user.id, req.user.donationProofVersion]
  );
  if (!rows[0]) return res.sendStatus(401);
  res.set('Cache-Control', 'no-store').json({ email: rows[0].email, verified: rows[0].verified === true });
});

router.post('/me/donation-verification', requireAuth, async (req,res) => {
  try { await require('../modules/donations/donor-ownership.service').requestVerification(req.user.id, req.body?.lang); res.json({ sent:true }); }
  catch(error) { res.status(error.status || 503).json({ error: error.status===429 ? 'Please wait before requesting another email' : 'Email delivery unavailable' }); }
});
router.post('/me/verify-donations', requireAuth, async (req,res) => {
  try {
    const result = await require('../modules/donations/donor-ownership.service').verify(req.user.id,req.body.token);
    // Preserve the existing claims and expiry; refresh only donor-access authorization.
    const token = jwt.sign({ ...req.authClaims, donationProofVersion: result.donationProofVersion }, process.env.JWT_SECRET);
    res.json({ verified: true, token });
  }
  catch(error) { res.status(error.status || 503).json({ error: 'Invalid or expired verification link' }); }
});

module.exports =
  router;