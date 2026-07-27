(function () {
  'use strict';

  var P = window.__PREFIX__ || '';
  var root = document.getElementById('admin-root');
  var data = null;

  var SAMPLE = [
    'texte,difficulte,cibles,auteur',
    '"Jean se met à parler de baleines",probable,Jean,Marie',
    '"Sophie commande une troisième tournée",peu-probable,Sophie,Jean',
    '"Marc chante du Céline en karaoké",improbable,Marc,Sophie',
    '"Quelqu’un renverse un verre",bonus,,Marc',
  ].join('\n');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function toast(message) {
    var box = document.getElementById('toast');
    box.textContent = message;
    box.hidden = false;
    clearTimeout(box._timer);
    box._timer = setTimeout(function () { box.hidden = true; }, 3200);
  }

  function api(path, body) {
    return fetch(P + '/api/admin' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) { return r.json(); });
  }

  function load() {
    return api('/state').then(function (res) {
      data = res;
      render();
    });
  }

  function panel(title) {
    var p = el('section', 'panel');
    p.appendChild(el('h2', null, title));
    return p;
  }

  function render() {
    root.textContent = '';
    if (!data.game) return renderNoGame();

    document.getElementById('game-name').textContent = data.game.name;
    document.getElementById('status-chip').textContent = data.game.status;

    root.appendChild(statusPanel());
    root.appendChild(playersPanel());
    root.appendChild(eventsPanel());
    root.appendChild(dealPanel());
    root.appendChild(linksPanel());
    root.appendChild(boardPanel());
    root.appendChild(logPanel());
  }

  function renderNoGame() {
    var p = panel('Nouvelle partie');
    var input = el('input');
    input.type = 'text';
    input.placeholder = 'Nom de la soirée';
    var btn = el('button', 'btn', 'Créer');
    btn.onclick = function () {
      api('/game', { name: input.value }).then(load);
    };
    p.appendChild(input);
    p.appendChild(btn);
    root.appendChild(p);
  }

  function statusPanel() {
    var p = panel('Partie');
    var status = data.game.status;
    var line = el('p', null,
      status === 'draft'
        ? 'Préparation. Ajoute les joueurs, importe les événements, distribue les cartes, puis lance la partie.'
        : status === 'active'
        ? 'En cours. Les joueurs peuvent cocher.'
        : 'Terminée. Les coches sont bloquées et le classement complet est visible.');
    p.appendChild(line);

    var row = el('div', 'row');
    if (status === 'draft') {
      var start = el('button', 'btn', 'Lancer la partie');
      start.disabled = !data.cardsDealt || !data.minRequired;
      start.onclick = function () { api('/status', { status: 'active' }).then(load); };
      row.appendChild(start);
      if (!data.cardsDealt) {
        row.appendChild(el('span', 'warn', 'Distribue les cartes avant de lancer.'));
      } else if (!data.minRequired) {
        row.appendChild(el('span', 'warn', 'Au moins une carte n’a aucune case à cocher. Ajoute des événements, puis redistribue.'));
      }
    }
    if (status === 'active') {
      var end = el('button', 'btn ghost', 'Terminer la partie');
      end.onclick = function () {
        if (confirm('Terminer la partie ? Les joueurs ne pourront plus cocher.')) {
          api('/status', { status: 'ended' }).then(load);
        }
      };
      row.appendChild(end);
    }
    if (status === 'ended') {
      var reopen = el('button', 'btn ghost', 'Rouvrir');
      reopen.onclick = function () { api('/status', { status: 'active' }).then(load); };
      row.appendChild(reopen);
    }
    var fresh = el('button', 'btn ghost', 'Nouvelle partie');
    fresh.onclick = function () {
      var name = prompt('Nom de la nouvelle soirée');
      if (name) api('/game', { name: name }).then(load);
    };
    row.appendChild(fresh);
    p.appendChild(row);
    return p;
  }

  function playersPanel() {
    var p = panel('Joueurs (' + data.players.length + ')');
    if (data.game.status === 'draft') {
      var box = el('textarea');
      box.placeholder = 'Un nom par ligne';
      box.style.minHeight = '84px';
      var add = el('button', 'btn', 'Ajouter');
      add.onclick = function () {
        api('/players', { names: box.value }).then(function (r) {
          box.value = '';
          toast(r.added + ' joueur(s) ajouté(s)');
          load();
        });
      };
      p.appendChild(box);
      p.appendChild(add);
    }
    return p;
  }

  function eventsPanel() {
    var p = panel('Événements (' + data.events.length + ')');

    var counts = el('div', 'row');
    ['probable', 'peu_probable', 'improbable', 'bonus'].forEach(function (tier) {
      counts.appendChild(el('span', 'pill ' + tier, tier.replace('_', ' ') + ' : ' + (data.poolByTier[tier] || 0)));
    });
    p.appendChild(counts);

    if (data.game.status === 'draft') {
      var help = el('p', null, 'Colle un CSV avec une ligne d’en-tête. Colonnes acceptées : texte, difficulte, cibles, auteur. Les cibles sont des noms de joueurs séparés par des points-virgules.');
      p.appendChild(help);

      var box = el('textarea');
      box.placeholder = SAMPLE;
      p.appendChild(box);

      var replaceLabel = el('label', null, ' Remplacer les événements existants');
      var replace = el('input');
      replace.type = 'checkbox';
      replace.style.width = 'auto';
      replaceLabel.prepend(replace);
      replaceLabel.style.fontSize = '13px';
      p.appendChild(replaceLabel);

      var row = el('div', 'row');
      var imp = el('button', 'btn', 'Importer');
      imp.onclick = function () {
        api('/events', { csv: box.value, replace: replace.checked }).then(function (r) {
          if (r.warnings && r.warnings.length) r.warnings.forEach(function (w) { p.appendChild(el('p', 'warn', w)); });
          toast(r.imported + ' événement(s) importé(s)');
          box.value = '';
          load();
        });
      };
      var sample = el('button', 'btn ghost', 'Coller un exemple');
      sample.onclick = function () { box.value = SAMPLE; };
      var clear = el('button', 'btn ghost', 'Tout effacer');
      clear.onclick = function () {
        if (confirm('Effacer tous les événements et les cartes ?')) api('/events/clear', {}).then(load);
      };
      row.appendChild(imp);
      row.appendChild(sample);
      row.appendChild(clear);
      p.appendChild(row);
    }

    if (data.events.length) {
      var table = el('table');
      table.innerHTML = '<tr><th>Événement</th><th>Niveau</th><th>Cible</th><th>Par</th></tr>';
      data.events.forEach(function (e) {
        var tr = el('tr');
        tr.appendChild(el('td', null, e.text));
        var td = el('td');
        td.appendChild(el('span', 'pill ' + e.difficulty, e.difficulty.replace('_', ' ')));
        tr.appendChild(td);
        tr.appendChild(el('td', null, e.targets.join(', ')));
        tr.appendChild(el('td', null, e.author || ''));
        table.appendChild(tr);
      });
      var wrap = el('div', 'log');
      wrap.appendChild(table);
      p.appendChild(wrap);
    }
    return p;
  }

  function dealPanel() {
    var p = panel('Distribution');
    p.appendChild(el('p', null, 'Tirage au sort, jamais un événement qui te concerne, et le même nombre de cases par joueur dans chaque niveau. Le surplus reste dans la boîte. Vise au moins un événement par joueur dans chaque niveau, sinon les cartes sortent vides.'));
    if (data.game.status !== 'draft') {
      p.appendChild(el('p', 'warn', 'La partie est lancée, la distribution est verrouillée.'));
      return p;
    }
    var out = el('div');
    var btn = el('button', 'btn', data.cardsDealt ? 'Redistribuer' : 'Distribuer les cartes');
    btn.onclick = function () {
      if (data.cardsDealt && !confirm('Redistribuer efface les cartes et les coches actuelles. Continuer ?')) return;
      api('/deal', {}).then(function (r) {
        out.textContent = '';
        if (!r.ok) {
          out.appendChild(el('p', 'warn', r.reason === 'need_players' ? 'Il faut au moins deux joueurs.' : 'Distribution impossible.'));
          return;
        }
        var bonusText = r.bonusPerCard === r.bonusMax ? r.bonusPerCard + ' bonus' : 'de ' + r.bonusPerCard + ' à ' + r.bonusMax + ' bonus';
        out.appendChild(el(r.perCard ? 'p' : 'p', r.perCard ? 'ok' : 'warn', r.perCard
          ? r.perCard + ' cases par carte pour le bingo, plus ' + bonusText + '.'
          : 'Cartes vides. Il faut au moins autant d’événements que de joueurs dans chaque niveau, et un événement ne peut pas aller à quelqu’un qu’il cible.'));
        out.appendChild(el('p', null, 'Par niveau : ' + ['probable','peu_probable','improbable'].map(function (k) { return k.replace('_', ' ') + ' ' + r.perTier[k]; }).join(', ') + '. Surplus non distribué : ' + r.leftovers + '.'));
        r.undealable.forEach(function (text) {
          out.appendChild(el('p', 'warn', 'Non distribuable, tout le monde est ciblé : ' + text));
        });
        load();
      });
    };
    p.appendChild(btn);
    p.appendChild(out);
    return p;
  }

  function linksPanel() {
    var p = panel('Liens personnels');
    if (!data.players.length) {
      p.appendChild(el('p', null, 'Ajoute des joueurs pour générer leurs liens.'));
      return p;
    }
    p.appendChild(el('p', null, 'Envoie à chacun son lien, ou fais-le scanner son code. Sur iPhone : Partager, puis Sur l’écran d’accueil.'));
    var table = el('table');
    table.innerHTML = '<tr><th>Joueur</th><th>Lien</th><th>Code</th><th></th></tr>';
    data.players.forEach(function (pl) {
      var tr = el('tr');
      tr.appendChild(el('td', null, pl.name));
      var link = el('td', 'link', pl.link);
      link.onclick = function () {
        navigator.clipboard.writeText(pl.link).then(function () { toast('Lien copié'); });
      };
      tr.appendChild(link);
      var qrCell = el('td');
      var img = el('img', 'qr');
      img.src = P + '/admin/qr/' + pl.token + '.png';
      img.alt = 'QR ' + pl.name;
      qrCell.appendChild(img);
      tr.appendChild(qrCell);
      var actions = el('td');
      var rotate = el('button', 'btn ghost', 'Nouveau lien');
      rotate.style.fontSize = '11px';
      rotate.style.padding = '7px 10px';
      rotate.style.minHeight = '0';
      rotate.onclick = function () {
        if (confirm('Générer un nouveau lien pour ' + pl.name + ' ? L’ancien cessera de fonctionner.')) {
          api('/player/' + pl.id + '/rotate', {}).then(load);
        }
      };
      actions.appendChild(rotate);
      if (data.game.status === 'draft') {
        var del = el('button', 'btn ghost', 'Retirer');
        del.style.fontSize = '11px';
        del.style.padding = '7px 10px';
        del.style.minHeight = '0';
        del.style.marginLeft = '6px';
        del.onclick = function () {
          if (confirm('Retirer ' + pl.name + ' de la partie ?')) api('/player/' + pl.id + '/delete', {}).then(load);
        };
        actions.appendChild(del);
      }
      tr.appendChild(actions);
      table.appendChild(tr);
    });
    p.appendChild(table);
    return p;
  }

  function boardPanel() {
    var p = panel('Tableau de bord');
    var table = el('table');
    table.innerHTML = '<tr><th>Joueur</th><th>Avancement</th><th></th></tr>';
    data.progress.forEach(function (row) {
      var tr = el('tr');
      tr.appendChild(el('td', null, row.name));
      var td = el('td');
      var bar = el('div', 'bar');
      var fill = el('span');
      fill.style.width = row.total ? Math.round((row.done / row.total) * 100) + '%' : '0%';
      bar.appendChild(fill);
      td.appendChild(bar);
      tr.appendChild(td);
      tr.appendChild(el('td', null, (row.done || 0) + '/' + (row.total || 0)));
      table.appendChild(tr);
    });
    p.appendChild(table);

    if (data.podium.length) {
      p.appendChild(el('h2', null, 'Podium'));
      var ol = el('ol', 'podium');
      data.podium.forEach(function (row) {
        var li = el('li');
        li.appendChild(el('span', 'rank', row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : String(row.rank)));
        li.appendChild(el('span', 'who', row.name));
        li.appendChild(el('span', 'score', row.bingo ? new Date(row.at).toLocaleTimeString() : (row.done || 0) + '/' + (row.total || 0)));
        ol.appendChild(li);
      });
      p.appendChild(ol);
    }
    return p;
  }

  function logPanel() {
    var p = panel('Journal (' + data.log.length + ' dernières lignes)');
    var dl = el('a', 'btn ghost', 'Télécharger le CSV');
    dl.href = P + '/admin/export.csv';
    dl.style.display = 'inline-block';
    dl.style.textDecoration = 'none';
    p.appendChild(dl);

    var wrap = el('div', 'log');
    var table = el('table');
    table.innerHTML = '<tr><th>Heure</th><th>Joueur</th><th>Action</th><th>Événement</th></tr>';
    data.log.forEach(function (row) {
      var tr = el('tr');
      tr.appendChild(el('td', null, new Date(row.at).toLocaleString()));
      tr.appendChild(el('td', null, row.player));
      tr.appendChild(el('td', null, row.action === 'tick' ? 'coche' : 'retrait'));
      tr.appendChild(el('td', null, row.text));
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    p.appendChild(wrap);
    return p;
  }

  load();
  setInterval(function () { if (!document.hidden) load(); }, 15000);
})();
