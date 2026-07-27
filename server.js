'use strict';

const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const { q, now, DB_PATH } = require('./src/db');
const { dealCards } = require('./src/deal');
const { parseEvents } = require('./src/csv');
const { ALL_TIERS, TIERS } = require('./src/i18n');
const views = require('./src/views');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || crypto.randomBytes(8).toString('hex');
if (!process.env.ADMIN_KEY) {
  console.log('\n  No ADMIN_KEY set. Using a temporary one for this run:\n  ' + ADMIN_KEY + '\n');
}

const BASE_URL = (process.env.BASE_URL || '').replace(/\/+$/, '');

// A BASE_URL such as https://go.example.com/bingo/ means every emitted URL has
// to carry the /bingo prefix, otherwise the browser asks the proxy for
// /static/app.css and the proxy has no idea that belongs to this container.
let BASE_PATH = process.env.BASE_PATH || '';
if (!BASE_PATH && BASE_URL) {
  try {
    BASE_PATH = new URL(BASE_URL).pathname;
  } catch (err) {
    console.warn('BASE_URL is not a valid URL, ignoring it: ' + BASE_URL);
  }
}
BASE_PATH = String(BASE_PATH).replace(/\/+$/, '');
if (BASE_PATH && !BASE_PATH.startsWith('/')) BASE_PATH = '/' + BASE_PATH;

const app = express();
const router = express.Router();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
router.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

function baseUrl(req) {
  if (BASE_URL) return BASE_URL;
  return `${req.protocol}://${req.get('host')}${BASE_PATH}`;
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  const hit = raw.split(';').map((c) => c.trim()).find((c) => c.startsWith(name + '='));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function requireAdmin(req, res, next) {
  const supplied = req.query.key || readCookie(req, 'bingo_admin') || req.get('x-admin-key');
  if (supplied && safeEqual(supplied, ADMIN_KEY)) {
    if (req.query.key) {
      res.setHeader('Set-Cookie', `bingo_admin=${encodeURIComponent(ADMIN_KEY)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
    }
    return next();
  }
  res.status(401).type('html').send(views.adminGate(BASE_PATH));
}

/* ------------------------------------------------------------------ player */

function targetsByEventMap(gameId) {
  const map = new Map();
  for (const t of q.targets(gameId)) {
    if (!map.has(t.event_id)) map.set(t.event_id, []);
    map.get(t.event_id).push({ id: t.player_id, name: t.name });
  }
  return map;
}

function cardPayload(player, game) {
  const targets = targetsByEventMap(game.id);
  const items = q.cardOf(player.id).map((row) => ({
    id: row.id,
    text: row.text,
    difficulty: row.difficulty,
    ticked: !!row.ticked_at,
    tickedAt: row.ticked_at,
    targets: (targets.get(row.event_id) || []).map((t) => t.name),
  }));
  const sections = ALL_TIERS.map((tier) => ({
    tier,
    items: items.filter((i) => i.difficulty === tier),
  })).filter((s) => s.items.length > 0);
  const required = items.filter((i) => i.difficulty !== 'bonus');
  const bonus = items.filter((i) => i.difficulty === 'bonus');
  return {
    sections,
    total: required.length,
    done: required.filter((i) => i.ticked).length,
    bonusTotal: bonus.length,
    bonusDone: bonus.filter((i) => i.ticked).length,
  };
}

function podiumPayload(game) {
  const bingos = q.bingos(game.id);
  const ranked = bingos.map((b, i) => ({ rank: i + 1, name: b.name, id: b.id, at: b.at, bingo: true }));
  if (game.status === 'ended') {
    const seen = new Set(ranked.map((r) => r.id));
    const rest = q
      .progressAll(game.id)
      .filter((p) => !seen.has(p.id))
      .sort((a, b) => (b.done || 0) - (a.done || 0) || String(a.last_tick || 'z').localeCompare(String(b.last_tick || 'z')));
    rest.forEach((p, i) => {
      ranked.push({ rank: ranked.length + 1, name: p.name, id: p.id, done: p.done || 0, total: p.total || 0, bingo: false });
    });
  }
  return ranked;
}

function feedPayload(game) {
  const scores = q.recentTicks(game.id, 30).map((t) => ({ type: 'score', at: t.at }));
  const bingos = q.bingos(game.id).map((b, i) => ({ type: 'bingo', at: b.at, name: b.name, rank: i + 1 }));
  return scores
    .concat(bingos)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)) || (a.type === 'bingo' ? -1 : 1))
    .slice(0, 25);
}

function statePayload(player, game) {
  return {
    ok: true,
    status: game.status,
    lang: player.lang,
    card: cardPayload(player, game),
    feed: feedPayload(game),
    podium: podiumPayload(game),
    serverTime: now(),
  };
}

router.get('/', (req, res) => {
  res.type('html').send(views.landing(BASE_PATH));
});

router.get('/p/:token', (req, res) => {
  const player = q.playerByToken(req.params.token);
  if (!player) return res.status(404).type('html').send(views.notFound(BASE_PATH));
  const game = q.gameById(player.game_id);
  res.type('html').send(views.playerPage({ player, game, state: statePayload(player, game), prefix: BASE_PATH }));
});

router.get('/p/:token/manifest.webmanifest', (req, res) => {
  const player = q.playerByToken(req.params.token);
  if (!player) return res.status(404).json({});
  res.type('application/manifest+json').send(JSON.stringify(views.manifest(player, baseUrl(req))));
});

router.get('/api/p/:token/state', (req, res) => {
  const player = q.playerByToken(req.params.token);
  if (!player) return res.status(404).json({ ok: false });
  const game = q.gameById(player.game_id);
  res.json(statePayload(player, game));
});

router.post('/api/p/:token/lang', (req, res) => {
  const player = q.playerByToken(req.params.token);
  if (!player) return res.status(404).json({ ok: false });
  const lang = req.body.lang === 'en' ? 'en' : 'fr';
  q.setLang(player.id, lang);
  res.json({ ok: true, lang });
});

router.post('/api/p/:token/tick', (req, res) => {
  const player = q.playerByToken(req.params.token);
  if (!player) return res.status(404).json({ ok: false });
  const game = q.gameById(player.game_id);
  if (game.status === 'draft') return res.status(409).json({ ok: false, reason: 'not_started' });
  if (game.status === 'ended') return res.status(409).json({ ok: false, reason: 'ended' });

  const item = q.itemById(Number(req.body.itemId));
  if (!item || item.player_id !== player.id) return res.status(403).json({ ok: false });

  const wanted = !!req.body.ticked;
  const at = now();
  if (wanted !== !!item.ticked_at) {
    q.setTicked(item.id, wanted ? at : null);
    q.logTick(item, wanted ? 'tick' : 'untick', at);
  }

  const counts = q.requiredCounts(player.id);
  if (counts.total > 0 && counts.done === counts.total) {
    q.addBingo(game.id, player.id, at);
  } else {
    q.removeBingo(game.id, player.id);
  }
  res.json(statePayload(player, game));
});

/* ------------------------------------------------------------------- admin */

router.get('/admin', requireAdmin, (req, res) => {
  const game = q.currentGame();
  res.type('html').send(views.adminPage({ game, base: baseUrl(req), prefix: BASE_PATH }));
});

router.get('/api/admin/state', requireAdmin, (req, res) => {
  const game = q.currentGame();
  if (!game) return res.json({ ok: true, game: null });
  const targets = targetsByEventMap(game.id);
  const players = q.players(game.id).map((p) => ({
    id: p.id,
    name: p.name,
    token: p.token,
    lang: p.lang,
    link: `${baseUrl(req)}/p/${p.token}`,
  }));
  const events = q.events(game.id).map((e) => ({
    id: e.id,
    text: e.text,
    difficulty: e.difficulty,
    author: e.submitted_by,
    targets: (targets.get(e.id) || []).map((t) => t.name),
  }));
  const poolByTier = {};
  for (const tier of ALL_TIERS) poolByTier[tier] = events.filter((e) => e.difficulty === tier).length;
  res.json({
    ok: true,
    game,
    players,
    events,
    poolByTier,
    progress: q.progressAll(game.id),
    podium: podiumPayload(game),
    log: q.auditLog(game.id).slice(0, 200),
    cardsDealt: players.some((p) => q.cardOf(p.id).length > 0),
    minRequired: players.length
      ? Math.min(...players.map((p) => q.cardOf(p.id).filter((i) => i.difficulty !== 'bonus').length))
      : 0,
  });
});

router.post('/api/admin/game', requireAdmin, (req, res) => {
  const name = String(req.body.name || '').trim() || 'Bingo';
  q.createGame(name);
  res.json({ ok: true });
});

router.post('/api/admin/players', requireAdmin, (req, res) => {
  const game = q.currentGame();
  if (!game) return res.status(400).json({ ok: false, reason: 'no_game' });
  const names = String(req.body.names || '')
    .split(/[\n,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const existing = new Set(q.players(game.id).map((p) => p.name.toLowerCase()));
  let added = 0;
  for (const name of names) {
    if (existing.has(name.toLowerCase())) continue;
    q.addPlayer(game.id, name);
    existing.add(name.toLowerCase());
    added++;
  }
  res.json({ ok: true, added });
});

router.post('/api/admin/player/:id/rotate', requireAdmin, (req, res) => {
  q.rotateToken(Number(req.params.id));
  res.json({ ok: true });
});

router.post('/api/admin/player/:id/delete', requireAdmin, (req, res) => {
  q.deletePlayer(Number(req.params.id));
  res.json({ ok: true });
});

router.post('/api/admin/events', requireAdmin, (req, res) => {
  const game = q.currentGame();
  if (!game) return res.status(400).json({ ok: false, reason: 'no_game' });
  if (game.status !== 'draft') return res.status(409).json({ ok: false, reason: 'locked' });

  const players = q.players(game.id);
  const { rows, warnings } = parseEvents(req.body.csv, players);
  if (req.body.replace) q.clearEvents(game.id);
  for (const row of rows) {
    const info = q.addEvent(game.id, row.text, row.difficulty, row.author);
    const eventId = Number(info.lastInsertRowid);
    for (const target of row.targets) q.addTarget(eventId, target.id);
  }
  res.json({ ok: true, imported: rows.length, warnings });
});

router.post('/api/admin/events/clear', requireAdmin, (req, res) => {
  const game = q.currentGame();
  if (game) {
    q.clearCards(game.id);
    q.clearEvents(game.id);
  }
  res.json({ ok: true });
});

router.post('/api/admin/deal', requireAdmin, (req, res) => {
  const game = q.currentGame();
  if (!game) return res.status(400).json({ ok: false, reason: 'no_game' });
  if (game.status !== 'draft') return res.status(409).json({ ok: false, reason: 'locked' });

  const players = q.players(game.id);
  const events = q.events(game.id);
  if (players.length < 2) return res.status(400).json({ ok: false, reason: 'need_players' });

  const targetSets = new Map();
  for (const t of q.targets(game.id)) {
    if (!targetSets.has(t.event_id)) targetSets.set(t.event_id, new Set());
    targetSets.get(t.event_id).add(t.player_id);
  }

  const { cards, perTier, undealable, leftovers } = dealCards(players, events, targetSets);
  q.clearCards(game.id);
  for (const [playerId, eventIds] of cards) {
    eventIds.forEach((eventId, i) => q.addCardItem(game.id, playerId, eventId, i));
  }
  q.setGameStatus(game.id, 'draft', 'dealt_at');
  res.json({
    ok: true,
    perTier,
    perCard: TIERS.reduce((sum, t) => sum + perTier[t], 0),
    bonusPerCard: perTier.bonus,
    bonusMax: perTier.bonusMax,
    undealable: undealable.map((e) => e.text),
    leftovers: leftovers.length,
  });
});

router.post('/api/admin/status', requireAdmin, (req, res) => {
  const game = q.currentGame();
  if (!game) return res.status(400).json({ ok: false });
  const wanted = String(req.body.status);
  if (!['draft', 'active', 'ended'].includes(wanted)) return res.status(400).json({ ok: false });
  const stamp = wanted === 'active' ? 'started_at' : wanted === 'ended' ? 'ended_at' : null;
  q.setGameStatus(game.id, wanted, stamp);
  res.json({ ok: true });
});

router.get('/admin/qr/:token.png', requireAdmin, async (req, res) => {
  const url = `${baseUrl(req)}/p/${req.params.token}`;
  const png = await QRCode.toBuffer(url, { width: 600, margin: 1, color: { dark: '#150F2E', light: '#FFFFFF' } });
  res.type('png').send(png);
});

router.get('/admin/export.csv', requireAdmin, (req, res) => {
  const game = q.currentGame();
  const rows = game ? q.auditLog(game.id) : [];
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const csv = ['horodatage,action,joueur,difficulte,evenement']
    .concat(rows.map((r) => [r.at, r.action, r.player, r.difficulty, r.text].map(esc).join(',')))
    .join('\n');
  res.type('text/csv').attachment('bingo-journal.csv').send('\ufeff' + csv);
});

router.get('/healthz', (req, res) => res.json({ ok: true }));

if (BASE_PATH) app.use(BASE_PATH, router);
app.use('/', router);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Bingo running on http://0.0.0.0:${PORT}  (database: ${DB_PATH})`);
  if (BASE_PATH) console.log(`Mounted at ${BASE_PATH} and at / (proxy may strip the prefix or not)`);
  if (BASE_URL) console.log(`Links handed to players: ${BASE_URL}/p/...`);
});
