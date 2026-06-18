# MyKind — Phase 0 MVP

A runnable proof of the core thesis from the **Software & Technology Evaluation**:
> *Kindness counts when other people verify it — not when you report it yourself.*

This MVP is deliberately built in **risk-order**, per Part III of the evaluation. It proves the
behavioral loop (does verified recognition increase participation?) with the **least technology
possible** — and intentionally leaves out GPS, AI classification, blockchain, and biometrics until
later phases.

It contains two applications:

1. **Consumer app** (mobile-web) — members log acts and have them confirmed by recipients/institutions.
2. **Verification portal** — organizations confirm acts and classify them across the four pillars.

---

## Quick start

You need [Node.js](https://nodejs.org) (v18 or newer). No other installs — **zero dependencies**.

```bash
cd mykind-mvp
npm start            # or: node server.js
```

Then open:

| What | URL |
|------|-----|
| Member app | http://localhost:4000 |
| Verification portal | http://localhost:4000/portal |

The first run creates `data/db.json` with seed data so nothing is empty.

---

## Try the full loop in 2 minutes

**As a member**
1. Open http://localhost:4000 → **Log in** with `maya@example.com` (a seeded member), or sign up.
2. Tap **Log act**, describe a kind act, add a recipient, **Create act**.
3. Copy the **one-tap confirmation link** it generates.

**As the recipient**
4. Open that link in a new tab. Tap **Yes, I confirm this happened** (optionally tag how it felt).
5. Back in the member app, your **Kindness Score** jumps, a pillar lights up, and a notification arrives.

**As a validator — record an act directly (the fast path)**
1. Open the portal → press **＋ Verify an act**.
2. Pick one of **10 kind acts**, choose **when** (Just now / Today / Yesterday / Last week / a specific date & time), and pick **who** did it — searchable by name or unique ID (cell phone). All 25 seeded ambassadors and every registered member are selectable.
3. Choose how you're confirming it (institution / witness / recipient) and press **Record to resume**. It posts instantly to that person's record and their Kindness Score updates on the spot.

**As a validator — work the member-submitted queue**
6. Open http://localhost:4000/portal → sign in with `val@riverside.org` or `dana@csu.edu`.
7. Work the **verification queue**: confirm the **who / what / when** and pick how you’re confirming it (institution/witness/recipient). That’s it — no pillar scoring here.
8. Watch **analytics** (counts, source mix), the **audit trail**, and **fraud flags** update live. Character pillars are scored independently and are intentionally not shown to validators.

---

## How it maps to the evaluation’s recommendations

| Recommendation | How this MVP implements it |
|---|---|
| **External-validation-first** | Acts are confirmed by recipients, witnesses, or institutions. Self-reported acts are lowest-weight and **excluded from leaderboards**. |
| **Two-layer score** | Layer 1 = *Confidence* (source weight: institution 5×, recipient 3×, witness 2×, self 0.5×). Layer 2 = *Pillar attribution* (Character / Courage / Compassion / Initiative × intensity). |
| **Separation of duties** | Validators record **only** who / what / when + how it was confirmed. They have **no visibility into or control over** pillar scoring. |
| **Independent classification engine** | Pillars are assigned by a system-owned engine, separate from whoever verified the act. Phase 0 = transparent keyword + recipient-testimony rules **with abstention** (“insufficient evidence” ⇒ contributes nothing). Phase 2 = calibrated AI ensemble (drop-in replacement). |
| **Evidence, not scores** | Recipient “how it felt” tags are *evidence* the engine reads — recipients and validators never set the pillar numbers; the actor never self-assigns. |
| **Compliance-by-design** | Consent gate at signup, **append-only audit log**, **data export**, and **right-to-erasure** (PII removed, anonymized commitment retained). |
| **Fraud as a graph problem (seed)** | Velocity and repeat-recipient flags surface in the portal. A full graph model is a later phase. |
| **No GPS / AI / blockchain in Phase 0** | None are present — by design. Presence is established by human confirmation for now. |

---

## Project structure

```
mykind-mvp/
  server.js            # zero-dep Node server: REST API + scoring engine + static files
  package.json
  public/
    index.html         # consumer mobile-web app
    portal.html        # verification portal
    confirm.html       # recipient one-tap confirmation page (no account)
    style.css
  data/
    db.json            # JSON datastore (auto-created on first run)
```

## Notes & limitations (intentional for Phase 0)

- **Auth is email-only** (no passwords) — a Phase 0 stand-in, *not* production auth.
- **Datastore is a JSON file** — fine for a pilot; swap for Postgres in Phase 1.
- To reset the demo, stop the server and delete `data/db.json`; it reseeds on next start.

---
*Built following the MyKind Software & Technology Evaluation, Part III (Phase 0) and Part IV.*

---

## Demo & stress testing

The app ships pre-loaded with a **demo dataset**: ~60 members (15 are ambassadors), 8 validators spanning every entity type (charity, university, church, corporation, government agency, NGO, foundation, individual), and ~330 acts across verified / pending / rejected states, spread over the last ~120 days.

**One-tap login.** Both login screens show demo accounts as clickable chips — tap one to sign in instantly. You can also sign up a brand-new account or type any seeded email.

**Reset the demo data** at any time (stop the server first):

```bash
npm run seed-demo      # or: node server.js --seed-demo
```

(Use `npm run seed` for the small, clean 5-user starter set instead.)

**Load / stress test.** With the server running in one terminal, open a second terminal and run:

```bash
npm run stress             # default: 25 workers for 10 seconds
node stress-test.js 50 20  # 50 concurrent workers for 20 seconds
```

Each worker loops through a full **signup → login → create act → 4 reads** cycle, so it exercises the real write and read paths. The script prints throughput and p50/p95/p99 latency. On a typical laptop this MVP sustains ~1,000 req/s with zero errors. Reset the demo data afterward with `npm run seed-demo`.

> Windows shortcuts: double-click **Start MyKind.bat** to run the app, **Reset Demo Data.bat** to reseed, and **Stress Test.bat** to run a load test (while the app is running).

---

## Identity & validation rules

- **Members are identified by their cell phone** — required at sign-up and used as the unique MyKind ID.
- **Every entity has its own unique ID** (phone or registration / EIN), required when registering on the portal.
- **Members can validate other members' acts** in the app (🤝 Validate tab) as a witness, and see their validation history keyed by unique ID.
- **The Verification Portal is for organizations only** (companies, churches, nonprofits, etc.) — individuals validate in the member app.
