(function () {
  'use strict';

  var P = window.__PREFIX__ || '';
  var DICT = window.__DICT__;
  var TOKEN = window.__TOKEN__;
  var state = window.__STATE__;
  var lang = state.lang === 'en' ? 'en' : 'fr';
  var pendingItem = null;
  var lastBingoSeen = null;
  var seenBingoOwn = false;

  var BLOB =
    'M96 22c14 6 26 18 28 33 2 15-6 30-17 41-11 11-25 18-40 17-15-1-30-10-38-23C21 77 20 60 27 47 34 34 49 26 64 22c11-3 21-4 32 0z';

  function t(key) {
    return DICT[lang][key];
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function applyStaticText() {
    document.querySelectorAll('[data-t]').forEach(function (node) {
      node.textContent = t(node.dataset.t);
    });
    document.getElementById('lang-toggle').textContent = t('langLabel');
    document.documentElement.lang = lang;
  }

  function ago(iso) {
    var mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 1) return t('justNow');
    if (mins < 60) return mins + ' ' + t('minutesAgo');
    return Math.floor(mins / 60) + ' ' + t('hoursAgo');
  }

  function clock(iso) {
    var d = new Date(iso);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /* ------------------------------------------------------------- render */

  function renderCard() {
    var root = document.getElementById('card');
    root.textContent = '';

    if (state.status === 'draft' || !state.card.sections.length) {
      root.appendChild(el('p', 'empty-state', t('notReady')));
      renderProgress();
      return;
    }

    state.card.sections.forEach(function (section) {
      var wrap = el('section', 'tier-section');
      wrap.dataset.tier = section.tier;

      var head = el('div', 'tier-head');
      head.appendChild(el('span', 'tier-title', DICT[lang].tiers[section.tier]));
      var done = section.items.filter(function (i) { return i.ticked; }).length;
      head.appendChild(el('span', 'tier-count', done + '/' + section.items.length));
      wrap.appendChild(head);
      wrap.appendChild(el('p', 'tier-hint', DICT[lang].tierHint[section.tier]));

      section.items.forEach(function (item) {
        wrap.appendChild(square(item));
      });
      root.appendChild(wrap);
    });

    renderProgress();
  }

  function square(item) {
    var btn = el('button', 'sq' + (item.ticked ? ' on' : ''));
    btn.type = 'button';
    btn.dataset.id = item.id;
    btn.setAttribute('aria-pressed', item.ticked ? 'true' : 'false');
    if (state.status === 'ended') btn.disabled = true;
    btn.style.setProperty('--rot', (item.id * 37) % 40 - 20 + 'deg');

    if (item.targets.length) {
      var bubbles = el('div', 'bubbles');
      item.targets.forEach(function (name) {
        bubbles.appendChild(el('span', 'bub', name));
      });
      btn.appendChild(bubbles);
    }

    btn.appendChild(el('p', 'event', item.text));

    if (item.ticked && item.tickedAt) {
      btn.appendChild(el('span', 'time', clock(item.tickedAt)));
    }

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'stamp');
    svg.setAttribute('viewBox', '0 0 150 130');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', BLOB);
    svg.appendChild(p);
    btn.appendChild(svg);

    btn.addEventListener('click', function () {
      if (item.ticked) askUndo(item);
      else send(item, true);
    });
    return btn;
  }

  function renderProgress() {
    var dots = document.getElementById('dots');
    dots.textContent = '';
    var flat = [];
    state.card.sections.forEach(function (s) {
      if (s.tier === 'bonus') return;
      s.items.forEach(function (i) { flat.push({ tier: s.tier, ticked: i.ticked }); });
    });
    flat.forEach(function (i) {
      var d = el('span', 'dot' + (i.ticked ? ' on' : ''));
      d.style.setProperty('--ink', 'var(--' + inkVar(i.tier) + ')');
      dots.appendChild(d);
    });
    document.getElementById('count').textContent = state.card.done + '/' + state.card.total;
  }

  function inkVar(tier) {
    return tier === 'probable' ? 'mint' : tier === 'peu_probable' ? 'tangerine' : tier === 'improbable' ? 'magenta' : 'gold';
  }

  function renderTicker() {
    var box = document.getElementById('ticker');
    box.textContent = '';
    box.appendChild(el('span', 'pip'));
    if (state.status === 'ended') {
      box.appendChild(el('span', null, t('gameEnded') + ' 🏁'));
      return;
    }
    var latest = state.feed[0];
    if (!latest) {
      box.appendChild(el('span', null, t('feedEmpty')));
      return;
    }
    var line =
      latest.type === 'bingo'
        ? latest.name + ' ' + t('feedBingo') + ' 🎉'
        : t('feedScored') + ' 🎯';
    box.appendChild(el('span', null, line + ', ' + ago(latest.at)));
  }

  function renderPodium() {
    var list = document.getElementById('podium-list');
    list.textContent = '';
    if (!state.podium.length) {
      list.appendChild(el('li', 'empty', t('noPodium')));
      return;
    }
    state.podium.forEach(function (row) {
      var li = el('li');
      li.appendChild(el('span', 'rank', row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : String(row.rank)));
      li.appendChild(el('span', 'who', row.name));
      li.appendChild(el('span', 'score', row.bingo ? clock(row.at) : (row.done || 0) + '/' + (row.total || 0)));
      list.appendChild(li);
    });
  }

  function renderAll() {
    applyStaticText();
    renderCard();
    renderTicker();
    renderPodium();
    checkBingo();
  }

  /* ------------------------------------------------------------ actions */

  function toast(message) {
    var box = document.getElementById('toast');
    box.textContent = message;
    box.hidden = false;
    clearTimeout(box._timer);
    box._timer = setTimeout(function () { box.hidden = true; }, 2600);
  }

  function applyState(next) {
    state = next;
    renderAll();
  }

  function send(item, ticked) {
    // Optimistic: stamp first, reconcile with the server right after.
    item.ticked = ticked;
    item.tickedAt = ticked ? new Date().toISOString() : null;
    recount();
    renderCard();
    if (ticked && navigator.vibrate) navigator.vibrate(12);

    fetch(P + '/api/p/' + TOKEN + '/tick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: item.id, ticked: ticked }),
    })
      .then(function (r) {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then(applyState)
      .catch(function () {
        item.ticked = !ticked;
        recount();
        renderCard();
        toast(t('error'));
      });
  }

  function recount() {
    var required = [];
    state.card.sections.forEach(function (s) {
      if (s.tier !== 'bonus') required = required.concat(s.items);
    });
    state.card.done = required.filter(function (i) { return i.ticked; }).length;
    state.card.total = required.length;
  }

  function askUndo(item) {
    pendingItem = item;
    document.getElementById('confirm').hidden = false;
  }

  function checkBingo() {
    if (state.card.total === 0) return;
    var mine = state.card.done === state.card.total;
    if (mine && !seenBingoOwn) {
      seenBingoOwn = true;
      showBingo();
    }
    if (!mine) seenBingoOwn = false;

    var bingo = state.feed.filter(function (f) { return f.type === 'bingo'; })[0];
    if (bingo && bingo.at !== lastBingoSeen) {
      if (lastBingoSeen !== null && !mine) toast(bingo.name + ' ' + t('feedBingo') + ' 🎉');
      lastBingoSeen = bingo.at;
    }
  }

  function showBingo() {
    var overlay = document.getElementById('bingo-overlay');
    var mine = state.podium.filter(function (p) { return p.name === window.__NAME__; })[0];
    document.getElementById('bingo-rank').textContent = mine ? t('bingoRank') + ' ' + mine.rank : '';
    var blots = overlay.querySelector('.blots');
    blots.textContent = '';
    ['--magenta', '--mint', '--tangerine', '--gold'].forEach(function (color, i) {
      var s = el('span');
      s.style.background = 'var(' + color + ')';
      s.style.left = 8 + i * 22 + '%';
      s.style.top = i % 2 ? '8%' : '62%';
      s.style.animationDelay = i * 70 + 'ms';
      blots.appendChild(s);
    });
    overlay.hidden = false;
    if (navigator.vibrate) navigator.vibrate([18, 60, 18, 60, 40]);
  }

  function poll() {
    fetch(P + '/api/p/' + TOKEN + '/state')
      .then(function (r) { return r.json(); })
      .then(function (next) {
        if (next && next.ok) applyState(next);
      })
      .catch(function () {});
  }

  /* -------------------------------------------------------------- wiring */

  document.getElementById('lang-toggle').addEventListener('click', function () {
    lang = lang === 'fr' ? 'en' : 'fr';
    renderAll();
    fetch(P + '/api/p/' + TOKEN + '/lang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: lang }),
    }).catch(function () {});
  });

  document.getElementById('podium-open').addEventListener('click', function () {
    renderPodium();
    document.getElementById('podium-sheet').hidden = false;
  });
  document.getElementById('podium-close').addEventListener('click', function () {
    document.getElementById('podium-sheet').hidden = true;
  });
  document.getElementById('podium-sheet').addEventListener('click', function (e) {
    if (e.target === this) this.hidden = true;
  });

  document.getElementById('confirm-no').addEventListener('click', function () {
    pendingItem = null;
    document.getElementById('confirm').hidden = true;
  });
  document.getElementById('confirm-yes').addEventListener('click', function () {
    if (pendingItem) send(pendingItem, false);
    pendingItem = null;
    document.getElementById('confirm').hidden = true;
  });

  document.getElementById('bingo-close').addEventListener('click', function () {
    document.getElementById('bingo-overlay').hidden = true;
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) poll();
  });

  renderAll();
  lastBingoSeen = (state.feed.filter(function (f) { return f.type === 'bingo'; })[0] || {}).at || null;
  setInterval(poll, 12000);
})();
