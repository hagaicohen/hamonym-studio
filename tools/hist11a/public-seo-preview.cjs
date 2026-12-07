'use strict';

const express = require('express');
const path = require('node:path');
const { createPublicWeb } = require('../../hamonym-backend/src/modules/social-meta/public-web');
const { createPortalSource } = require('../../hamonym-backend/src/modules/social-meta/portal-source');

const app = express();
const root = path.resolve(__dirname, '../../dist/hamonym-app/browser');
const portal = createPortalSource(path.join(__dirname, 'local'));
const origin = 'http://127.0.0.1:4212';

// The preview uses the locally approved archive and portal release only.
const active = { campaigns: async () => [], campaign: async () => null };
app.use(createPublicWeb({ root, origin, portal, active, preview: true }));
app.listen(4212, '127.0.0.1', () => process.stdout.write('SEO HTTP review: ' + origin + '\n'));
