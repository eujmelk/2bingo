'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (err) {
  console.error('This app needs Node 22 or newer with node:sqlite built in.');
  throw err;
}

const DATA_DIR = process.env.DATA_DIR || '/data';
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'bingo.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  dealt_at TEXT,
  started_at TEXT,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  lang TEXT NOT NULL DEFAULT 'fr',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  submitted_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_targets (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, player_id)
);

CREATE TABLE IF NOT EXISTS card_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  ticked_at TEXT
);

CREATE TABLE IF NOT EXISTS ticks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  card_item_id INTEGER NOT NULL,
  event_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bingos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  UNIQUE (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_items_player ON card_items(player_id);
CREATE INDEX IF NOT EXISTS idx_ticks_game ON ticks(game_id, at);
CREATE INDEX IF NOT EXISTS idx_events_game ON events(game_id);
`);

const now = () => new Date().toISOString();

function makeToken() {
  // 20 chars of unambiguous base32, roughly 100 bits of entropy
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(20);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

const q = {
  currentGame: () => db.prepare('SELECT * FROM games ORDER BY id DESC LIMIT 1').get(),
  gameById: (id) => db.prepare('SELECT * FROM games WHERE id = ?').get(id),
  createGame: (name) =>
    db.prepare('INSERT INTO games (name, created_at) VALUES (?, ?)').run(name, now()),
  setGameStatus: (id, status, stampField) => {
    if (stampField) {
      db.prepare(`UPDATE games SET status = ?, ${stampField} = ? WHERE id = ?`).run(status, now(), id);
    } else {
      db.prepare('UPDATE games SET status = ? WHERE id = ?').run(status, id);
    }
  },
  players: (gameId) => db.prepare('SELECT * FROM players WHERE game_id = ? ORDER BY id').all(gameId),
  playerByToken: (token) => db.prepare('SELECT * FROM players WHERE token = ?').get(token),
  addPlayer: (gameId, name) =>
    db
      .prepare('INSERT INTO players (game_id, name, token, created_at) VALUES (?, ?, ?, ?)')
      .run(gameId, name, makeToken(), now()),
  renamePlayer: (id, name) => db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, id),
  rotateToken: (id) => db.prepare('UPDATE players SET token = ? WHERE id = ?').run(makeToken(), id),
  deletePlayer: (id) => db.prepare('DELETE FROM players WHERE id = ?').run(id),
  setLang: (id, lang) => db.prepare('UPDATE players SET lang = ? WHERE id = ?').run(lang, id),

  events: (gameId) => db.prepare('SELECT * FROM events WHERE game_id = ? ORDER BY id').all(gameId),
  addEvent: (gameId, text, difficulty, submittedBy) =>
    db
      .prepare('INSERT INTO events (game_id, text, difficulty, submitted_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(gameId, text, difficulty, submittedBy || null, now()),
  addTarget: (eventId, playerId) =>
    db.prepare('INSERT OR IGNORE INTO event_targets (event_id, player_id) VALUES (?, ?)').run(eventId, playerId),
  targets: (gameId) =>
    db
      .prepare(
        `SELECT et.event_id, et.player_id, p.name FROM event_targets et
         JOIN events e ON e.id = et.event_id
         JOIN players p ON p.id = et.player_id
         WHERE e.game_id = ?`
      )
      .all(gameId),
  deleteEvent: (id) => db.prepare('DELETE FROM events WHERE id = ?').run(id),
  clearEvents: (gameId) => db.prepare('DELETE FROM events WHERE game_id = ?').run(gameId),

  clearCards: (gameId) => {
    db.prepare('DELETE FROM card_items WHERE game_id = ?').run(gameId);
    db.prepare('DELETE FROM ticks WHERE game_id = ?').run(gameId);
    db.prepare('DELETE FROM bingos WHERE game_id = ?').run(gameId);
  },
  addCardItem: (gameId, playerId, eventId, position) =>
    db
      .prepare('INSERT INTO card_items (game_id, player_id, event_id, position) VALUES (?, ?, ?, ?)')
      .run(gameId, playerId, eventId, position),
  cardOf: (playerId) =>
    db
      .prepare(
        `SELECT ci.id, ci.position, ci.ticked_at, e.id AS event_id, e.text, e.difficulty
         FROM card_items ci JOIN events e ON e.id = ci.event_id
         WHERE ci.player_id = ? ORDER BY ci.position`
      )
      .all(playerId),
  itemById: (id) => db.prepare('SELECT * FROM card_items WHERE id = ?').get(id),
  setTicked: (id, at) => db.prepare('UPDATE card_items SET ticked_at = ? WHERE id = ?').run(at, id),
  logTick: (item, action, at) =>
    db
      .prepare('INSERT INTO ticks (game_id, player_id, card_item_id, event_id, action, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(item.game_id, item.player_id, item.id, item.event_id, action, at),
  auditLog: (gameId) =>
    db
      .prepare(
        `SELECT t.at, t.action, p.name AS player, e.text, e.difficulty
         FROM ticks t JOIN players p ON p.id = t.player_id JOIN events e ON e.id = t.event_id
         WHERE t.game_id = ? ORDER BY t.at DESC`
      )
      .all(gameId),
  recentTicks: (gameId, limit) =>
    db
      .prepare("SELECT at FROM ticks WHERE game_id = ? AND action = 'tick' ORDER BY at DESC LIMIT ?")
      .all(gameId, limit),

  requiredCounts: (playerId) =>
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN e.difficulty != 'bonus' THEN 1 ELSE 0 END) AS total,
           SUM(CASE WHEN e.difficulty != 'bonus' AND ci.ticked_at IS NOT NULL THEN 1 ELSE 0 END) AS done
         FROM card_items ci JOIN events e ON e.id = ci.event_id WHERE ci.player_id = ?`
      )
      .get(playerId),
  progressAll: (gameId) =>
    db
      .prepare(
        `SELECT p.id, p.name,
           SUM(CASE WHEN e.difficulty != 'bonus' THEN 1 ELSE 0 END) AS total,
           SUM(CASE WHEN e.difficulty != 'bonus' AND ci.ticked_at IS NOT NULL THEN 1 ELSE 0 END) AS done,
           MAX(ci.ticked_at) AS last_tick
         FROM players p LEFT JOIN card_items ci ON ci.player_id = p.id
         LEFT JOIN events e ON e.id = ci.event_id
         WHERE p.game_id = ? GROUP BY p.id ORDER BY p.id`
      )
      .all(gameId),
  addBingo: (gameId, playerId, at) =>
    db.prepare('INSERT OR IGNORE INTO bingos (game_id, player_id, at) VALUES (?, ?, ?)').run(gameId, playerId, at),
  removeBingo: (gameId, playerId) =>
    db.prepare('DELETE FROM bingos WHERE game_id = ? AND player_id = ?').run(gameId, playerId),
  bingos: (gameId) =>
    db
      .prepare(
        `SELECT b.at, p.id, p.name FROM bingos b JOIN players p ON p.id = b.player_id
         WHERE b.game_id = ? ORDER BY b.at ASC`
      )
      .all(gameId),
};

module.exports = { db, q, now, makeToken, DB_PATH, DATA_DIR };
