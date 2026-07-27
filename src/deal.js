'use strict';

const { ALL_TIERS } = require('./i18n');

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Deals a shared pool of events into one card per player.
 *
 * Rules, in order of priority:
 *  1. A player never receives an event that targets them.
 *  2. Every event lands on at most one card, so a tick is never ambiguous.
 *  3. Cards hold the same number of events in every tier. Leftovers stay undealt.
 *
 * Returns { cards: Map(playerId -> [eventId]), perTier, undealable, leftovers }.
 */
function dealCards(players, events, targetsByEvent) {
  const cards = new Map(players.map((p) => [p.id, []]));
  const perTier = {};
  const undealable = [];
  const leftovers = [];

  for (const tier of ALL_TIERS) {
    const pool = shuffle(events.filter((e) => e.difficulty === tier));
    const holding = new Map(players.map((p) => [p.id, []]));

    for (const event of pool) {
      const banned = targetsByEvent.get(event.id) || new Set();
      const eligible = players.filter((p) => !banned.has(p.id));
      if (eligible.length === 0) {
        undealable.push(event);
        continue;
      }
      // Give it to whoever is lightest in this tier, ties broken at random.
      const lightest = shuffle(eligible).reduce((best, p) =>
        holding.get(p.id).length < holding.get(best.id).length ? p : best
      );
      holding.get(lightest.id).push(event);
    }

    if (tier === 'bonus') {
      // Bonus does not decide the race, so hand out every one of them.
      const sizes = players.map((p) => holding.get(p.id).length);
      perTier.bonus = players.length ? Math.min(...sizes) : 0;
      perTier.bonusMax = players.length ? Math.max(...sizes) : 0;
      for (const p of players) cards.get(p.id).push(...holding.get(p.id));
      continue;
    }

    // Level the tier so nobody plays a longer card than anybody else.
    const perCard = players.length ? Math.min(...players.map((p) => holding.get(p.id).length)) : 0;
    perTier[tier] = perCard;
    for (const p of players) {
      const kept = holding.get(p.id);
      leftovers.push(...kept.slice(perCard));
      cards.get(p.id).push(...kept.slice(0, perCard));
    }
  }

  // Interleave tiers inside each card so positions stay stable, then keep tier order for display.
  for (const [playerId, list] of cards) {
    cards.set(
      playerId,
      list
        .slice()
        .sort((a, b) => ALL_TIERS.indexOf(a.difficulty) - ALL_TIERS.indexOf(b.difficulty))
        .map((e) => e.id)
    );
  }

  return { cards, perTier, undealable, leftovers };
}

module.exports = { dealCards, shuffle };
