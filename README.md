# Capital tracker — multi-team accelerator edition

One deployment, one URL, used by every startup in your cohort. Each startup gets
its own private, shared tracker — teammates from the same startup see the same
data; teammates from a different startup never do.

- **Founders create a team** the first time someone from their startup signs up. This
  generates a unique team invite code.
- **Cofounders join that team** using the invite code — no separate accounts per
  startup to set up on your end.
- An optional **accelerator access code** (set by you) gates who can create a *new*
  team in the first place, so only your current cohort can spin one up. Joining an
  *existing* team only needs that team's own invite code — cofounders don't need the
  accelerator code.

---

## What you need (both free)

1. **Supabase** — free hosted Postgres database.
2. **Render** — free web hosting for the app itself.

Neither requires a credit card for the tiers used here.

---

## Step 1 — Create the database (Supabase)

1. Go to https://supabase.com and sign up (free).
2. Click **New project**. Give it any name, pick a database password (save it), pick the region closest to you.
3. Wait ~2 minutes for it to finish provisioning.
4. Go to **Project Settings → Database**. Under **Connection string**, choose the **URI** tab and copy it. It looks like:
   ```
   postgresql://postgres:[YOUR-PASSWORD]@db.xxxxxxxxxxxx.supabase.co:5432/postgres
   ```
5. Replace `[YOUR-PASSWORD]` with the database password you set in step 2. Save this full string — this is your `DATABASE_URL`.

You don't need to create any tables — the app creates them automatically the first time it starts (`teams`, `users`, `app_state`, plus a `session` table for logins).

---

## Step 2 — Put this code on GitHub

1. Go to https://github.com and sign up if you don't have an account.
2. Create a **new repository** (e.g. `capital-tracker`). Private is fine — Render can deploy from a private repo.
3. Upload every file in this folder to that repository (keep the `public/` folder structure intact — `public/index.html` needs to stay inside a folder called `public`). On the repo page, use **uploading an existing file**, drag everything in, and commit.

---

## Step 3 — Deploy it (Render)

1. Go to https://render.com and sign up (signing up with GitHub makes the next step easier).
2. Click **New → Web Service**, connect your GitHub account if prompted, and select the repository.
3. Fill in:
   - **Build command**: `npm install`
   - **Start command**: `npm start`
   - **Instance type**: Free
4. Under **Environment Variables**, add:
   | Key | Value |
   |---|---|
   | `DATABASE_URL` | the connection string from Step 1 |
   | `SESSION_SECRET` | any long random string (mash the keyboard) |
   | `ACCELERATOR_CODE` | a phrase you'll share with founders in your current cohort, e.g. `demo-day-2026` |
   | `ADMIN_PASSWORD` | a separate password just for you (accelerator staff) — see "Managing teams and access" below |
   | `NODE_ENV` | `production` |
5. Click **Create Web Service**. First deploy takes a few minutes.
6. You'll get a URL like `https://capital-tracker.onrender.com`. That's the one URL every team in the accelerator uses.

**Free tier note:** Render's free web service sleeps after 15 minutes without traffic and takes ~30–50 seconds to wake up on the next visit. Nothing is lost either way — all data lives in Supabase, not on Render.

---

## Step 4 — Roll it out to your cohort

Send every startup:
1. The one app URL.
2. Your `ACCELERATOR_CODE`.
3. Instructions: **the first founder from each startup clicks "Create a team,"** enters their startup name and the accelerator code, and gets a team invite code in return. They share that invite code with their cofounders, who click **"Join a team"** and use it.

Each startup's tracker — sources, communication logs, materials shared, raise target — is completely private to that team. No startup can see another's data, and there's no cross-team lookup anywhere in the app.

---

## Managing teams and access

Visit `/admin` on your deployed URL (e.g. `https://capital-tracker.onrender.com/admin`) —
a separate password-protected page just for accelerator staff. Founders never see or need this.

Set the password via the `ADMIN_PASSWORD` environment variable in Render (make it different
from `ACCELERATOR_CODE` — that one is meant to be shared with founders, this one isn't).

From `/admin` you can:
- See every team that's signed up, when, how many members, how many sources, and their raise target.
- Expand a team to see its members and remove any individual's login (their team's data is untouched).
- **Reset a team's data** — clears their sources and target back to empty, keeps their logins intact.
- **Delete a team entirely** — removes their tracker data and every teammate's login. Cannot be undone.

- **Rotate the accelerator code** any time in Render's Environment Variables. This only affects new team creation — existing teams and logins are unaffected.


---

## Running it on your own computer (optional, for testing)

```bash
npm install
cp .env.example .env
# edit .env and fill in DATABASE_URL, SESSION_SECRET, ACCELERATOR_CODE
npm start
```

Then open http://localhost:3000

---

## What's shared vs. isolated

- **Shared within a team**: every funding source, the raise target, communication logs, materials-shared info — one tracker per startup, visible to everyone on that startup's team.
- **Isolated between teams**: nothing is visible across teams. Every database query is scoped by team, not just filtered in the app — so there's no way for one team to see another's data even by accident.
- **Per-person**: just the login credentials (name, email, password) and which team they belong to.

If you'd like per-team roles (e.g. view-only vs. edit), or a way to move someone from one team to another, that's a reasonable next step — just ask.
