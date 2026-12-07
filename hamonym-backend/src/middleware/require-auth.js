const { safeErrorMeta } = require('./safe-log');
const db = require('../db/db');
const jwt =
  require('jsonwebtoken');

module.exports =
  async (req, res, next) => {

    try {

      const authHeader =
        req.headers.authorization;

      if (!authHeader) {

        return res.status(401).json({
          error: 'Unauthorized'
        });

      }

      const token =
        authHeader.split(' ')[1];

      if (!token) {

        return res.status(401).json({
          error: 'Unauthorized'
        });

      }

      const decoded =
        jwt.verify(

          token,

          process.env.JWT_SECRET

        );

      const { rows } = await db.query(
        'SELECT email, role_id, is_super_admin, platform_permissions FROM users WHERE id = $1 AND is_active AND deleted_at IS NULL',
        [decoded.userId]
      );
      const account = rows[0];
      if (!account) return res.status(401).json({ error: 'Unauthorized' });

      if (decoded.impersonatedBy) {
        const actor = await db.query(
          'SELECT 1 FROM users WHERE id = $1 AND is_active AND deleted_at IS NULL AND is_super_admin',
          [decoded.impersonatedBy]
        );
        if (!actor.rows.length) return res.status(401).json({ error: 'Unauthorized' });
      }

      req.authClaims = decoded;
      req.authEmail = account.email;
      req.user = {
        email: account.email,
        donationProofVersion: decoded.donationProofVersion || null,

        id:
          decoded.userId,

        roleId:
          account.role_id,

        isSuperAdmin:
          !decoded.impersonatedBy && !!account.is_super_admin,

        platformPermissions:
          !decoded.impersonatedBy && Array.isArray(account.platform_permissions) ? account.platform_permissions : [],

        impersonatedBy:
          decoded.impersonatedBy || null,

        impersonatorName:
          decoded.impersonatorName || null

      };

      next();

    } catch (err) {

      console.error('[auth] verification failed', safeErrorMeta(err));

      return res.status(401).json({
        error: 'Unauthorized'
      });

    }

  };