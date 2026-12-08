/**
 * Grant complimentary premium access by email.
 *
 * A paid subscriber is written in three places by the Stripe webhook: Firebase
 * custom claims, MongoDB UserSubscription, and MongoDB UserUsage. This script
 * does the same for a manual grant so tafsir chat, /subscription/status, and
 * the profile endpoint all agree.
 *
 * Manual grants are uncapped until subscriptionEnd. Paid subscribers keep the
 * Stripe daily AI limit.
 *
 * Usage:
 *   node scripts/grant-premium.js user@example.com
 *   node scripts/grant-premium.js user@example.com 30
 *   node scripts/grant-premium.js user@example.com 90
 *   node scripts/grant-premium.js user@example.com --sync
 *   node scripts/grant-premium.js --audit
 *   node scripts/grant-premium.js --audit --fix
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
const MANUAL_CUSTOMER_PREFIX = 'manual_';
const MANUAL_PLAN_ID = 'manual-comp';
// Paid subscribers get DAILY_USER_LIMIT (30–50). Manual grants get a cap so
// high it is unlimited in practice. Must stay positive: production still uses
// `count < aiRequestLimit`, so -1 would 429 until the new canMakeAIRequest ships.
const UNLIMITED_AI_LIMIT = 1_000_000;
const GRACE_SECONDS = 24 * 60 * 60;
const ACTIVE_STATUSES = ['active', 'trialing'];

const rawArgs = process.argv.slice(2);
const audit = rawArgs.includes('--audit');
const fix = rawArgs.includes('--fix');
const syncExisting = rawArgs.includes('--sync');
const args = rawArgs.filter((a) => !a.startsWith('-'));
const email = args[0];
const days = Number(args[1] || 30);

if (!audit) {
  if (!email || !email.includes('@')) {
    console.error('Usage: node scripts/grant-premium.js <email> [days]');
    console.error('       node scripts/grant-premium.js <email> --sync');
    console.error('       node scripts/grant-premium.js --audit [--fix]');
    process.exit(1);
  }
  if (!syncExisting && (!Number.isFinite(days) || days <= 0)) {
    console.error('Days must be a positive number.');
    process.exit(1);
  }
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
  console.error('No Firebase credentials found. Set FIREBASE_CONFIG in .env or place the key in server/.');
  process.exit(1);
}

function isRealStripeCustomerId(id) {
  return typeof id === 'string' && id.startsWith('cus_');
}

function isStripeBacked(sub) {
  return !!(
    sub &&
    isRealStripeCustomerId(sub.stripeCustomerId) &&
    sub.stripeSubscriptionId &&
    ACTIVE_STATUSES.includes(sub.status)
  );
}

function claimsGrantPremium(claims, nowSeconds = Math.floor(Date.now() / 1000)) {
  const source = claims || {};
  if (source.admin === true) return true;
  if (source.premium !== true) return false;
  const end = source.subscriptionEnd;
  if (typeof end !== 'number' || !Number.isFinite(end)) return true;
  return nowSeconds <= end + GRACE_SECONDS;
}

function ymd(value) {
  return value ? new Date(value).toISOString().slice(0, 10) : '-';
}

function connectModels(mongoose) {
  const subSchema = new mongoose.Schema({}, { strict: false, collection: 'usersubscriptions' });
  const usageSchema = new mongoose.Schema({}, { strict: false, collection: 'userusages' });
  return {
    Subscription: mongoose.models.GrantSub || mongoose.model('GrantSub', subSchema),
    Usage: mongoose.models.GrantUsage || mongoose.model('GrantUsage', usageSchema)
  };
}

async function listAllUsers() {
  const users = [];
  let pageToken;
  do {
    const page = await admin.auth().listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function syncMongoForManualGrant({ Subscription, Usage }, uid, periodEnd) {
  const changes = [];
  const existingSub = await Subscription.findOne({ userId: uid });

  if (isStripeBacked(existingSub)) {
    changes.push('subscription: left Stripe record in place');
  } else {
    const customerId = isRealStripeCustomerId(existingSub?.stripeCustomerId)
      ? existingSub.stripeCustomerId
      : `${MANUAL_CUSTOMER_PREFIX}${uid}`;
    const update = {
      $set: {
        stripeCustomerId: customerId,
        status: 'active',
        plan: 'premium',
        planId: MANUAL_PLAN_ID,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: true,
        welcomeEmailSent: true,
        updatedAt: new Date()
      },
      $setOnInsert: {
        userId: uid,
        createdAt: new Date()
      }
    };
    if (!String(existingSub?.stripeSubscriptionId || '').startsWith('sub_')) {
      update.$unset = { stripeSubscriptionId: 1 };
    }
    const sub = await Subscription.findOneAndUpdate({ userId: uid }, update, { upsert: true, new: true });
    changes.push(`subscription: ${sub.status}/${sub.plan} through ${ymd(sub.currentPeriodEnd)}`);
  }

  const usage = await Usage.findOneAndUpdate(
    { userId: uid },
    {
      $set: {
        status: 'active',
        aiRequestLimit: UNLIMITED_AI_LIMIT,
        currentPeriodEnd: periodEnd,
        'freeTierQuestions.count': 0,
        'freeTierQuestions.limit': 5,
        updatedAt: new Date()
      },
      $setOnInsert: {
        userId: uid,
        aiRequests: { count: 0, lastRequest: new Date() }
      }
    },
    { upsert: true, new: true }
  );
  changes.push(`usage: status=${usage.status}, aiRequestLimit=${usage.aiRequestLimit} (uncapped)`);
  return changes;
}

function describeGap(sub, usage) {
  const gaps = [];
  if (isStripeBacked(sub)) return gaps;
  if (!sub) {
    gaps.push('no UserSubscription');
  } else {
    if (!ACTIVE_STATUSES.includes(sub.status)) gaps.push(`subscription status ${sub.status}`);
    if (sub.plan !== 'premium') gaps.push(`plan ${sub.plan || 'none'}`);
    if (sub.planId !== MANUAL_PLAN_ID && !String(sub.stripeCustomerId || '').startsWith(MANUAL_CUSTOMER_PREFIX)) {
      gaps.push('not marked as a manual grant');
    }
  }
  if (!usage) {
    gaps.push('no UserUsage');
  } else {
    if (usage.status === 'free') gaps.push('usage status free');
    if (!(typeof usage.aiRequestLimit === 'number' && usage.aiRequestLimit >= UNLIMITED_AI_LIMIT)) {
      gaps.push(`aiRequestLimit ${usage.aiRequestLimit ?? 'missing'} (should be unlimited)`);
    }
  }
  return gaps;
}

async function auditManualGrants({ Subscription, Usage }, shouldFix) {
  const users = await listAllUsers();
  const subs = await Subscription.find({}).lean();
  const usages = await Usage.find({}).lean();
  const subByUid = new Map(subs.map((s) => [s.userId, s]));
  const usageByUid = new Map(usages.map((u) => [u.userId, u]));

  const rows = [];
  for (const user of users) {
    const claims = user.customClaims || {};
    if (claims.premium !== true && claims.admin !== true) continue;
    rows.push({
      uid: user.uid,
      email: user.email || `(no email) ${user.uid}`,
      claims,
      granted: claimsGrantPremium(claims),
      sub: subByUid.get(user.uid) || null,
      usage: usageByUid.get(user.uid) || null
    });
  }

  const current = rows.filter((r) => r.granted);
  const expired = rows.filter((r) => !r.granted);
  const manual = current.filter((r) => !isStripeBacked(r.sub));
  const stripe = current.filter((r) => isStripeBacked(r.sub));
  const gapped = manual.filter((r) => describeGap(r.sub, r.usage).length > 0);

  console.log(`\nScanned ${users.length} Firebase users, ${subs.length} subscriptions, ${usages.length} usage records.`);
  console.log(`Current premium claims: ${current.length}  (manual ${manual.length}, Stripe ${stripe.length})`);
  console.log(`Expired premium claims left on the account: ${expired.length}`);

  const print = (title, list, note, showGaps = false) => {
    console.log(`\n${title} (${list.length})`);
    if (note) console.log(`  ${note}`);
    if (!list.length) {
      console.log('  none');
      return;
    }
    for (const row of list) {
      const end = typeof row.claims.subscriptionEnd === 'number'
        ? ymd(row.claims.subscriptionEnd * 1000)
        : 'open-ended';
      const mongo = row.sub ? `${row.sub.status}/${row.sub.plan || 'no plan'}` : 'no subscription';
      const limit = row.usage ? row.usage.aiRequestLimit : 'no usage';
      console.log(`  ${row.email}`);
      console.log(`    uid ${row.uid}  claims end ${end}  mongo ${mongo}  aiLimit ${limit}`);
      if (showGaps) {
        const extra = describeGap(row.sub, row.usage);
        if (extra.length) console.log(`    gap: ${extra.join('; ')}`);
      }
    }
  };

  print('MANUAL / COMPED PREMIUM (needs all three stores)', manual, 'No active Stripe subscription. These should be uncapped until claim end.', true);
  print('STRIPE PREMIUM', stripe, 'Left alone. They keep the paid daily AI limit.');
  print('EXPIRED CLAIMS (not revived)', expired, 'premium=true is still set, but subscriptionEnd has passed.');

  if (!shouldFix) {
    if (gapped.length) {
      console.log(`\n${gapped.length} manual account(s) have a Humaira-style gap. Re-run with --fix to repair them.`);
    } else {
      console.log('\nNo manual-premium gaps to repair.');
    }
    return;
  }

  console.log('\nRepairing manual grants...');
  for (const row of gapped) {
    const endSeconds = typeof row.claims.subscriptionEnd === 'number'
      ? row.claims.subscriptionEnd
      : Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
    const changes = await syncMongoForManualGrant(
      { Subscription, Usage },
      row.uid,
      new Date(endSeconds * 1000)
    );
    console.log(`  fixed ${row.email}`);
    for (const change of changes) console.log(`    ${change}`);
  }
  if (!gapped.length) console.log('  nothing to fix');
}

async function main() {
  const { source, key } = loadServiceAccount();
  if (key.private_key_id === REVOKED_KEY_ID) {
    console.error('Refusing to run: this is the leaked key that Google disabled. Install the replacement key.');
    process.exit(1);
  }
  console.log(`Credentials: ${source} (project ${key.project_id}, key ...${String(key.private_key_id).slice(-8)})`);

  admin.initializeApp({ credential: admin.credential.cert(key) });

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set.');
    process.exit(1);
  }
  const mongoose = require('../server/node_modules/mongoose');
  await mongoose.connect(uri);
  const models = connectModels(mongoose);

  try {
    if (audit) {
      await auditManualGrants(models, fix);
      return;
    }

    const user = await admin.auth().getUserByEmail(email);
    const existing = user.customClaims || {};
    console.log(`User: ${user.email} (${user.uid})`);
    console.log('Existing claims:', JSON.stringify(existing, null, 2));

    let endSeconds = typeof existing.subscriptionEnd === 'number' ? existing.subscriptionEnd : null;
    if (!syncExisting) {
      endSeconds = Math.floor(Date.now() / 1000) + days * 24 * 60 * 60;
      const updatedClaims = {
        ...existing,
        premium: true,
        subscriptionStatus: 'active',
        subscriptionEnd: endSeconds
      };
      await admin.auth().setCustomUserClaims(user.uid, updatedClaims);
      const verified = await admin.auth().getUser(user.uid);
      console.log('Updated claims:', JSON.stringify(verified.customClaims, null, 2));
      console.log(`Granted ${days} days of premium through ${new Date(endSeconds * 1000).toISOString()}.`);
    } else {
      if (!claimsGrantPremium(existing)) {
        console.error('Refusing --sync: this account does not currently have a valid premium claim.');
        process.exit(1);
      }
      if (!endSeconds) {
        console.error('Refusing --sync: premium claim has no subscriptionEnd to copy into Mongo.');
        process.exit(1);
      }
      console.log(`Syncing Mongo from existing claims through ${new Date(endSeconds * 1000).toISOString()}.`);
    }

    if (isStripeBacked(await models.Subscription.findOne({ userId: user.uid }).lean())) {
      console.log('This account already has a Stripe subscription. Mongo was left unchanged so billing is not overwritten.');
      return;
    }

    const changes = await syncMongoForManualGrant(models, user.uid, new Date(endSeconds * 1000));
    for (const change of changes) console.log(change);
    console.log('The user must sign out and sign in (or wait for token refresh) for claim changes to reach the browser.');
  } finally {
    await mongoose.connection.close();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
