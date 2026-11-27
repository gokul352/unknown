'use strict';

const { updateCredentials, invalidateAllSessions } = require('../lib/storage');

const [, , username, password] = process.argv;

if (!username || !password) {
  console.error('Usage: node scripts/set-admin.js <username> <password>');
  process.exit(1);
}

try {
  const updated = updateCredentials(username, password);
  invalidateAllSessions();
  console.log(`Admin credentials updated successfully for username "${updated.username}".`);
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
