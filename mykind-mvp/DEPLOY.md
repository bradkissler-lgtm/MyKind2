# Making MyKind live so others can demo

Your app is already deploy-ready: it listens on the host's port (`process.env.PORT`),
has a `start` script, and has **zero dependencies** (no build step).

Pick one of the two paths below.

---

## Option A — Quick live demo with a tunnel (fastest, ~5 min)

Best when **you** are hosting a live session. Keep the server running on your computer
and hand out a public link. Only reachable while your machine + server are running.

1. **Start MyKind** as usual (double-click `Start MyKind.bat`). Leave it running.
2. **Install ngrok**: download from https://ngrok.com/download, unzip, and run it.
   - Create a free ngrok account, copy your authtoken from the dashboard, and run once:
     `ngrok config add-authtoken YOUR_TOKEN`
3. **Expose the app** — open a second terminal and run:
   `ngrok http 4000`
4. ngrok prints a public URL like `https://abc123.ngrok-free.dev`. **Share that link.**
   - Members open the link directly; the portal is the link + `/portal`.
5. Stop sharing by closing the ngrok window. (Free accounts get one permanent dev URL.)

> Cloudflare Tunnel (`cloudflared`) is a free alternative that works the same way.

---

## Option B — Always-on hosting on Render (free, permanent link)

Best when you want **anyone to demo anytime** without your computer being on.
You get a permanent `https://your-app.onrender.com` URL.

**One-time setup — put the code on GitHub:**
1. Create a free account at https://github.com and a new **empty** repository
   (e.g., `mykind-mvp`), set to Public or Private.
2. Upload the contents of this `mykind-mvp` folder to that repo
   (GitHub's "uploading an existing file" drag-and-drop works, or use GitHub Desktop).

**Deploy on Render:**
1. Create a free account at https://render.com and click **New → Web Service**.
2. Connect your GitHub and pick the `mykind-mvp` repo.
3. Render auto-detects Node. Confirm:
   - **Build Command:** *(leave blank — no build needed)*
   - **Start Command:** `node server.js`
   - **Instance Type:** Free
4. Click **Create Web Service**. In ~1–2 minutes you get a live URL. Share it.
   - Portal is that URL + `/portal`.

**Good to know on the free tier:**
- It **sleeps after 15 min idle** and takes ~1 minute to wake on the next visit.
- The filesystem is **ephemeral**: `data/db.json` resets to the seeded demo on each
  restart/redeploy. For a demo this is usually a feature (clean slate). To make data
  persist, add a Render **Persistent Disk** mounted at the `data/` folder (paid add-on).

---

## Before you share publicly — this is a demo, not production

- **No real security:** login is email-only (no passwords); anyone with the link can
  sign in as any seeded account. Don't enter real private data.
- **Shared data:** everyone using the link hits the same instance and shares the same data.
- **Reset anytime:** locally, stop the server and run `node server.js --seed-demo`
  (or `Reset Demo Data.bat`). On Render, a restart resets it automatically.

Real authentication, a proper database, and access controls are the Phase 1 items in the
Software & Technology Evaluation.
