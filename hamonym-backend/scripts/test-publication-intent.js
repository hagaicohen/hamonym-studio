// In-memory PostgreSQL only. Install @electric-sql/pglite@0.3.14 in an isolated
// prefix and add its node_modules to NODE_PATH. No .env, providers or network.
process.argv.push('--embedded');
require('./test-organization-campaign-drafts-postgres.cjs');
