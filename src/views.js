'use strict';

const { DICT } = require('./i18n');

const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const json = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

const head = (title, prefix = '', extra = '') => `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#150F2E">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<link rel="apple-touch-icon" href="${prefix}/static/icon-180.png">
<link rel="icon" href="${prefix}/static/icon-192.png">
<link rel="stylesheet" href="${prefix}/static/app.css">
${extra}
</head>`;

function landing(prefix = '') {
  return `${head('Bingo', prefix)}
<body class="plain">
  <main class="centered">
    <div class="mark">B</div>
    <h1 class="display">Bingo</h1>
    <p class="lede">Ouvre le lien personnel que ton hôte t’a envoyé. Il n’y a rien à voir ici. 🎯</p>
    <p class="lede en">Open the personal link your host sent you. Nothing to see here.</p>
  </main>
</body></html>`;
}

function notFound(prefix = '') {
  return `${head('Bingo', prefix)}
<body class="plain">
  <main class="centered">
    <div class="mark">?</div>
    <h1 class="display">Lien inconnu</h1>
    <p class="lede">Ce lien ne mène à aucune carte. Demande à ton hôte de t’en renvoyer un.</p>
    <p class="lede en">This link has no card behind it. Ask your host to send you a new one.</p>
  </main>
</body></html>`;
}

function adminGate(prefix = '') {
  return `${head('Bingo', prefix)}
<body class="plain">
  <main class="centered">
    <div class="mark">B</div>
    <h1 class="display">Console</h1>
    <p class="lede">Ajoute ta clé à l’adresse, comme ceci : <code>/admin?key=...</code></p>
  </main>
</body></html>`;
}

function playerPage({ player, game, state, prefix = '' }) {
  const extra = `<link rel="manifest" href="${prefix}/p/${esc(player.token)}/manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="Bingo">`;
  return `${head('Bingo ' + player.name, prefix, extra)}
<body>
  <div class="glow" aria-hidden="true"></div>

  <header class="topbar">
    <div class="identity">
      <span class="eyebrow" data-t="yourCard"></span>
      <h1 class="display name">${esc(player.name)}</h1>
    </div>
    <div class="topbar-actions">
      <button class="chip" id="podium-open" aria-label="Podium">🏆</button>
      <button class="chip" id="lang-toggle">EN</button>
    </div>
  </header>

  <div class="progress-wrap">
    <div class="dots" id="dots" aria-hidden="true"></div>
    <div class="counter">
      <span class="mono" id="count">0/0</span>
      <span class="label" data-t="progress"></span>
    </div>
  </div>

  <div class="ticker" id="ticker" aria-live="polite"></div>

  <main id="card"></main>

  <footer class="foot">
    <p class="fine" data-t="privacy"></p>
  </footer>

  <div class="sheet" id="podium-sheet" hidden>
    <div class="sheet-body">
      <h2 class="display" data-t="podium"></h2>
      <ol id="podium-list" class="podium"></ol>
      <button class="btn ghost" id="podium-close">OK</button>
    </div>
  </div>

  <div class="confirm" id="confirm" hidden>
    <div class="confirm-body">
      <p class="confirm-q" data-t="undoQuestion"></p>
      <div class="confirm-actions">
        <button class="btn ghost" id="confirm-no" data-t="keep"></button>
        <button class="btn danger" id="confirm-yes" data-t="remove"></button>
      </div>
    </div>
  </div>

  <div class="bingo-overlay" id="bingo-overlay" hidden>
    <div class="bingo-inner">
      <div class="blots" aria-hidden="true"></div>
      <h2 class="display huge" data-t="bingoTitle"></h2>
      <p class="bingo-sub" data-t="bingoSub"></p>
      <p class="bingo-rank mono" id="bingo-rank"></p>
      <button class="btn" id="bingo-close">✕</button>
    </div>
  </div>

  <div class="toast" id="toast" hidden></div>

  <script>
    window.__DICT__ = ${json(DICT)};
    window.__STATE__ = ${json(state)};
    window.__TOKEN__ = ${json(player.token)};
    window.__NAME__ = ${json(player.name)};
    window.__PREFIX__ = ${json(prefix)};
  </script>
  <script src="${prefix}/static/player.js"></script>
</body></html>`;
}

function manifest(player, base) {
  return {
    name: 'Bingo ' + player.name,
    short_name: 'Bingo',
    start_url: `${base}/p/${player.token}`,
    scope: `${base}/p/${player.token}`,
    display: 'standalone',
    background_color: '#150F2E',
    theme_color: '#150F2E',
    icons: [
      { src: `${base}/static/icon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${base}/static/icon-512.png`, sizes: '512x512', type: 'image/png' },
    ],
  };
}

function adminPage({ base, prefix = '' }) {
  return `${head('Bingo, console', prefix)}
<body class="admin">
  <div class="glow" aria-hidden="true"></div>
  <header class="topbar">
    <div class="identity">
      <span class="eyebrow">Console</span>
      <h1 class="display name" id="game-name">Bingo</h1>
    </div>
    <div class="topbar-actions">
      <span class="chip" id="status-chip">draft</span>
    </div>
  </header>
  <main id="admin-root" class="admin-main"></main>
  <div class="toast" id="toast" hidden></div>
  <script>window.__BASE__ = ${json(base)}; window.__PREFIX__ = ${json(prefix)};</script>
  <script src="${prefix}/static/admin.js"></script>
</body></html>`;
}

module.exports = { landing, notFound, adminGate, playerPage, adminPage, manifest, esc };
