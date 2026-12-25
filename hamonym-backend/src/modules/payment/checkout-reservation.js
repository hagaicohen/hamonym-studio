'use strict';

// The existing unique (entity_id, client_submission_key) index arbitrates
// concurrent deliveries. Only the winning insert can reach LowProfile/Create.
async function reserve(db, insert) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const id = await insert(client);
    await client.query('COMMIT');
    return id;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505' && err.constraint === 'uq_donations_entity_client_submission_key') {
      throw Object.assign(new Error('Duplicate checkout submission'), {code:'CHECKOUT_REPLAY'});
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {reserve};
