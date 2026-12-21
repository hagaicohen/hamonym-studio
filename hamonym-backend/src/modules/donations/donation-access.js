// All queries use the donation alias d. Only server-authenticated checkout
// sets checkout_user_id. Historical links retain the original proof checks.
// A later failed attempt linked by email cannot grant another account
// access to a recurring instruction started during authenticated checkout.
// Bind positions are constants, never supplied by an HTTP request.
function ownerPredicate(user, proof) {
  return `(d.donor_user_id = ${user} AND EXISTS (
    SELECT 1 FROM users owner_account
    WHERE owner_account.id = d.donor_user_id
      AND owner_account.is_active AND owner_account.deleted_at IS NULL
      AND (
        d.checkout_user_id = owner_account.id
        OR (d.checkout_user_id IS NULL
          AND owner_account.donation_proof_version::text = ${proof}
          AND owner_account.email_verified_at IS NOT NULL
          AND LOWER(owner_account.donation_verified_email) = LOWER(owner_account.email)
          AND LOWER(d.donor_email) = LOWER(owner_account.email))
      )
  ) AND NOT EXISTS (
    SELECT 1 FROM donations linked
    WHERE linked.recurring_instruction_id = d.recurring_instruction_id
      AND linked.checkout_user_id IS NOT NULL
      AND linked.checkout_user_id <> d.donor_user_id
  ))`;
}

exports.ownList = ownerPredicate('$1', '$2');
exports.ownItem = ownerPredicate('$2', '$3');
