'use strict';

const { ALL_TIERS } = require('./i18n');

const HEADER_ALIASES = {
  text: ['text', 'texte', 'event', 'evenement', 'événement', 'description'],
  difficulty: ['difficulty', 'difficulte', 'difficulté', 'niveau', 'categorie', 'catégorie'],
  targets: ['targets', 'target', 'cible', 'cibles', 'joueur', 'joueurs', 'about', 'concerne'],
  author: ['author', 'submitted_by', 'submittedby', 'auteur', 'soumis_par', 'par', 'from'],
};

const DIFF_ALIASES = {
  probable: ['probable', 'likely', 'facile', 'easy', 'p'],
  peu_probable: ['peu probable', 'peu-probable', 'peu_probable', 'unlikely', 'moyen', 'medium', 'pp'],
  improbable: ['improbable', 'unlikely+', 'long shot', 'longshot', 'difficile', 'hard', 'i'],
  bonus: ['bonus', 'extra', 'b'],
};

function stripAccents(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalize(s) {
  return stripAccents(String(s || '').trim().toLowerCase()).replace(/[\s_-]+/g, ' ');
}

function detectDelimiter(line) {
  const counts = [',', ';', '\t', '|'].map((d) => [d, line.split(d).length]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 1 ? counts[0][0] : ',';
}

function splitLine(line, delimiter) {
  const out = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      out.push(field);
      field = '';
    } else {
      field += c;
    }
  }
  out.push(field);
  return out.map((f) => f.trim());
}

function matchDifficulty(raw) {
  const n = normalize(raw);
  for (const tier of ALL_TIERS) {
    if (DIFF_ALIASES[tier].some((alias) => normalize(alias) === n)) return tier;
  }
  return null;
}

function matchColumn(header) {
  const n = normalize(header);
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((alias) => normalize(alias) === n)) return key;
  }
  return null;
}

/**
 * Parses pasted CSV into rows. The first line must name the columns.
 * Returns { rows, warnings } where each row is { text, difficulty, targets[], author }.
 */
function parseEvents(raw, playerNames) {
  const warnings = [];
  const lines = String(raw || '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { rows: [], warnings: ['Il faut une ligne d’en-tête puis au moins un événement.'] };

  const delimiter = detectDelimiter(lines[0]);
  const header = splitLine(lines[0], delimiter).map(matchColumn);
  if (!header.includes('text') || !header.includes('difficulty')) {
    return {
      rows: [],
      warnings: ['En-tête introuvable. Il faut au minimum les colonnes texte et difficulté.'],
    };
  }

  const byNormalizedName = new Map(playerNames.map((p) => [normalize(p.name), p]));
  const rows = [];

  lines.slice(1).forEach((line, index) => {
    const cells = splitLine(line, delimiter);
    const row = { text: '', difficulty: '', targets: [], author: '' };
    header.forEach((key, i) => {
      if (!key) return;
      const value = cells[i] || '';
      if (key === 'targets') {
        row.targets = value
          .split(/[;/&+]|,| et | and /i)
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        row[key === 'author' ? 'author' : key] = value;
      }
    });

    const lineNo = index + 2;
    if (!row.text) {
      warnings.push(`Ligne ${lineNo} ignorée, texte vide.`);
      return;
    }
    const tier = matchDifficulty(row.difficulty);
    if (!tier) {
      warnings.push(`Ligne ${lineNo} ignorée, difficulté « ${row.difficulty} » non reconnue.`);
      return;
    }
    const resolved = [];
    for (const name of row.targets) {
      const player = byNormalizedName.get(normalize(name));
      if (player) resolved.push(player);
      else warnings.push(`Ligne ${lineNo}, joueur « ${name} » inconnu, cible ignorée.`);
    }
    rows.push({ text: row.text, difficulty: tier, targets: resolved, author: row.author });
  });

  return { rows, warnings };
}

module.exports = { parseEvents, normalize };
