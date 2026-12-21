"""Exercise the server predicates in isolation. No PostgreSQL or payment connection."""
import json
import re
import sqlite3
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
queries = json.loads(subprocess.check_output(
    ["node", "-e", "console.log(JSON.stringify(require('./src/modules/donations/donation-access')))"],
    cwd=root,
))


def sql(query):
    # Only adapt PostgreSQL parameter notation and UUID-to-text casts.
    return re.sub(r'\$(\d+)', r'?\1', query.replace('::text', ''))


db = sqlite3.connect(':memory:')
db.executescript("""
CREATE TABLE users(id,email,email_verified_at,donation_verified_email,donation_proof_version,is_active,deleted_at);
INSERT INTO users VALUES
 (1,'a',NULL,NULL,NULL,1,NULL),
 (2,'b',1,'b','ok',1,NULL),
 (3,'c',1,'c','old',0,NULL),
 (4,'d',1,'d','old',1,1);
CREATE TABLE donations(id INTEGER PRIMARY KEY,donor_user_id,checkout_user_id,donor_email,recurring_instruction_id,status);
INSERT INTO donations VALUES
 (11,1,1,'b',55,'paid'),
 (12,2,NULL,'b',55,'failed'),
 (13,2,NULL,'b',NULL,'paid'),
 (14,1,NULL,'a',NULL,'paid'),
 (15,3,3,'c',NULL,'paid'),
 (16,4,4,'d',NULL,'paid'),
 (17,NULL,NULL,'a',NULL,'paid'),
 (18,1,1,'a',NULL,'paid'),
 (19,2,NULL,'z',NULL,'paid');
""")

# The signed-in owner of instruction 55 differs from the address on the
# failed attempt. Only the original account may see and manage it.
service = (root / 'src/modules/donations/donations.service.js').read_text(encoding='utf8')
start = service.index('WITH checkout_owner AS')
owner = service[start:service.index('INSERT INTO donations', start)]
for instruction, expected in [(55, 1), (56, None)]:
    actual = db.execute(sql(owner + 'SELECT (SELECT checkout_user_id FROM checkout_owner)'),
                        [None] * 6 + [instruction]).fetchone()[0]
    assert actual == expected

cases = [
    (1, None, [11, 18]), (2, 'ok', [13]), (2, None, []), (2, 'expired', []),
    (3, 'old', []), (4, 'old', []), (None, None, []),
]
for uid, proof, expected in cases:
    rows = db.execute('SELECT id FROM donations d WHERE ' + sql(queries['ownList']) + ' ORDER BY id',
                      (uid, proof))
    assert [row[0] for row in rows] == expected, uid
    for donation in range(11, 20):
        row = db.execute('SELECT id FROM donations d WHERE id=?1 AND ' + sql(queries['ownItem']),
                         (donation, uid, proof)).fetchone()
        assert bool(row) == (donation in expected), (uid, donation)

print('72 isolated donation ownership checks passed')
