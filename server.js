require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcryptjs');
const { pool, initSchema } = require('./db');

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

app.use(session({
  store: new pgSession({ pool, tableName: 'session', createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'change-me-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000
  }
}));

function requireAuth(req, res, next) {
  if (req.session && req.session.userId && req.session.teamId) return next();
  return res.status(401).json({ error: 'Not signed in.' });
}

function generateInviteCode() {
  // e.g. "K7QX-2M4P" -- short, easy to read aloud or type, avoids ambiguous chars (0/O, 1/I).
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = () => Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  return `${part()}-${part()}`;
}

// ---------- Auth ----------

// Create a brand-new team workspace (first founder from a startup).
app.post('/api/register/create-team', async (req, res) => {
  try {
    const { name, email, password, teamName, accessCode } = req.body || {};
    const requiredAccessCode = process.env.ACCELERATOR_CODE;
    if (requiredAccessCode && accessCode !== requiredAccessCode) {
      return res.status(400).json({ error: 'That access code is incorrect.' });
    }
    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({ error: 'Name, email, and a password of at least 8 characters are required.' });
    }
    if (!teamName || !teamName.trim()) {
      return res.status(400).json({ error: 'Enter your startup or team name.' });
    }
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'An account with that email already exists.' });
    }

    let inviteCode;
    for (let attempt = 0; attempt < 5; attempt++) {
      inviteCode = generateInviteCode();
      const clash = await pool.query('SELECT id FROM teams WHERE invite_code = $1', [inviteCode]);
      if (clash.rows.length === 0) break;
    }

    const teamResult = await pool.query(
      'INSERT INTO teams (name, invite_code) VALUES ($1, $2) RETURNING id, name, invite_code',
      [teamName.trim(), inviteCode]
    );
    const team = teamResult.rows[0];

    const hash = await bcrypt.hash(password, 10);
    const userResult = await pool.query(
      'INSERT INTO users (team_id, name, email, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, name, email',
      [team.id, name, email.toLowerCase(), hash]
    );
    const user = userResult.rows[0];

    req.session.userId = user.id;
    req.session.userName = user.name;
    req.session.teamId = team.id;
    req.session.teamName = team.name;

    res.json({
      user: { id: user.id, name: user.name, email: user.email },
      team: { id: team.id, name: team.name, inviteCode: team.invite_code }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong creating your team.' });
  }
});

// Join an existing team workspace (cofounders/teammates).
app.post('/api/register/join-team', async (req, res) => {
  try {
    const { name, email, password, teamInviteCode } = req.body || {};
    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({ error: 'Name, email, and a password of at least 8 characters are required.' });
    }
    if (!teamInviteCode || !teamInviteCode.trim()) {
      return res.status(400).json({ error: 'Enter your team\u2019s invite code.' });
    }
    const teamResult = await pool.query(
      'SELECT id, name, invite_code FROM teams WHERE invite_code = $1',
      [teamInviteCode.trim().toUpperCase()]
    );
    const team = teamResult.rows[0];
    if (!team) {
      return res.status(400).json({ error: 'That invite code doesn\u2019t match any team. Double-check it with your teammate.' });
    }
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'An account with that email already exists.' });
    }
    const hash = await bcrypt.hash(password, 10);
    const userResult = await pool.query(
      'INSERT INTO users (team_id, name, email, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, name, email',
      [team.id, name, email.toLowerCase(), hash]
    );
    const user = userResult.rows[0];

    req.session.userId = user.id;
    req.session.userName = user.name;
    req.session.teamId = team.id;
    req.session.teamName = team.name;

    res.json({
      user: { id: user.id, name: user.name, email: user.email },
      team: { id: team.id, name: team.name, inviteCode: team.invite_code }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong joining that team.' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.password_hash, t.id AS team_id, t.name AS team_name, t.invite_code
       FROM users u JOIN teams t ON t.id = u.team_id
       WHERE u.email = $1`,
      [email.toLowerCase()]
    );
    const row = result.rows[0];
    if (!row) return res.status(401).json({ error: 'Incorrect email or password.' });
    const ok = await bcrypt.compare(password, row.password_hash);
    if (!ok) return res.status(401).json({ error: 'Incorrect email or password.' });

    req.session.userId = row.id;
    req.session.userName = row.name;
    req.session.teamId = row.team_id;
    req.session.teamName = row.team_name;

    res.json({
      user: { id: row.id, name: row.name, email: row.email },
      team: { id: row.team_id, name: row.team_name, inviteCode: row.invite_code }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong signing you in.' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    user: { id: req.session.userId, name: req.session.userName },
    team: { id: req.session.teamId, name: req.session.teamName }
  });
});

// ---------- Shared, team-scoped state (sources / target) ----------
// Everyone on the SAME team reads and writes the same rows. Different teams
// never see each other's data -- every query is scoped by team_id.

const ALLOWED_KEYS = new Set(['sources', 'target']);

app.get('/api/state/:key', requireAuth, async (req, res) => {
  const { key } = req.params;
  if (!ALLOWED_KEYS.has(key)) return res.status(400).json({ error: 'Unknown key.' });
  try {
    const result = await pool.query(
      'SELECT value, updated_at, updated_by FROM app_state WHERE team_id = $1 AND key = $2',
      [req.session.teamId, key]
    );
    const row = result.rows[0];
    res.json({
      value: row ? row.value : null,
      updatedAt: row ? row.updated_at : null,
      updatedBy: row ? row.updated_by : null
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not read data.' });
  }
});

app.put('/api/state/:key', requireAuth, async (req, res) => {
  const { key } = req.params;
  if (!ALLOWED_KEYS.has(key)) return res.status(400).json({ error: 'Unknown key.' });
  const { value } = req.body || {};
  try {
    await pool.query(
      `INSERT INTO app_state (team_id, key, value, updated_at, updated_by)
       VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (team_id, key) DO UPDATE SET value = $3, updated_at = now(), updated_by = $4`,
      [req.session.teamId, key, JSON.stringify(value), req.session.userName || 'someone']
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not save data.' });
  }
});

// ---------- Admin (accelerator staff, not tied to any team) ----------

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ error: 'Not signed in as admin.' });
}

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  const required = process.env.ADMIN_PASSWORD;
  if (!required) {
    return res.status(500).json({ error: 'Admin access is not configured on this deployment.' });
  }
  if (password !== required) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  req.session.isAdmin = true;
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.isAdmin = false;
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({ ok: true });
});

app.get('/api/admin/teams', requireAdmin, async (req, res) => {
  try {
    const teams = await pool.query(`
      SELECT t.id, t.name, t.invite_code, t.created_at,
             COUNT(u.id) AS member_count
      FROM teams t
      LEFT JOIN users u ON u.team_id = t.id
      GROUP BY t.id
      ORDER BY t.created_at DESC
    `);
    const states = await pool.query(`SELECT team_id, key, value, updated_at FROM app_state`);
    const stateByTeam = {};
    states.rows.forEach(row => {
      stateByTeam[row.team_id] = stateByTeam[row.team_id] || {};
      stateByTeam[row.team_id][row.key] = { value: row.value, updatedAt: row.updated_at };
    });
    const result = teams.rows.map(t => {
      const state = stateByTeam[t.id] || {};
      const sources = Array.isArray(state.sources && state.sources.value) ? state.sources.value : [];
      return {
        id: t.id,
        name: t.name,
        inviteCode: t.invite_code,
        createdAt: t.created_at,
        memberCount: Number(t.member_count),
        sourceCount: sources.length,
        target: (state.target && typeof state.target.value === 'number') ? state.target.value : null,
        lastUpdatedAt: state.sources ? state.sources.updatedAt : null
      };
    });
    res.json({ teams: result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load teams.' });
  }
});

app.get('/api/admin/teams/:id/members', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, email, created_at FROM users WHERE team_id = $1 ORDER BY created_at ASC',
      [req.params.id]
    );
    res.json({ members: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load members.' });
  }
});

app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  try {
    await pool.query('DELETE FROM users WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not remove that person.' });
  }
});

app.post('/api/admin/teams/:id/reset-data', requireAdmin, async (req, res) => {
  try {
    await pool.query('DELETE FROM app_state WHERE team_id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not reset that team\u2019s data.' });
  }
});

app.delete('/api/admin/teams/:id', requireAdmin, async (req, res) => {
  try {
    const teamId = req.params.id;
    await pool.query('DELETE FROM app_state WHERE team_id = $1', [teamId]);
    await pool.query('DELETE FROM users WHERE team_id = $1', [teamId]);
    await pool.query('DELETE FROM teams WHERE id = $1', [teamId]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete that team.' });
  }
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// ---------- Static frontend ----------
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;

initSchema()
  .then(() => {
    app.listen(PORT, () => console.log(`Capital tracker listening on port ${PORT}`));
  })
  .catch((err) => {
    console.error('Failed to initialize database schema:', err);
    process.exit(1);
  });
