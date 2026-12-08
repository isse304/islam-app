/**
 * Print Firebase claims (and Mongo subscription, if available) for one email.
 *
 *   node scripts/inspect-premium-user.js user@example.com
 */

import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const admin = require('firebase-admin');
const dotenv = require('../server/node_modules/dotenv');

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const REVOKED_KEY_ID = '71d42697487a80f0de5e7a7615bb2f2305465423';

const email = process.argv[2];
if (!email || !email.includes('@')) {
  console.error('Usage: node scripts/inspect-premium-user.js <email>');
  process.exit(1);
}

for (const envFile of [join(ROOT, '.env'), join(ROOT, 'server', '.env')]) {
  if (existsSync(envFile)) dotenv.config({ path: envFile });
}

function loadServiceAccount() {
  if (process.env.FIREBASE_CONFIG) {
    try {
      return { source: '.env FIREBASE_CONFIG', key: JSON.parse(process.env.FIREBASE_CONFIG) };
    } catch (err) {
      console.warn(`Warning: FIREBASE_CONFIG in .env is not valid JSON (${err.message}). Falling back to key file.`);
    }
  }
  const candidates = [
    'nuraai-firebase-adminsdk-fbsvc-c28d82a97c.json',
    'serviceAccountKey.json'
  ].map((name) => join(ROOT, 'server', name));
  for (const file of candidates) {
    if (existsSync(file)) {
      return { source: file.replace(ROOT, '.'), key: JSON.parse(readFileSync(file, 'utf8')) };
    }
  }
  console.error('No Firebase credentials found.');
  process.exit(1);
}

async function main() {
  const { source, key } = loadServiceAccount();
  if (key.private_key_id === REVOKED_KEY_ID) {
    console.error('Refusing to run: leaked key.');
    process.exit(1);
  }
  console.log(`Credentials: ${source} (project ${key.project_id})`);
  admin.initializeApp({ credential: admin.credential.cert(key) });

  const user = await admin.auth().getUserByEmail(email);
  const claims = user.customClaims || {};
  const end = typeof claims.subscriptionEnd === 'number' ? claims.subscriptionEnd : null;
  const now = Math.floor(Date.now() / 1000);
  const stillValid = claims.premium === true && (end === null || now <= end + 86400);

  console.log('\nFirebase user');
  console.log(`  email: ${user.email}`);
  console.log(`  uid:   ${user.uid}`);
  console.log(`  created: ${user.metadata.creationTime}`);
  console.log(`  last sign-in: ${user.metadata.lastSignInTime}`);
  console.log('\nCustom claims');
  console.log(JSON.stringify(claims, null, 2));
  if (end) {
    console.log(`  subscriptionEnd: ${new Date(end * 1000).toISOString()} (${end <= now ? 'in the past' : 'in the future'})`);
  }
  console.log(`  app would grant premium: ${stillValid}`);

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.log('\nMongoDB: MONGODB_URI not set, skipped.');
    return;
  }
  const mongoose = require('../server/node_modules/mongoose');
  await mongoose.connect(uri);
  const subSchema = new mongoose.Schema({}, { strict: false, collection: 'usersubscriptions' });
  const Subscription = mongoose.models.InspectSub || mongoose.model('InspectSub', subSchema);
  const doc = await Subscription.findOne({ userId: user.uid }).lean();
  console.log('\nMongoDB UserSubscription');
  console.log(doc ? JSON.stringify(doc, null, 2) : '  no record');

  const usageSchema = new mongoose.Schema({}, { strict: false, collection: 'userusages' });
  const Usage = mongoose.models.InspectUsage || mongoose.model('InspectUsage', usageSchema);
  const usage = await Usage.findOne({ userId: user.uid }).lean();
  console.log('\nMongoDB UserUsage');
  console.log(usage ? JSON.stringify(usage, null, 2) : '  no record');
  await mongoose.connection.close();
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
