/*
 * MyKind — Phase 0 MVP
 * Zero-dependency Node.js server (HTTP + JSON API + static files).
 * Implements the recommendations from the Software & Technology Evaluation:
 *   - External-validation-first: kindness is confirmed by recipients / institutions,
 *     not self-reported. Self-report exists but is low-weight and excluded from rankings.
 *   - Two-layer score: Layer 1 = Confidence (who confirmed it), Layer 2 = Pillar
 *     attribution (Character / Courage / Compassion / Initiative) with intensity.
 *   - Human-in-the-loop classification WITH abstention ("insufficient evidence").
 *   - Compliance-by-design: append-only audit log, consent ledger, data export & erasure.
 *   - Deliberately NO GPS / AI / blockchain in Phase 0 (per the build plan).
 *
 * Run:  node server.js        then open http://localhost:4000
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 4000;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'data', 'db.json');
const PUBLIC = path.join(ROOT, 'public');

/* ----------------------------- scoring config ---------------------------- */
// Layer 1 — Confidence weighting by validation source (mirrors the plan's 0.5x–5x band)
const SOURCE_WEIGHT = { institution: 5, recipient: 3, witness: 2, self: 0.5 };
const SOURCE_LABEL = {
  institution: 'Institution', recipient: 'Recipient', witness: 'Witness', self: 'Self-reported',
};
// Layer 2 — intensity a validator/recipient can assign per pillar
const INTENSITY = { none: 0, low: 0.33, medium: 0.66, high: 1.0 };
const PILLARS = ['character', 'courage', 'compassion', 'initiative'];
const PILLAR_LABEL = { character: 'Character', courage: 'Courage', compassion: 'Compassion', initiative: 'Initiative' };
// Fixed system catalog of kind acts. The validator picks WHICH act happened;
// the canonical pillar mapping is system-owned (validators never set pillar values).
const CATALOG = [
  // Universal acts (approved for every entity type)
  { id: 'gift_time',      label: 'Gift of Time',                pillars: { character: 1.0,  courage: 0,    compassion: 0.66, initiative: 0.33 } },
  { id: 'gift_talents',   label: 'Gift of Talents',             pillars: { character: 0.66, courage: 0,    compassion: 0.33, initiative: 0.66 } },
  { id: 'gift_money',     label: 'Gift of Money',               pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 0.33 } },
  { id: 'attended_event', label: 'Attended Event',              pillars: { character: 0.66, courage: 0,    compassion: 0.33, initiative: 0.33 } },
  { id: 'helped_person',  label: 'Helped Another Person',       pillars: { character: 0.33, courage: 0.33, compassion: 1.0,  initiative: 0.33 } },
  { id: 'helped_group',   label: 'Helped Validators Group',     pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 0.66 } },
  // Government Agency
  { id: 'police_supporter',   label: 'Police Supporter',        pillars: { character: 0.66, courage: 0.66, compassion: 0.33, initiative: 0.33 } },
  { id: 'neighborhood_watch', label: 'Neighborhood Watch',      pillars: { character: 1.0,  courage: 0.66, compassion: 0.33, initiative: 0.66 } },
  // Church / Faith community
  { id: 'food_drive',     label: 'Food Drive',                  pillars: { character: 0.33, courage: 0,    compassion: 1.0,  initiative: 0.66 } },
  { id: 'holiday_helpers',label: 'Holiday Helpers',             pillars: { character: 0.66, courage: 0,    compassion: 1.0,  initiative: 0.33 } },
  // NGO
  { id: 'habitat',        label: 'Habitat for Humanity',        pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 1.0  } },
  { id: 'blood_drive',    label: 'Participate in Blood Drive',  pillars: { character: 0.66, courage: 0.33, compassion: 1.0,  initiative: 0.33 } },
  // Community Group
  { id: 'beach_cleanup',  label: 'Beach Cleanup',               pillars: { character: 0.66, courage: 0,    compassion: 0.33, initiative: 1.0  } },
  { id: 'graffiti_removal',label: 'Graffiti Removal',           pillars: { character: 0.66, courage: 0,    compassion: 0.33, initiative: 1.0  } },
  // Foundation
  { id: 'walkathon',      label: 'Walkathon',                   pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 0.66 } },
  { id: 'baby_seals',     label: 'Baby Seals',                  pillars: { character: 0.33, courage: 0.33, compassion: 1.0,  initiative: 0.66 } },
  // School / University
  { id: 'student_philanthropy', label: 'Student Philanthropy',  pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 1.0  } },
  { id: 'adopt_greek',    label: 'Adopt a Greek',               pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 0.33 } },
  // Institution
  { id: 'plant_tree',     label: 'Plant a Tree',                pillars: { character: 0.66, courage: 0,    compassion: 0.33, initiative: 1.0  } },
  { id: 'highway_hygiene',label: 'Highway Hygiene',             pillars: { character: 0.66, courage: 0,    compassion: 0.33, initiative: 1.0  } },
  // Charity
  { id: 'fundraiser',     label: 'Fundraiser',                  pillars: { character: 0.66, courage: 0,    compassion: 0.66, initiative: 1.0  } },
  { id: 'pay_forward',    label: 'Pay it Forward Coffee',       pillars: { character: 0.33, courage: 0,    compassion: 1.0,  initiative: 0.66 } },
];
const CATALOG_BY_ID = Object.fromEntries(CATALOG.map(c => [c.id, c]));
// Approved kind-act lists per validator entity type (from the Validators Kind Act List).
const COMMON_ACTS = ['gift_time', 'gift_talents', 'gift_money', 'attended_event', 'helped_person', 'helped_group'];
const INDIVIDUAL_ACTS = ['gift_time', 'gift_talents', 'gift_money']; // individual validators (members)
const ENTITY_ACTS = {
  'Government agency': [...COMMON_ACTS, 'police_supporter', 'neighborhood_watch'],
  'Church / Faith community': [...COMMON_ACTS, 'food_drive', 'holiday_helpers'],
  'Non-governmental organization (NGO)': [...COMMON_ACTS, 'habitat', 'blood_drive'],
  'Community group': [...COMMON_ACTS, 'beach_cleanup', 'graffiti_removal'],
  'Foundation': [...COMMON_ACTS, 'walkathon', 'baby_seals'],
  'School / University': [...COMMON_ACTS, 'student_philanthropy', 'adopt_greek'],
  'Institution': [...COMMON_ACTS, 'plant_tree', 'highway_hygiene'],
  'Charity / Nonprofit': [...COMMON_ACTS, 'fundraiser', 'pay_forward'],
};
function actsForEntity(type) {
  const ids = ENTITY_ACTS[type] || COMMON_ACTS; // Organization / Corporation / Other -> universal set
  return ids.map(i => CATALOG_BY_ID[i]).filter(Boolean);
}
const WHEN_OPTIONS = [
  { v: 'just_now', l: 'Just now' }, { v: 'today', l: 'Today' }, { v: 'yesterday', l: 'Yesterday' },
  { v: 'last_week', l: 'Last week' }, { v: 'specific', l: 'Specific date & time…' },
];
function resolveWhen(when, dt) {
  const d = new Date();
  if (when === 'yesterday') { d.setDate(d.getDate() - 1); return d.toISOString(); }
  if (when === 'last_week') { d.setDate(d.getDate() - 7); return d.toISOString(); }
  if (when === 'specific' && dt) { const t = new Date(dt); if (!isNaN(t.getTime())) return t.toISOString(); }
  return d.toISOString(); // just_now / today
}
function uidOf(u) { return u.phone || ('MK-' + u.id.slice(-4).toUpperCase()); }
function normId(x) { return String(x == null ? '' : x).replace(/\D/g, ''); } // digits only

/* ------------------------------- storage --------------------------------- */
let db;
function blankDb() {
  return { users: [], orgs: [], acts: [], notifications: [], audit: [], seq: 1 };
}
function loadDb() {
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    seedDemo();   // fresh host (e.g., Render) -> full demo, self-seeded
    saveDb();
  }
}
let saveTimer = null;
function saveDb() {
  // debounce writes
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); } catch (e) {}
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  }, 50);
}
function id(prefix) { return prefix + '_' + (db.seq++).toString(36) + crypto.randomBytes(3).toString('hex'); }
function now() { return new Date().toISOString(); }

/* ------------------------------ audit log -------------------------------- */
// Append-only. Compliance-by-design: every state change is recorded immutably.
function audit(event, detail, actorLabel) {
  db.audit.push({ id: id('aud'), at: now(), event, actor: actorLabel || 'system', detail: detail || {} });
  saveDb();
}

/* ------------------------------ notifications ---------------------------- */
function notify(userId, text, kind) {
  db.notifications.push({ id: id('ntf'), userId, text, kind: kind || 'info', read: false, at: now() });
  saveDb();
}

/* -------------------------------- scoring -------------------------------- */
function actContributes(act) {
  // Only externally-validated acts with a pillar classification count toward the profile.
  return act.status === 'validated' && act.source !== 'self' && act.pillars && !act.abstained;
}
function computeUserStats(userId) {
  const acts = db.acts.filter(a => a.actorId === userId);
  const sub = { character: 0, courage: 0, compassion: 0, initiative: 0 };
  let composite = 0, validatedCount = 0, tokens = 0, externalCount = 0, pendingCount = 0;
  const days = new Set();
  for (const a of acts) {
    if (a.status === 'pending') pendingCount++;
    if (a.status !== 'validated') continue;
    validatedCount++;
    tokens += 10;
    if (a.source === 'recipient') tokens += 5;
    if (a.source !== 'self') externalCount++;
    if (actContributes(a)) {
      const w = SOURCE_WEIGHT[a.source] || 0.5;
      for (const p of PILLARS) {
        const inc = w * (a.pillars[p] || 0) * 10;
        sub[p] += inc; composite += inc;
      }
      days.add((a.occurredAt || a.validatedAt || a.createdAt).slice(0, 10));
    }
  }
  // streak: consecutive UTC days ending today/yesterday
  const streak = computeStreak(days);
  const badges = computeBadges(acts, sub, streak, validatedCount);
  return {
    composite: Math.round(composite),
    pillars: Object.fromEntries(PILLARS.map(p => [p, Math.round(sub[p])])),
    validatedCount, pendingCount, externalCount, tokens, streak, badges,
  };
}
function computeStreak(daySet) {
  if (!daySet.size) return 0;
  const days = [...daySet].sort().reverse();
  let streak = 0;
  let cursor = new Date();
  for (let i = 0; i < 400; i++) {
    const key = cursor.toISOString().slice(0, 10);
    if (daySet.has(key)) { streak++; cursor.setUTCDate(cursor.getUTCDate() - 1); }
    else if (streak === 0 && i === 0) { cursor.setUTCDate(cursor.getUTCDate() - 1); } // allow "yesterday" start
    else break;
  }
  return streak;
}
function computeBadges(acts, sub, streak, validatedCount) {
  const b = [];
  if (validatedCount >= 1) b.push({ key: 'first_light', label: 'First Light', note: 'First validated act' });
  if (streak >= 3) b.push({ key: 'on_a_roll', label: 'On a Roll', note: '3-day validated streak' });
  if (sub.courage >= 6) b.push({ key: 'brave', label: 'Brave', note: 'Strong Courage signal' });
  if (sub.compassion >= 6) b.push({ key: 'kind_heart', label: 'Kind Heart', note: 'Strong Compassion signal' });
  if (sub.initiative >= 6) b.push({ key: 'starter', label: 'Starter', note: 'Strong Initiative signal' });
  if (sub.character >= 10) b.push({ key: 'steady', label: 'Steady', note: 'Sustained Character' });
  return b;
}
function publicUser(u) {
  if (!u) return null;
  const stats = computeUserStats(u.id);
  const { pillars, ...safe } = stats; // Kindness Score is proprietary; pillar breakdown stays server-side
  return { id: u.id, name: u.name, role: u.role, orgId: u.orgId || null, ...safe };
}

/* -------------------------------- seed ----------------------------------- */
function seed() {
  const mkOrg = (name, type) => { const o = { id: id('org'), name, type, createdAt: now() }; db.orgs.push(o); return o; };
  const mkUser = (name, email, role, orgId) => {
    const u = { id: id('usr'), name, email: email.toLowerCase(), role, orgId: orgId || null, consent: true, createdAt: now() };
    db.users.push(u); return u;
  };
  const org1 = mkOrg('Riverside Food Bank', 'Charity / Nonprofit'); org1.uid = '100000001';
  const org2 = mkOrg('Cal State Service-Learning Office', 'School / University'); org2.uid = '100000002';
  const v1 = mkUser('Val Ramirez', 'val@riverside.org', 'validator', org1.id);
  const v2 = mkUser('Dana Okafor', 'dana@csu.edu', 'validator', org2.id);
  const m1 = mkUser('Maya Chen', 'maya@example.com', 'member'); m1.phone = '200000142';
  const m2 = mkUser('Theo Brooks', 'theo@example.com', 'member'); m2.phone = '200000188';
  const m3 = mkUser('Priya Nair', 'priya@example.com', 'member'); m3.phone = '200000203';
  // 25 MyKind Ambassadors, each with a unique identifier (cell phone)
  const AMB = [
    'Aaliyah Carter','Marcus Webb','Sofia Delgado','Liam O\u2019Brien','Nina Patel','Diego Santos','Grace Kim','Omar Haddad',
    'Chloe Bennett','Andre Russell','Maya Thompson','Ravi Krishnan','Isabella Moretti','Jamal Carter','Ava Nguyen','Ethan Cole',
    'Leila Ahmadi','Noah Fischer','Zara Okeke','Lucas Romero','Emma Lindqvist','Tyrone Banks','Priscilla Adams','Hassan Ali','Quinn Murphy'
  ];
  AMB.forEach((nm, i) => {
    const u = mkUser(nm, 'amb' + (i + 1) + '@mykind.org', 'member');
    u.isAmbassador = true;
    u.phone = String(300000001 + i);
  });

  const mkAct = (actor, title, desc, opts) => {
    const a = {
      id: id('act'), actorId: actor.id, title, description: desc,
      recipientName: opts.recipientName || null, recipientContact: opts.recipientContact || null,
      source: opts.source || 'self', status: opts.status || 'pending',
      pillars: opts.pillars || null, abstained: !!opts.abstained, testimony: opts.testimony || [],
      classifierConfidence: opts.classifierConfidence || null,
      validatedBy: opts.validatedBy || null, validatedById: opts.validatedById || null,
      validatedByOrg: opts.validatedByOrg || null, validatedByType: opts.validatedByType || null,
      validatedAt: opts.status === 'validated' ? now() : null,
      confirmToken: crypto.randomBytes(8).toString('hex'),
      createdAt: now(), flags: [],
    };
    db.acts.push(a); return a;
  };
  // Validated acts (pillars are assigned by classifyAct below, never hardcoded)
  mkAct(m1, 'Drove a neighbor to chemo', 'Took Mrs. Alvarez, who is elderly and sick, to her treatment and sat with her for hours.',
    { recipientName: 'R. Alvarez', source: 'recipient', status: 'validated', testimony: ['caring', 'showedup'], validatedByOrg: 'Recipient' });
  mkAct(m1, 'Organized a coat drive', 'Started and organized a winter coat collection drive at the community center.',
    { source: 'institution', status: 'validated', validatedBy: v1.name, validatedById: v1.id, validatedByOrg: org1.name, validatedByType: org1.type });
  mkAct(m2, 'Stepped in during a confrontation', 'Stood up for a student being harassed at the bus stop and stepped in to protect them.',
    { recipientName: 'Anonymous', source: 'witness', status: 'validated', testimony: ['brave'], validatedByOrg: 'Witness' });
  mkAct(m3, 'Tutored kids on Saturdays', 'Volunteered and tutored three students with reading every weekend for months.',
    { source: 'institution', status: 'validated', validatedBy: v2.name, validatedById: v2.id, validatedByOrg: org2.name, validatedByType: org2.type });
  // Pending items for the portal queue (who/what/when awaiting confirmation)
  mkAct(m2, 'Helped clean up after the food drive', 'Stayed late to break down tables and haul trash.',
    { source: 'institution', status: 'pending' });
  mkAct(m3, 'Returned a lost wallet', 'Found a wallet with $200 and tracked down the owner.',
    { recipientName: 'J. Park', recipientContact: 'jpark@example.com', source: 'recipient', status: 'pending' });
  // Independent classification engine scores the validated seed acts
  db.acts.filter(a => a.status === 'validated').forEach(a => classifyAct(a));
  audit('seed', { users: db.users.length, acts: db.acts.length });
}

// Large demo dataset for click-through + stress testing.
function seedDemo() {
  db = blankDb();
  const rand = (n) => Math.floor(Math.random() * n);
  const pick = (a) => a[rand(a.length)];
  const ent = [
    ['Riverside Food Bank', 'Charity / Nonprofit', 'Val Ramirez', 'val@riverside.org', '100000001'],
    ['Cal State Service-Learning Office', 'School / University', 'Dana Okafor', 'dana@csu.edu', '100000002'],
    ['Grace Community Church', 'Church / Faith community', 'Pastor Lee', 'pastor@grace.org', '100000003'],
    ['Acme Corp CSR', 'Corporation', 'Chris Vaughn', 'chris@acme.com', '100000004'],
    ['City of Riverside', 'Government agency', 'Officer Diaz', 'diaz@city.gov', '100000005'],
    ['Hands Together', 'Non-governmental organization (NGO)', 'Amina Sow', 'amina@handstogether.org', '100000006'],
    ['Bright Future Foundation', 'Foundation', 'Grace Bell', 'grace@brightfuture.org', '100000007'],
    ['Northside Community Center', 'Community group', 'Maria Lopez', 'maria@northside.org', '100000008'],
  ];
  const validators = ent.map(([oname, type, vn, email, ouid]) => {
    const o = { id: id('org'), name: oname, type, uid: ouid, createdAt: now() }; db.orgs.push(o);
    const u = { id: id('usr'), name: vn, email, role: 'validator', orgId: o.id, consent: true, createdAt: now() };
    db.users.push(u); return u;
  });
  const FIRST = ['Aaliyah','Marcus','Sofia','Liam','Nina','Diego','Grace','Omar','Chloe','Andre','Maya','Ravi','Isabella','Jamal','Ava','Ethan','Leila','Noah','Zara','Lucas','Emma','Tyrone','Priscilla','Hassan','Quinn','Olivia','Mateo','Amara','Felix','Yuki','Kofi','Hana','Ingrid','Tariq','Lena','Pablo','Noor','Sven','Rosa','Caleb'];
  const LAST = ['Carter','Webb','Delgado','Obrien','Patel','Santos','Kim','Haddad','Bennett','Russell','Thompson','Krishnan','Moretti','Nguyen','Cole','Ahmadi','Fischer','Okeke','Romero','Lindqvist','Banks','Adams','Ali','Murphy','Reyes','Park','Owusu','Costa','Yamamoto','Schmidt'];
  const members = [];
  const N = 60;
  for (let i = 0; i < N; i++) {
    const fn = pick(FIRST), ln = pick(LAST);
    const u = { id: id('usr'), name: fn + ' ' + ln, email: (fn + '.' + ln + '.' + (i + 1)).toLowerCase() + '@demo.mykind',
      role: 'member', orgId: null, consent: true, isAmbassador: i < 15,
      phone: String(200000001 + i), createdAt: now() };
    db.users.push(u); members.push(u);
  }
  const cat = CATALOG.map(c => c.id);
  const FREE = [
    ['Helped a stranger carry groceries', 'Carried groceries for an elderly neighbor who was struggling.'],
    ['Calmed a frightened child', 'Sat with and comforted a lost child until staff arrived.'],
    ['Shoveled snow for the block', 'Showed up every morning to clear sidewalks for elderly residents.'],
    ['Ran a clothing drive', 'Started and organized a clothing collection for a shelter.'],
    ['Talked a friend through a crisis', 'Listened for hours when a friend was alone and struggling.'],
  ];
  const scenarios = ['inst','inst','inst','recip','recip','witness','pending','self','rejected'];
  members.forEach((mem) => {
    const count = 3 + rand(6);
    for (let k = 0; k < count; k++) {
      const sc = pick(scenarios);
      const d = new Date(); d.setDate(d.getDate() - rand(120)); d.setHours(rand(24), rand(60), 0, 0);
      const ts = d.toISOString();
      let title, desc, catalogId = null, vsel = null;
      if (sc === 'inst' || sc === 'witness') { vsel = pick(validators); const opts = actsForEntity(orgTypeOf(vsel.orgId)); const c = pick(opts); catalogId = c.id; title = c.label; desc = c.label + '.'; }
      else if (Math.random() < 0.6) { const c = CATALOG_BY_ID[pick(COMMON_ACTS)]; catalogId = c.id; title = c.label; desc = c.label + '.'; }
      else { const fr = pick(FREE); title = fr[0]; desc = fr[1]; }
      const a = { id: id('act'), actorId: mem.id, title, description: desc, catalogId,
        recipientName: null, recipientContact: null, source: 'self', status: 'pending',
        pillars: null, abstained: false, classifierConfidence: null,
        validatedBy: null, validatedById: null, validatedByOrg: null, validatedByType: null,
        validatedAt: null, occurredAt: ts, createdAt: ts,
        confirmToken: crypto.randomBytes(8).toString('hex'), flags: [], testimony: [] };
      if (sc === 'inst' || sc === 'witness') {
        const v = vsel;
        a.source = sc === 'inst' ? 'institution' : 'witness'; a.status = 'validated';
        a.validatedBy = v.name; a.validatedById = v.id; a.validatedByOrg = orgName(v.orgId); a.validatedByType = orgTypeOf(v.orgId);
        a.validatedAt = ts;
      } else if (sc === 'recip') {
        a.source = 'recipient'; a.status = 'validated'; a.recipientName = pick(['A neighbor','A classmate','A stranger','A coworker','Anonymous']);
        a.validatedByOrg = 'Recipient'; a.validatedAt = ts;
        a.testimony = [pick(['caring','brave','showedup','started'])];
      } else if (sc === 'rejected') {
        a.status = 'rejected'; const v = pick(validators); a.validatedBy = v.name; a.validatedAt = ts;
      } else if (sc === 'self') {
        a.source = 'self'; a.status = 'pending';
      } // 'pending' -> stays institution-submitted pending
      if (sc === 'pending') { a.source = 'institution'; a.status = 'pending'; }
      db.acts.push(a);
    }
  });
  // Featured demo accounts, placed first so they show up as the top one-tap chips
  const mazoOrg = { id: id('org'), name: 'MAZO Capital', type: 'Corporation', uid: '900000001', createdAt: now() };
  db.orgs.unshift(mazoOrg);
  const mazoVal = { id: id('usr'), name: 'MAZO Capital Admin', email: 'validator@mazocapital.com', role: 'validator', orgId: mazoOrg.id, consent: true, createdAt: now() };
  const bradley = { id: id('usr'), name: 'Bradley Kissler', email: 'bkissler@stradacapital.com', role: 'member', orgId: null, consent: true, phone: '949464996', createdAt: now() };
  db.users = [mazoVal, ...db.users.filter(u => u.role === 'validator'), bradley, ...db.users.filter(u => u.role === 'member')];
  db.acts.filter(a => a.status === 'validated').forEach(a => classifyAct(a));
  audit('seed_demo', { users: db.users.length, validators: db.users.filter(u => u.role === 'validator').length, acts: db.acts.length });
}

/* ------------------------------ http helpers ----------------------------- */
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': types[ext] || 'text/plain', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', c => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { resolve({}); } });
  });
}
function currentUser(req) {
  const uid = req.headers['x-user-id'];
  return db.users.find(u => u.id === uid) || null;
}
function orgName(orgId) { const o = db.orgs.find(x => x.id === orgId); return o ? o.name : null; }
function orgTypeOf(orgId) { const o = db.orgs.find(x => x.id === orgId); return o ? o.type : null; }
function orgUid(orgId) { const o = db.orgs.find(x => x.id === orgId); return o ? (o.uid || null) : null; }

/* -------------------------------- router --------------------------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    // ---- static + pages ----
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return sendFile(res, path.join(PUBLIC, 'index.html'));
    if (req.method === 'GET' && (p === '/portal' || p === '/portal.html')) return sendFile(res, path.join(PUBLIC, 'portal.html'));
    if (req.method === 'GET' && p === '/confirm') return sendFile(res, path.join(PUBLIC, 'confirm.html'));
    if (req.method === 'GET' && p.startsWith('/public/')) return sendFile(res, path.join(ROOT, p));

    // ---- API ----
    if (p.startsWith('/api/')) return await api(req, res, url);

    res.writeHead(404); res.end('Not found');
  } catch (e) {
    console.error(e); send(res, 500, { error: 'server_error', message: String(e && e.message || e) });
  }
});

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const body = (m === 'POST' || m === 'PUT' || m === 'DELETE') ? await readBody(req) : {};
  const me = currentUser(req);

  // demo accounts for one-tap login
  if (m === 'GET' && p === '/api/demo/accounts') {
    const members = db.users.filter(u => u.role === 'member').slice(0, 6).map(u => ({ name: u.name, email: u.email }));
    const validators = db.users.filter(u => u.role === 'validator').slice(0, 6).map(u => ({ name: u.name, email: u.email, org: orgName(u.orgId), type: orgTypeOf(u.orgId) }));
    return send(res, 200, { members, validators });
  }

  // meta / config
  if (m === 'GET' && p === '/api/config') {
    return send(res, 200, { sourceWeight: SOURCE_WEIGHT, sourceLabel: SOURCE_LABEL, intensity: INTENSITY, pillars: PILLARS, pillarLabel: PILLAR_LABEL });
  }

  // auth (MVP: email-based, no password — clearly a Phase 0 stand-in)
  if (m === 'POST' && p === '/api/signup') {
    const { name, email, role, orgName: oName, consent } = body;
    if (!name || !email) return send(res, 400, { error: 'name and email required' });
    if (!consent) return send(res, 400, { error: 'consent_required', message: 'Consent is required to create an account.' });
    if (db.users.find(u => u.email === String(email).toLowerCase())) return send(res, 409, { error: 'email_exists' });
    const isValidator = role === 'validator';
    let orgId = null, phone = null;
    if (isValidator) {
      // Verification Portal is for organizations only — individuals validate in the member app.
      const rawType = (body.entityType || 'Organization').toString();
      if (rawType === 'Individual') return send(res, 400, { error: 'no_individuals', message: 'The Verification Portal is for organizations only. Individuals can validate acts in the MyKind member app.' });
      const entityType = rawType === 'Other' ? ((body.entityTypeOther || '').toString().trim() || 'Other') : rawType;
      const entityName = (oName || '').trim();
      if (!entityName) return send(res, 400, { error: 'entity_name_required', message: 'Please enter your entity name.' });
      const entityId = normId(body.entityId);
      if (!entityId) return send(res, 400, { error: 'entity_id_required', message: 'Each entity needs its own 9-digit unique ID.' });
      if (entityId.length !== 9) return send(res, 400, { error: 'bad_id', message: 'Entity ID must be exactly 9 digits.' });
      if (db.orgs.find(o => o.uid && normId(o.uid) === entityId)) return send(res, 409, { error: 'entity_id_exists', message: 'That entity ID is already registered.' });
      let org = db.orgs.find(o => o.name.toLowerCase() === entityName.toLowerCase());
      if (!org) { org = { id: id('org'), name: entityName, type: entityType, uid: entityId, createdAt: now() }; db.orgs.push(org); }
      else if (!org.uid) { org.uid = entityId; }
      orgId = org.id;
    } else {
      // Member: cell phone is the unique MyKind ID (required, unique).
      phone = normId(body.phone);
      if (!phone) return send(res, 400, { error: 'phone_required', message: 'A 9-digit unique ID is required.' });
      if (phone.length !== 9) return send(res, 400, { error: 'bad_id', message: 'Unique ID must be exactly 9 digits.' });
      if (db.users.find(u => u.role === 'member' && normId(u.phone) === phone)) return send(res, 409, { error: 'phone_exists', message: 'That ID is already registered.' });
    }
    const u = { id: id('usr'), name, email: String(email).toLowerCase(), role: isValidator ? 'validator' : 'member', orgId, phone, consent: true, consentAt: now(), createdAt: now() };
    db.users.push(u); saveDb();
    audit('user.signup', { userId: u.id, role: u.role, consent: true, entityType: orgTypeOf(orgId) }, u.email);
    return send(res, 200, { user: publicUser(u), uid: uidOf(u), orgName: orgName(u.orgId), orgType: orgTypeOf(u.orgId), entityId: orgUid(u.orgId) });
  }
  if (m === 'POST' && p === '/api/login') {
    const u = db.users.find(x => x.email === String(body.email || '').toLowerCase());
    if (!u) return send(res, 404, { error: 'not_found', message: 'No account with that email. Sign up first.' });
    audit('user.login', { userId: u.id }, u.email);
    return send(res, 200, { user: publicUser(u), uid: uidOf(u), orgName: orgName(u.orgId), orgType: orgTypeOf(u.orgId), entityId: orgUid(u.orgId) });
  }
  if (m === 'GET' && p === '/api/me') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, { user: publicUser(me), uid: uidOf(me), orgName: orgName(me.orgId), orgType: orgTypeOf(me.orgId), entityId: orgUid(me.orgId), raw: { email: me.email, consentAt: me.consentAt || me.createdAt } });
  }

  // create an act (member). NOTE: actor cannot self-assign pillars.
  if (m === 'POST' && p === '/api/acts') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const { title, description, recipientName, recipientContact } = body;
    if (!title) return send(res, 400, { error: 'title_required' });
    const hasRecipient = !!(recipientName || recipientContact);
    const a = {
      id: id('act'), actorId: me.id, title, description: description || '',
      recipientName: recipientName || null, recipientContact: recipientContact || null,
      source: 'self', status: 'pending', pillars: null, abstained: false,
      classifierConfidence: null, validatedBy: null, validatedByOrg: null, validatedAt: null,
      confirmToken: crypto.randomBytes(8).toString('hex'), createdAt: now(), flags: [],
    };
    db.acts.push(a); saveDb();
    audit('act.create', { actId: a.id, hasRecipient }, me.email);
    const confirmUrl = '/confirm?token=' + a.confirmToken;
    return send(res, 200, { act: a, confirmUrl });
  }
  if (m === 'GET' && p === '/api/acts/mine') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const acts = db.acts.filter(a => a.actorId === me.id).sort((x, y) => y.createdAt.localeCompare(x.createdAt))
      .map(a => ({ id: a.id, title: a.title, description: a.description, status: a.status, source: a.source,
        recipientName: a.recipientName, validatedByOrg: a.validatedByOrg, validatedByType: a.validatedByType,
        occurredAt: a.occurredAt || null, validatedAt: a.validatedAt, createdAt: a.createdAt,
        confirmUrl: '/confirm?token=' + a.confirmToken }));
    return send(res, 200, { acts });
  }

  // catalog + people for member-side validation (any logged-in user)
  if (m === 'GET' && p === '/api/catalog') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const people = db.users.filter(u => u.role === 'member' && u.id !== me.id)
      .map(u => ({ id: u.id, name: u.name, uid: uidOf(u) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const acts = INDIVIDUAL_ACTS.map(i => CATALOG_BY_ID[i]).map(c => ({ id: c.id, label: c.label }));
    return send(res, 200, { acts, when: WHEN_OPTIONS, people });
  }

  // Members can validate other members' acts (as a witness). Cannot validate themselves.
  if (m === 'POST' && p === '/api/validate') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const c = CATALOG_BY_ID[body.catalogId];
    if (!c || !INDIVIDUAL_ACTS.includes(c.id)) return send(res, 400, { error: 'invalid_act', message: 'Pick a kind act from the list.' });
    const _pid = normId(body.personId); const person = db.users.find(u => u.role === 'member' && (u.id === body.personId || (_pid && (normId(u.phone) === _pid || normId(uidOf(u)) === _pid))));
    if (!person) return send(res, 404, { error: 'person_not_found', message: 'Enter a registered member\u2019s cell phone / unique ID.' });
    if (person.id === me.id) return send(res, 400, { error: 'no_self', message: 'You cannot validate your own acts.' });
    const memberSource = body.sourceType === 'recipient' ? 'recipient' : 'witness';
    const occurredAt = resolveWhen(body.when, body.datetime);
    const a = {
      id: id('act'), actorId: person.id, title: c.label, description: c.label, catalogId: c.id,
      recipientName: null, recipientContact: null, source: memberSource, status: 'validated',
      pillars: null, abstained: false, classifierConfidence: null,
      validatedBy: me.name, validatedById: me.id, validatedByOrg: me.name, validatedByType: 'Member',
      validatedAt: now(), occurredAt, createdAt: occurredAt,
      confirmToken: crypto.randomBytes(8).toString('hex'), flags: [], testimony: [],
    };
    db.acts.push(a);
    classifyAct(a); runFraudChecks(a); saveDb();
    audit('act.member_validate', { actId: a.id, by: me.id, person: person.id }, me.email);
    notify(person.id, 'Your act \u201c' + c.label + '\u201d was validated by ' + me.name + ' (a MyKind member).', 'validated');
    maybeBadgeNotify(person.id);
    const stats = computeUserStats(person.id);
    return send(res, 200, { ok: true, person: { name: person.name, uid: uidOf(person) }, newComposite: stats.composite, actTitle: c.label });
  }

  // A member's own validation history (acts they validated for others), keyed by unique ID.
  if (m === 'GET' && p === '/api/me/validations') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const mine = db.acts.filter(a => a.validatedById === me.id && a.status === 'validated')
      .sort((x, y) => (y.validatedAt || '').localeCompare(x.validatedAt || ''))
      .map(a => { const u = db.users.find(x => x.id === a.actorId);
        return { title: a.title, person: u ? u.name : 'A member', uid: u ? uidOf(u) : '', date: a.occurredAt || a.validatedAt, source: a.source }; });
    return send(res, 200, { validations: mine, count: mine.length });
  }

  // public feed of recent validated "moments"
  if (m === 'GET' && p === '/api/feed') {
    const feed = db.acts.filter(a => a.status === 'validated' && a.source !== 'self')
      .sort((x, y) => (y.validatedAt || '').localeCompare(x.validatedAt || '')).slice(0, 12)
      .map(a => ({ actor: nameOf(a.actorId), title: a.title, source: a.source, sourceLabel: SOURCE_LABEL[a.source],
        at: a.validatedAt }));
    return send(res, 200, { feed });
  }

  // leaderboard — externally validated only
  if (m === 'GET' && p === '/api/leaderboard') {
    const pillar = url.searchParams.get('pillar');
    const rows = db.users.filter(u => u.role === 'member').map(u => {
      const s = computeUserStats(u.id);
      return { id: u.id, name: u.name, composite: s.composite, _p: s.pillars, validatedCount: s.validatedCount };
    });
    rows.sort((a, b) => pillar ? (b._p[pillar] - a._p[pillar]) : (b.composite - a.composite));
    const out = rows.slice(0, 25).map(({ _p, ...r }) => r); // strip pillar breakdown
    return send(res, 200, { leaderboard: out, pillar: pillar || null });
  }

  // Public "Kind Resume" — privacy-protecting version anyone can view by unique ID.
  // Shows ONLY externally-verified acts; hides recipients, descriptions, self-reported/pending items.
  if (m === 'GET' && p.startsWith('/api/resume/')) {
    const key = decodeURIComponent(p.slice('/api/resume/'.length));
    const u = db.users.find(x => x.role === 'member' && (uidOf(x) === key || x.id === key || x.phone === key));
    if (!u) return send(res, 404, { error: 'not_found' });
    const stats = computeUserStats(u.id);
    const acts = db.acts.filter(a => a.actorId === u.id && a.status === 'validated' && a.source !== 'self')
      .sort((x, y) => (y.occurredAt || y.validatedAt || '').localeCompare(x.occurredAt || x.validatedAt || ''))
      .map(a => ({ title: a.title, source: a.source, sourceLabel: SOURCE_LABEL[a.source],
        verifiedByOrg: a.validatedByOrg, verifiedByType: a.validatedByType, date: a.occurredAt || a.validatedAt }));
    return send(res, 200, { public: true, name: u.name, uid: uidOf(u), kindnessScore: stats.composite,
      verifiedCount: acts.length, memberSince: u.createdAt, acts });
  }

  // notifications
  if (m === 'GET' && p === '/api/notifications') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const list = db.notifications.filter(n => n.userId === me.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
    return send(res, 200, { notifications: list, unread: list.filter(n => !n.read).length });
  }
  if (m === 'POST' && p === '/api/notifications/read') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    db.notifications.filter(n => n.userId === me.id).forEach(n => n.read = true); saveDb();
    return send(res, 200, { ok: true });
  }

  // ---- recipient one-tap confirmation (NO account needed) ----
  if (m === 'GET' && p === '/api/confirm/info') {
    const a = db.acts.find(x => x.confirmToken === url.searchParams.get('token'));
    if (!a) return send(res, 404, { error: 'invalid_token' });
    return send(res, 200, { act: { id: a.id, title: a.title, description: a.description, actor: nameOf(a.actorId),
      status: a.status, source: a.source } });
  }
  if (m === 'POST' && p === '/api/confirm') {
    const a = db.acts.find(x => x.confirmToken === body.token);
    if (!a) return send(res, 404, { error: 'invalid_token' });
    if (a.status === 'validated' && a.source === 'recipient') return send(res, 200, { ok: true, alreadyConfirmed: true });
    // recipient CONFIRMS it happened (Layer 1, weight 3). Their tags are EVIDENCE the
    // independent engine reads — the recipient does not set the pillar score.
    a.source = 'recipient';
    a.status = 'validated';
    a.validatedAt = now();
    a.validatedByOrg = 'Recipient';
    a.testimony = Array.isArray(body.testimony) ? body.testimony : (Array.isArray(body.pillars) ? body.pillars : []);
    classifyAct(a);            // <-- independent engine; recipient testimony is just input
    runFraudChecks(a);
    saveDb();
    audit('act.recipient_confirm', { actId: a.id, testimony: a.testimony }, a.recipientName || 'recipient');
    const stats = computeUserStats(a.actorId);
    notify(a.actorId, 'Someone confirmed your kindness: "' + a.title + '".', 'validated');
    maybeBadgeNotify(a.actorId);
    return send(res, 200, { ok: true, score: stats.composite });
  }

  // ---- VERIFICATION PORTAL (validators) ----
  if (p.startsWith('/api/portal/')) {
    if (!me || me.role !== 'validator') return send(res, 403, { error: 'validator_only' });

    if (m === 'GET' && p === '/api/portal/pending') {
      const acts = db.acts.filter(a => a.status === 'pending' || (a.status === 'validated' && a.source === 'self'))
        .sort((x, y) => x.createdAt.localeCompare(y.createdAt))
        .map(a => ({ id: a.id, title: a.title, description: a.description, actor: nameOf(a.actorId),
          recipientName: a.recipientName, source: a.source, sourceLabel: SOURCE_LABEL[a.source], createdAt: a.createdAt, flags: a.flags }));
      return send(res, 200, { acts });
    }

    if (m === 'POST' && p === '/api/portal/validate') {
      // Validators confirm the FACTS only: who / what / when / how it was confirmed.
      // They do NOT see or set pillar scores — classification is independent (classifyAct).
      const a = db.acts.find(x => x.id === body.actId);
      if (!a) return send(res, 404, { error: 'act_not_found' });
      const decision = body.decision; // 'validate' | 'reject'
      const sourceType = 'institution'; // portal always records as Institution
      if (decision === 'reject') {
        a.status = 'rejected'; a.validatedBy = me.name; a.validatedAt = now();
        saveDb(); audit('act.reject', { actId: a.id }, me.email);
        notify(a.actorId, 'An act could not be verified: "' + a.title + '". You can add a recipient or witness and resubmit.', 'rejected');
        return send(res, 200, { ok: true });
      }
      a.source = sourceType;
      a.status = 'validated';
      a.validatedBy = me.name;
      a.validatedById = me.id;
      a.validatedByOrg = orgName(me.orgId);
      a.validatedByType = orgTypeOf(me.orgId);
      a.validatedAt = now();
      a.verifyNote = (body.note || '').toString().slice(0, 300) || null;
      classifyAct(a);            // <-- independent engine assigns pillars; validator has no input
      runFraudChecks(a);
      saveDb();
      audit('act.verify', { actId: a.id, source: sourceType }, me.email);
      notify(a.actorId, 'Your act "' + a.title + '" was verified by ' + (a.validatedByOrg || me.name) + '.', 'validated');
      maybeBadgeNotify(a.actorId);
      return send(res, 200, { ok: true });
    }

    if (m === 'GET' && p === '/api/portal/summary') {
      return send(res, 200, mySummary(me));
    }

    if (m === 'GET' && p === '/api/portal/catalog') {
      const people = db.users.filter(u => u.role === 'member')
        .map(u => ({ id: u.id, name: u.name, uid: uidOf(u), ambassador: !!u.isAmbassador }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const myType = orgTypeOf(me.orgId);
      const acts = actsForEntity(myType).map(c => ({ id: c.id, label: c.label }));
      return send(res, 200, { acts, when: WHEN_OPTIONS, people, entityType: myType });
    }

    if (m === 'POST' && p === '/api/portal/verify-act') {
      // Validator-initiated verification: pick act + when + who. Records straight to the person's resume.
      const c = CATALOG_BY_ID[body.catalogId];
      if (!c) return send(res, 400, { error: 'invalid_act', message: 'Pick a kind act from the list.' });
      if (!actsForEntity(orgTypeOf(me.orgId)).some(x => x.id === c.id)) return send(res, 400, { error: 'not_approved', message: 'That act is not on your entity\u2019s approved list.' });
      const _pid = normId(body.personId); const person = db.users.find(u => u.role === 'member' && (u.id === body.personId || (_pid && (normId(u.phone) === _pid || normId(uidOf(u)) === _pid))));
      if (!person) return send(res, 404, { error: 'person_not_found', message: 'Select a registered member.' });
      const sourceType = 'institution'; // portal always records as Institution
      const occurredAt = resolveWhen(body.when, body.datetime);
      const a = {
        id: id('act'), actorId: person.id, title: c.label, description: c.label, catalogId: c.id,
        recipientName: null, recipientContact: null, source: sourceType, status: 'validated',
        pillars: null, abstained: false, classifierConfidence: null,
        validatedBy: me.name, validatedById: me.id, validatedByOrg: orgName(me.orgId), validatedByType: orgTypeOf(me.orgId), validatedAt: now(),
        occurredAt, createdAt: occurredAt, confirmToken: crypto.randomBytes(8).toString('hex'), flags: [], testimony: [],
      };
      db.acts.push(a);
      classifyAct(a);          // system catalog mapping; validator has no pillar input
      runFraudChecks(a);
      saveDb();
      audit('act.verify_direct', { actId: a.id, catalogId: c.id, person: person.id, source: sourceType, when: body.when }, me.email);
      notify(person.id, 'A kind act was verified on your record: "' + c.label + '" by ' + (orgName(me.orgId) || me.name) + '.', 'validated');
      maybeBadgeNotify(person.id);
      const stats = computeUserStats(person.id);
      return send(res, 200, { ok: true, person: { name: person.name, uid: uidOf(person) }, newComposite: stats.composite, actTitle: c.label });
    }

    if (m === 'GET' && p === '/api/portal/analytics') {
      return send(res, 200, analytics(me));
    }
    if (m === 'GET' && p === '/api/portal/audit') {
      return send(res, 200, { audit: db.audit.slice(-100).reverse() });
    }
  }

  // ---- compliance: data export & right to erasure ----
  if (m === 'GET' && p === '/api/me/export') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    const data = {
      user: { id: me.id, name: me.name, email: me.email, role: me.role, consentAt: me.consentAt || me.createdAt, createdAt: me.createdAt },
      acts: db.acts.filter(a => a.actorId === me.id),
      notifications: db.notifications.filter(n => n.userId === me.id),
    };
    audit('user.data_export', { userId: me.id }, me.email);
    return send(res, 200, data);
  }
  if (m === 'POST' && p === '/api/me/delete') {
    if (!me) return send(res, 401, { error: 'unauthorized' });
    // Right to erasure: remove PII; keep an anonymized, non-identifying commitment in the audit trail.
    const anonId = 'erased_' + crypto.randomBytes(4).toString('hex');
    db.acts.filter(a => a.actorId === me.id).forEach(a => { a.actorId = anonId; a.recipientName = null; a.recipientContact = null; });
    db.notifications = db.notifications.filter(n => n.userId !== me.id);
    db.users = db.users.filter(u => u.id !== me.id);
    saveDb();
    audit('user.erasure', { anonId }, 'self-service');
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'unknown_endpoint', path: p });
}

/* ----------------------------- domain helpers ---------------------------- */
function nameOf(uid) { const u = db.users.find(x => x.id === uid); return u ? u.name : 'A member'; }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function topPillar(a) {
  if (!a.pillars || a.abstained) return null;
  let best = null, val = 0;
  for (const p of PILLARS) if ((a.pillars[p] || 0) > val) { val = a.pillars[p]; best = p; }
  return val > 0 ? best : null;
}
function maybeBadgeNotify(userId) {
  const s = computeUserStats(userId);
  // naive: notify newest badge if any (kept simple for MVP)
  const u = db.users.find(x => x.id === userId);
  if (!u) return;
  u._badges = u._badges || [];
  for (const b of s.badges) if (!u._badges.includes(b.key)) {
    u._badges.push(b.key);
    notify(userId, 'New badge unlocked: ' + b.label + ' — ' + b.note, 'badge');
  }
  saveDb();
}
// Lightweight fraud signals (nods to the "fraud as a graph problem" recommendation).
function runFraudChecks(a) {
  a.flags = [];
  const actorActs = db.acts.filter(x => x.actorId === a.actorId && x.status === 'validated');
  const last24 = actorActs.filter(x => Date.now() - new Date(x.validatedAt || x.createdAt).getTime() < 864e5);
  if (last24.length > 5) a.flags.push('velocity');
  if (a.recipientName) {
    const pair = actorActs.filter(x => x.recipientName && x.recipientName === a.recipientName);
    if (pair.length >= 3) a.flags.push('repeat-recipient');
  }
}
/* ---------------------- independent classification engine -----------------
 * Separation of duties: validators record who/what/when. Pillars are assigned
 * HERE, by a system-owned engine they never see or control. Phase 0 = transparent
 * keyword + recipient-testimony rules with abstention. Phase 2 = calibrated AI
 * ensemble (drop-in replacement). Recipient "how it felt" tags are EVIDENCE, not scores.
 */
const KW = {
  courage: ['stood up','stand up','defend','defended','protect','intervened','intervene','confront','stepped in','step in','at risk','danger','rescue','rescued','brave','bully','bullied','harass','harassed','spoke up','stood between'],
  compassion: ['comfort','sat with','sit with','listened','listen','cared','care for','grief','grieving','sick','hospital','chemo','lonely','alone','hungry','fed','feed','homeless','struggling','cried','consoled','held her hand','held his hand','support','elderly','wheelchair'],
  initiative: ['started','organized','organised','launched','created','founded','built','set up','set-up','led ','ran a','ran the','initiated','coordinated','drive','collection','campaign','fundraiser'],
  character: ['every week','every day','every weekend','consistent','consistently','showed up','show up','returned','honest','reliable','tutored','tutor','volunteered','volunteer','for months','for years','again','regular','third','dozen'],
};
const TESTIMONY_MAP = { brave: 'courage', caring: 'compassion', started: 'initiative', showedup: 'character' };
function classifyAct(act) {
  if (act.status !== 'validated') { act.pillars = null; act.abstained = false; act.classifierConfidence = null; return; }
  if (act.catalogId && CATALOG_BY_ID[act.catalogId]) {
    act.pillars = { ...CATALOG_BY_ID[act.catalogId].pillars };
    act.abstained = false;
    act.classifierConfidence = act.source === 'institution' ? 'high' : 'medium';
    return;
  }
  const text = ((act.title || '') + ' ' + (act.description || '')).toLowerCase();
  const score = { character: 0, courage: 0, compassion: 0, initiative: 0 };
  for (const p of PILLARS) for (const kw of KW[p]) if (text.includes(kw)) score[p] += 1;
  for (const t of (act.testimony || [])) { const p = TESTIMONY_MAP[t]; if (p) score[p] += 2; } // recipient testimony weighs heavily
  if (act.source === 'recipient') score.compassion += 0.5; // someone was helped
  const max = Math.max(score.character, score.courage, score.compassion, score.initiative);
  if (max < 1) { act.pillars = null; act.abstained = true; act.classifierConfidence = 'low'; return; } // insufficient evidence -> abstain
  const pillars = {};
  for (const p of PILLARS) { const v = score[p]; pillars[p] = v <= 0 ? 0 : v >= 3 ? 1 : v >= 2 ? 0.66 : 0.33; }
  act.pillars = pillars; act.abstained = false;
  act.classifierConfidence = max >= 3 ? 'high' : max >= 2 ? 'medium' : 'low';
}

function mySummary(me) {
  // Scoped strictly to acts THIS validator personally verified.
  const mine = db.acts.filter(a => a.status === 'validated' && a.validatedById === me.id);
  const bySource = {};
  for (const k of Object.keys(SOURCE_WEIGHT)) bySource[k] = mine.filter(a => a.source === k).length;
  const flagged = mine.filter(a => a.flags && a.flags.length).map(a => ({ title: a.title, actor: nameOf(a.actorId), flags: a.flags }));
  const recent = mine.slice().sort((x, y) => (y.validatedAt || '').localeCompare(x.validatedAt || '')).slice(0, 25)
    .map(a => { const u = db.users.find(x => x.id === a.actorId);
      return { title: a.title, actor: u ? u.name : 'A member', uid: u ? uidOf(u) : '', when: a.occurredAt || a.validatedAt, source: a.source, sourceLabel: SOURCE_LABEL[a.source] }; });
  return { count: mine.length, bySource, flagged, recent, myOrg: orgName(me.orgId), myType: orgTypeOf(me.orgId) };
}

function analytics(me) {
  // Factual analytics only. No pillar data is exposed to validators (separation of duties).
  const acts = db.acts;
  const validated = acts.filter(a => a.status === 'validated');
  const externalValidated = validated.filter(a => a.source !== 'self');
  const bySource = {};
  for (const k of Object.keys(SOURCE_WEIGHT)) bySource[k] = validated.filter(a => a.source === k).length;
  const myOrgName = orgName(me.orgId);
  const verifiedByMyOrg = validated.filter(a => a.validatedByOrg === myOrgName).length;
  const flagged = acts.filter(a => a.flags && a.flags.length).map(a => ({ id: a.id, title: a.title, actor: nameOf(a.actorId), flags: a.flags }));
  const externalRatio = validated.length ? Math.round(100 * externalValidated.length / validated.length) : 0;
  return {
    totals: { acts: acts.length, validated: validated.length, pending: acts.filter(a => a.status === 'pending').length,
      externalValidated: externalValidated.length, externalRatio, verifiedByMyOrg },
    bySource, flagged, myOrg: myOrgName,
  };
}

/* -------------------------------- start ---------------------------------- */
if (process.argv.includes('--seed-demo')) {
  seedDemo();
  try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); } catch (e) {}
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  console.log('DEMO database created:', db.users.length, 'users and', db.acts.length, 'acts.');
  process.exit(0);
}
if (process.argv.includes('--seed')) {
  db = blankDb(); seed();
  try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); } catch (e) {}
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  console.log('Database reseeded with', db.users.length, 'users and', db.acts.length, 'acts.');
  process.exit(0);
}
loadDb();
server.listen(PORT, () => {
  console.log('MyKind MVP running:  http://localhost:' + PORT + '   (app)');
  console.log('Verification portal: http://localhost:' + PORT + '/portal');
});
