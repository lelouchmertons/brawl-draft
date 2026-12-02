(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DraftEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const mean = values => { const valid = values.filter(Number.isFinite); return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null; };
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  function resolveName(text, names, displayName = name => name, excluded = []) {
    const query = normalize(text);
    if (!query) return null;
    const alias = query === 'ashe' ? 'ASH' : null;
    const exact = names.find(name => name === alias || normalize(name) === query || normalize(displayName(name)) === query);
    if (exact) return exact;
    // Identifica primeiro; disponibilidade é validada depois, sem trocar o alvo.
    const available = names;
    const prefix = available.filter(name => [name, displayName(name)].some(label => normalize(label).startsWith(query)));
    const wordPrefix = prefix.length ? [] : available.filter(name => [name, displayName(name)].some(label => label.split(/[\s&.-]+/).some(word => normalize(word).startsWith(query))));
    const matches = prefix.length ? prefix : wordPrefix.length ? wordPrefix : available.filter(name => normalize(name).includes(query) || normalize(displayName(name)).includes(query));
    return matches.sort((a, b) => displayName(a).localeCompare(displayName(b), 'pt-BR') || a.localeCompare(b))[0] || null;
  }
  function context(maps, mapId, pairs, evidence = null) {
    const map = maps[mapId];
    if (!map) throw new Error('Mapa não encontrado.');
    if (pairs && pairs.mode !== map.mode) throw new Error('Matriz incompatível com o modo do mapa.');
    return { map, pairs, evidence, index: new Map((pairs?.brawlers || []).map((name, i) => [name.toUpperCase(), i])), rows: new Map((map.individual || []).map(row => [row.brawler.toUpperCase(), row])) };
  }
  function cell(ctx, type, metric, a, b) {
    const i = ctx.index.get(String(a).toUpperCase()), j = ctx.index.get(String(b).toUpperCase());
    if (i === undefined || j === undefined || i === j) return null;
    const value = ctx.pairs?.[type]?.[metric]?.[i]?.[j];
    return finite(value) ? value / 10 : null;
  }
  function candidate(ctx, name, allies = [], enemies = []) {
    const row = ctx.rows.get(name), mapEdge = finite(row?.wr) ? row.wr - 50 : null;
    const matchups = enemies.map(enemy => ({ name: enemy, advantage: cell(ctx, 'matchup', 'adv', name, enemy), winRate: cell(ctx, 'matchup', 'wr', name, enemy) }));
    const synergies = allies.map(ally => ({ name: ally, advantage: cell(ctx, 'synergy', 'adv', name, ally), winRate: cell(ctx, 'synergy', 'wr', name, ally) }));
    const matchup = mean(matchups.map(r => r.advantage)), synergy = mean(synergies.map(r => r.advantage));
    const known = matchups.filter(r => finite(r.advantage));
    const worst = known.length ? Math.min(...known.map(r => r.advantage)) : null;
    const weights = allies.length ? { map: .35, counter: enemies.length ? .30 : 0, synergy: .35 } : { map: .45, counter: enemies.length ? .35 : 0, synergy: 0 };
    const total = weights.map + weights.counter + weights.synergy;
    const missing = weights.map * (mapEdge === null ? 1 : 0) + weights.counter * (enemies.length ? 1 - known.length / enemies.length : 0) + weights.synergy * (allies.length ? 1 - synergies.filter(r => finite(r.advantage)).length / allies.length : 0);
    const weaknessPenalty = worst !== null && worst < 0 ? Math.abs(worst) * .15 : 0;
    const knownSynergies = synergies.filter(r => finite(r.advantage));
    const worstSynergy = knownSynergies.length ? Math.min(...knownSynergies.map(r => r.advantage)) : null;
    const synergyPenalty = worstSynergy !== null && worstSynergy < 0 ? Math.abs(worstSynergy) * .35 : 0;
    const missingPenalty = 2 * missing / total;
    const score = ((mapEdge ?? 0) * weights.map + (matchup ?? 0) * weights.counter + (synergy ?? 0) * weights.synergy) / total - weaknessPenalty - synergyPenalty - missingPenalty;
    return { name, mapWinRate: row?.wr ?? null, pickRate: row?.ur ?? null, mapEdge, matchup, synergy, score, matchups, synergies, worst, worstSynergy, weights, covered: known.filter(r => r.advantage > 0).length, knownEnemies: known.length, expectedEnemies: enemies.length, expectedAllies: allies.length, knownAllies: knownSynergies.length, missingPenalty, weaknessPenalty, synergyPenalty };
  }
  function rank(ctx, { allies = [], enemies = [], bans = [], limit = 10, allowedNames = null } = {}) {
    const excluded = new Set([...allies, ...enemies, ...bans].filter(Boolean).map(s => s.toUpperCase()));
    const allowed = allowedNames ? new Set(allowedNames) : null;
    let rows = [...ctx.rows.keys()].filter(name => !excluded.has(name)).map(name => candidate(ctx, name, allies, enemies));
    if(ctx.evidence) rows = ctx.evidence.enrich(rows,ctx,allies,enemies);
    return rows.filter(r => !allowed || allowed.has(r.name)).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
  }
  function prioritize(rows, priority) {
    const cohesion = r => !r.expectedAllies ? 0 : r.knownAllies === r.expectedAllies && r.worstSynergy >= 0 && r.synergy > 0 ? 2 : r.synergy > 0 ? 1 : r.synergy === null ? 0 : -1;
    if (priority === 'counter' && rows.some(r => r.meta)) return [...rows].filter(r => r.expectedEnemies && r.matchup > 0 && r.covered > 0).sort((a,b) => b.covered-a.covered || b.score-a.score || a.name.localeCompare(b.name));
    if (priority === 'counter') return [...rows].filter(r => r.expectedEnemies && r.matchup > 0 && r.covered > 0).sort((a, b) => b.covered - a.covered || cohesion(b) - cohesion(a) || b.knownEnemies - a.knownEnemies || b.score - a.score || a.name.localeCompare(b.name));
    if (priority !== 'coverage') return [...rows].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return [...rows].sort((a, b) => b.covered - a.covered || b.knownEnemies - a.knownEnemies || b.score - a.score || (b.worst ?? -Infinity) - (a.worst ?? -Infinity) || a.name.localeCompare(b.name));
  }
  function direct(ctx, target, kind, excluded = []) {
    const blocked = new Set([...excluded, target].filter(Boolean).map(s => s.toUpperCase()));
    return [...ctx.rows.keys()].filter(name => !blocked.has(name)).map(name => ({ name, advantage: cell(ctx, kind, 'adv', name, target), winRate: cell(ctx, kind, 'wr', name, target), mapWinRate: ctx.rows.get(name)?.wr ?? null })).filter(row => finite(row.advantage)).sort((a, b) => b.advantage - a.advantage || (b.mapWinRate ?? 0) - (a.mapWinRate ?? 0));
  }
  function rankPairs(ctx, { allies = [], enemies = [], bans = [], limit = 5, allowedNames = null, priority = 'balanced' } = {}) {
    if (allies.length > 1) return [];
    // Busca todas as duplas disponíveis; não limita a um pré-ranking individual.
    const pool = rank(ctx, { allies, enemies, bans, limit: Infinity, allowedNames }).map(r => r.name), result = [];
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
      const a = candidate(ctx, pool[i], [...allies, pool[j]], enemies), b = candidate(ctx, pool[j], [...allies, pool[i]], enemies);
      if (priority === 'counter' && enemies.length && !(a.matchup > 0 && b.matchup > 0)) continue;
      result.push({ names: [a.name, b.name], score: (a.score + b.score) / 2 + (ctx.evidence ? (ctx.evidence.pairBonus(ctx,a.name,[...allies,b.name],enemies)+ctx.evidence.pairBonus(ctx,b.name,[...allies,a.name],enemies))/2 : 0), synergy: cell(ctx, 'synergy', 'adv', a.name, b.name), members: [a, b] });
    }
    return result.sort((a, b) => b.score - a.score || a.names.join().localeCompare(b.names.join())).slice(0, limit);
  }
  const order = first => [first, 1 - first, 1 - first, first, first, 1 - first];
  function nextPick(picks) { return picks.findIndex(name => !name); }
  function nextTeam(state) { const index = nextPick(state.picks); return index < 0 ? null : order(state.first)[index]; }
  function validateDraft(state) {
    if (!Array.isArray(state.picks) || state.picks.length !== 6 || !Array.isArray(state.bans) || state.bans.length !== 6) return 'O quadro deve ter seis picks e seis bans.';
    if (![0, 1].includes(state.first)) return 'First pick inválido.';
    const values = [...state.picks, ...state.bans].filter(Boolean).map(s => s.toUpperCase());
    return new Set(values).size !== values.length ? 'Este brawler já está em um pick ou ban.' : null;
  }
  function teams(state) {
    const sequence = order(state.first), result = [[], []];
    state.picks.forEach((name, i) => { if (name) result[sequence[i]].push(name); });
    return result;
  }
  function appendName(state, name, kind, team = 0) {
    const next = JSON.parse(JSON.stringify(state));
    if (next.bans.includes(name)) throw new Error(`Brawler banido: ${name}.`);
    if (next.picks.includes(name)) throw new Error(`Brawler já escolhido: ${name}.`);
    const sequence = order(next.first);
    const index = kind === 'bans' ? next.bans.findIndex(n => !n) : next.picks.findIndex((n, i) => !n && sequence[i] === team);
    if (index < 0) throw new Error(kind === 'bans' ? 'Os seis bans já estão preenchidos.' : 'Os três picks deste time já estão preenchidos.');
    next[kind][index] = name;
    const error = validateDraft(next); if (error) throw new Error(error);
    return next;
  }
  function evaluateTeam(ctx, allies, enemies) {
    const members = allies.map(name => candidate(ctx, name, allies.filter(n => n !== name), enemies));
    const duos = [];
    for (let i = 0; i < allies.length; i++) for (let j = i + 1; j < allies.length; j++) duos.push({ names: [allies[i], allies[j]], advantage: mean([cell(ctx, 'synergy', 'adv', allies[i], allies[j]), cell(ctx, 'synergy', 'adv', allies[j], allies[i])]) });
    return { members, mapWinRate: mean(members.map(m => m.mapWinRate)), matchup: mean(members.flatMap(m => m.matchups.map(r => r.advantage))), synergy: mean(duos.map(d => d.advantage)), score: mean(members.map(m => m.score)), duos };
  }
  function generateDemo(ctx, first = 0) {
    const state = { first, picks: Array(6).fill(null), bans: Array(6).fill(null) };
    const mapRanking = rank(ctx, { limit: Infinity });
    if (mapRanking.length < 12) throw new Error('Dados insuficientes para montar seis picks e seis bans distintos.');
    const floor = Math.max(48, mapRanking[0].mapWinRate - 9);
    let strong = mapRanking.filter(r => r.mapWinRate >= floor).slice(0, 40).map(r => r.name);
    if (strong.length < 12) strong = mapRanking.slice(0, Math.min(24, mapRanking.length)).map(r => r.name);
    const sequence = order(first);
    for (let i = 0; i < 6;) {
      const side = sequence[i], current = teams(state), opts = { allies: current[side], enemies: current[1 - side], allowedNames: strong, limit: 1 };
      if (i < 5 && sequence[i + 1] === side) {
        const duos = rankPairs(ctx, { ...opts, limit: Infinity });
        // Dentro das opções fortes no mapa, prefere relações positivas conhecidas.
        // Se o recorte não permite isso, usa a melhor combinação observável.
        const cohesive = duos.filter(d => d.synergy > 0 && d.members.every(m => m.synergies.every(r => r.advantage !== null && r.advantage >= 0)));
        const duo = (cohesive.length ? cohesive : duos).sort((a, b) => (b.score + (b.synergy ?? 0) * .4) - (a.score + (a.synergy ?? 0) * .4))[0];
        if (!duo) throw new Error('Não há dupla disponível para o exemplo.');
        state.picks[i] = duo.names[0]; state.picks[i + 1] = duo.names[1]; i += 2;
      } else {
        const candidates = rank(ctx, { ...opts, limit: Infinity });
        const cohesive = current[side].length ? candidates.filter(r => r.synergy > 0 && r.synergies.every(s => s.advantage !== null && s.advantage >= 0)) : [];
        const pick = (cohesive.length ? cohesive : candidates)[0];
        if (!pick) throw new Error('Não há candidato disponível para o exemplo.');
        state.picks[i++] = pick.name;
      }
    }
    const compositions = teams(state), banReasons = [];
    for (const side of [0, 1]) {
      const threats = rank(ctx, { enemies: compositions[side], bans: [...state.picks, ...state.bans].filter(Boolean), limit: Infinity }).map(row => {
        const threat = row.matchups.filter(r => r.advantage > 0).sort((a, b) => b.advantage - a.advantage)[0];
        return { name: row.name, team: side, mapWinRate: row.mapWinRate, threatAgainst: threat?.name ?? null, advantage: threat?.advantage ?? null, score: Math.max(0, row.mapEdge ?? 0) * .55 + Math.max(0, row.matchup ?? 0) * .45 + Math.max(0, threat?.advantage ?? 0) * .2 + (ctx.evidence ? row.score * .35 : 0) };
      }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 3);
      threats.forEach((threat, i) => { state.bans[side * 3 + i] = threat.name; banReasons.push(threat); });
    }
    const error = validateDraft(state); if (error) throw new Error(error);
    return { ...state, example: { mode: ctx.map.mode, banReasons } };
  }
  return { normalize, mean, resolveName, context, cell, candidate, rank, prioritize, direct, rankPairs, order, nextPick, nextTeam, validateDraft, teams, appendName, evaluateTeam, generateDemo };
});
