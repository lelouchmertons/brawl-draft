'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('./engine.js');
const read = file => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', file), 'utf8'));
const maps = read('pl-results.json');
const real = E.context(maps, 'centerstage_brawlball', read('draft-pairs-brawlBall.json'));
test('Ordem e perspectiva dos times com first pick dos dois lados', () => {
  assert.deepEqual(E.order(0), [0, 1, 1, 0, 0, 1]);
  assert.deepEqual(E.order(1), [1, 0, 0, 1, 1, 0]);
  const picks = ['MORTIS', 'GUS', 'BIBI', 'PIPER', 'TICK', null];
  assert.deepEqual(E.teams({ first: 1, picks }), [['GUS', 'BIBI'], ['MORTIS', 'PIPER', 'TICK']]);
  assert.equal(E.nextPick(picks), 5);
  assert.equal(E.nextPick(['a', null, 'b', null, null, null]), 1);
});
test('Uma escolha não pode repetir pick nem ban', () => {
  const s = { first: 0, picks: ['MORTIS', null, null, null, null, null], bans: ['MORTIS', null, null, null, null, null] };
  assert.match(E.validateDraft(s), /já está/);
  s.bans[0] = 'KENJI'; assert.equal(E.validateDraft(s), null);
});
test('Counter consulta candidato contra o alvo e converte a escala publicada', () => {
  const rows = E.direct(real, 'MORTIS', 'matchup');
  const doug = rows.find(r => r.name === 'DOUG');
  const i = real.index.get('DOUG'), j = real.index.get('MORTIS');
  assert.equal(doug.advantage, real.pairs.matchup.adv[i][j] / 10);
  assert.equal(doug.winRate, real.pairs.matchup.wr[i][j] / 10);
  assert.ok(rows.every(r => r.name !== 'MORTIS'));
});
test('Último pick considera dois aliados e três inimigos e exclui todos os indisponíveis', () => {
  const allies = ['GUS', 'BIBI'], enemies = ['MORTIS', 'PIPER', 'TICK'], bans = ['FRANK', 'KENJI', 'SHADE', 'SURGE', 'RICO', 'GALE'];
  const result = E.rank(real, { allies, enemies, bans, limit: Infinity });
  const excluded = new Set([...allies, ...enemies, ...bans]);
  assert.ok(result.length > 50);
  assert.ok(result.every(r => !excluded.has(r.name) && r.matchups.length === 3 && r.synergies.length === 2 && Number.isFinite(r.score)));
  assert.ok(result.every((r, i) => !i || result[i - 1].score >= r.score));
});
test('Null não vira zero observado; zero real é um dado conhecido', () => {
  const d = { mode: 'test', brawlers: ['A', 'B', 'C'], matchup: { adv: [[null, null, 0], [null, null, 0], [0, 0, null]], wr: [[null, null, 500], [null, null, 500], [500, 500, null]] }, synergy: { adv: [[null, null, null], [null, null, null], [null, null, null]], wr: [[null, null, null], [null, null, null], [null, null, null]] } };
  const c = E.context({ x: { mode: 'test', individual: [{ brawler: 'A', wr: 55 }, { brawler: 'B', wr: 55 }, { brawler: 'C', wr: 55 }] } }, 'x', d);
  assert.equal(E.cell(c, 'matchup', 'adv', 'A', 'B'), null);
  assert.equal(E.cell(c, 'matchup', 'adv', 'A', 'C'), 0);
  assert.equal(E.mean([null, 0]), 0);
  const unknown = E.candidate(c, 'A', [], ['B']), known = E.candidate(c, 'C', [], ['B']);
  assert.equal(unknown.knownEnemies, 0); assert.equal(known.knownEnemies, 1);
  assert.ok(unknown.missingPenalty > known.missingPenalty);
});
test('Duplas incluem sinergia mútua, respeitam os bans e não repetem brawlers', () => {
  const result = E.rankPairs(real, { allies: ['GUS'], enemies: ['MORTIS', 'PIPER'], bans: ['KENJI'], limit: 5 });
  assert.equal(result.length, 5);
  for (const row of result) {
    assert.equal(new Set(row.names).size, 2);
    assert.ok(row.names.every(n => !['GUS', 'MORTIS', 'PIPER', 'KENJI'].includes(n)));
    assert.ok(row.members[0].synergies.some(s => s.name === row.names[1]));
    assert.ok(row.members[1].synergies.some(s => s.name === row.names[0]));
  }
  assert.deepEqual(E.rankPairs(real, { allies: ['GUS', 'BIBI'] }), []);
});
test('Cenários de 0, 1, 3, 4 e 5 picks funcionam para ambos os first picks', () => {
  const names = ['MORTIS', 'GUS', 'BIBI', 'PIPER', 'TICK'];
  for (const first of [0, 1]) for (const count of [0, 1, 3, 4, 5]) {
    const picks = Array.from({ length: 6 }, (_, i) => i < count ? names[i] : null);
    const teams = E.teams({ first, picks });
    const nextTeam = E.order(first)[E.nextPick(picks)];
    const rows = E.rank(real, { allies: teams[nextTeam], enemies: teams[1 - nextTeam] });
    assert.ok(rows.length && rows.every(r => Number.isFinite(r.score) && !names.slice(0, count).includes(r.name)));
  }
});
test('Todos os mapas ativos têm matriz compatível e recomendações válidas', () => {
  for (const [id, map] of Object.entries(maps).filter(([, map]) => map.active)) {
    const ctx = E.context(maps, id, read(`draft-pairs-${map.mode}.json`));
    const rows = E.rank(ctx);
    assert.ok(rows.length > 0 && rows.every(r => Number.isFinite(r.score)), id);
  }
  assert.throws(() => E.context(maps, 'centerstage_brawlball', read('draft-pairs-heist.json')), /incompatível/);
});
test('Busca ignora acentos, espaços e pontuação', () => {
  assert.equal(E.normalize('Eugênio'), E.normalize('eugenio'));
  assert.equal(E.normalize('Mister P'), E.normalize('Mister-P'));
});
test('Prioridade de counter em comum destaca cobertura completa sobre nota média maior', () => {
  const rows = [{ name: 'A', score: 9, covered: 2, knownEnemies: 3, worst: -3 }, { name: 'B', score: 7, covered: 3, knownEnemies: 3, worst: 1 }];
  assert.equal(E.prioritize(rows, 'balanced')[0].name, 'A');
  assert.equal(E.prioritize(rows, 'coverage')[0].name, 'B');
  assert.equal(rows[0].name, 'A');
});
test('Mandy no Descampado: modo Counter não apresenta vantagem média negativa', () => {
  const id = Object.keys(maps).find(id => maps[id].map === 'Out in the Open' && maps[id].mode === 'knockout');
  const c = E.context(maps, id, read('draft-pairs-knockout.json'));
  const all = E.rank(c, { enemies: ['MANDY'], limit: Infinity });
  const balanced = E.prioritize(all, 'balanced');
  const counters = E.prioritize(all, 'counter');
  assert.ok(balanced[0].mapWinRate > 50);
  assert.ok(counters.length > 0 && counters.every(r => r.matchup > 0 && r.covered === 1));
  assert.ok(counters.every(r => !['MR. P', 'WENDY', 'BROCK'].includes(r.name)));
});
test('Entrada rápida: seis bans globais e picks por time na ordem correta', () => {
  let s = { first: 0, picks: Array(6).fill(null), bans: Array(6).fill(null) };
  for (const name of ['MANDY', 'MR. P', 'EL PRIMO', 'ASH', 'EDGAR', 'MORTIS']) s = E.appendName(s, name, 'bans');
  assert.equal(s.bans.filter(Boolean).length, 6);
  assert.throws(() => E.appendName(s, 'FRANK', 'bans'), /seis bans/);
  assert.throws(() => E.appendName(s, 'MANDY', 'picks', 0), /banido/);
  s = E.appendName(s, 'BROCK', 'picks', 0);
  s = E.appendName(s, 'LOU', 'picks', 1);
  s = E.appendName(s, 'SPIKE', 'picks', 1);
  s = E.appendName(s, 'GUS', 'picks', 0);
  assert.deepEqual(s.picks, ['BROCK', 'LOU', 'SPIKE', 'GUS', null, null]);
  s = E.appendName(s, 'BIBI', 'picks', 0);
  assert.throws(() => E.appendName(s, 'PEARL', 'picks', 0), /três picks/);
});
test('Exemplo respeita o mapa e ambos os first picks, com seis picks e bans válidos', () => {
  for (const [id, map] of Object.entries(maps).filter(([, m]) => m.active)) for (const first of [0, 1]) {
    const c = E.context(maps, id, read(`draft-pairs-${map.mode}.json`));
    const demo = E.generateDemo(c, first), sides = E.teams(demo);
    assert.equal(E.validateDraft(demo), null, id);
    assert.equal(demo.picks.filter(Boolean).length, 6, id);
    assert.equal(demo.bans.filter(Boolean).length, 6, id);
    assert.equal(new Set([...demo.picks, ...demo.bans]).size, 12, id);
    assert.equal(demo.first, first);
    assert.ok(demo.picks.every(name => c.rows.has(name)));
    assert.equal(demo.example.mode, map.mode);
    assert.equal(demo.example.banReasons.length, 6);
    for (const reason of demo.example.banReasons) {
      if (reason.threatAgainst) {
        assert.ok(sides[reason.team].includes(reason.threatAgainst));
        assert.ok(reason.advantage > 0);
      } else assert.ok(reason.mapWinRate > 50);
    }
    for (const side of [0, 1]) {
      const summary = E.evaluateTeam(c, sides[side], sides[1 - side]);
      assert.ok(Number.isFinite(summary.score));
      assert.equal(summary.duos.length, 3);
    }
  }
});
test('Ícones reais locais cobrem todos os brawlers e são WebP válidos', () => {
  const icons = read('icons.json').icons;
  for (const name of real.pairs.brawlers) {
    assert.ok(icons[name], name);
    const icon = fs.readFileSync(path.join(__dirname, icons[name].local));
    assert.equal(icon.toString('ascii', 0, 4), 'RIFF');
    assert.equal(icon.toString('ascii', 8, 12), 'WEBP');
  }
});
test('Abreviações reconhecem nomes localizados e resolvem conflitos alfabeticamente', () => {
  const names = ['SURGE', 'BARLEY', 'BEA', 'BIBI', 'AMBER', 'ASH', 'EL PRIMO', '8-BIT'];
  const display = n => n === 'SURGE' ? 'Wattson' : n;
  assert.equal(E.resolveName('wat', names, display), 'SURGE');
  assert.equal(E.resolveName('b', names, display), 'BARLEY');
  assert.equal(E.resolveName('b', names, display, ['BARLEY']), 'BARLEY');
  assert.equal(E.resolveName('bi', names, display), 'BIBI');
  assert.equal(E.resolveName('bea', names, display, ['BEA']), 'BEA');
  assert.equal(E.resolveName('pri', names, display), 'EL PRIMO');
  assert.equal(E.resolveName('ashe', names, display), 'ASH');
  assert.equal(E.resolveName('nao-existe', names, display), null);
  assert.equal(E.resolveName('', names, display), null);
});
test('Próximo time segue 1 / 2-3 / 4-5 / 6 dos dois lados', () => {
  for (const first of [0, 1]) {
    let state = { first, picks: Array(6).fill(null), bans: Array(6).fill(null) };
    for (let i = 0; i < 6; i++) {
      assert.equal(E.nextTeam(state), E.order(first)[i]);
      state = E.appendName(state, ['BROCK', 'LOU', 'SPIKE', 'BIBI', 'GUS', 'COLT'][i], 'picks', E.nextTeam(state));
    }
    assert.equal(E.nextTeam(state), null);
  }
});
test('Aliado Wendy muda o ranking contra Brock e prioriza sinergia positiva', () => {
  const id = Object.keys(maps).find(k => maps[k].map === 'Out in the Open' && maps[k].mode === 'knockout');
  const ctx = E.context(maps, id, read('draft-pairs-knockout.json'));
  const initial = E.prioritize(E.rank(ctx, { enemies: ['BROCK'], limit: Infinity }), 'counter');
  assert.equal(initial[0].name, 'WENDY');
  const after = E.prioritize(E.rank(ctx, { allies: ['WENDY'], enemies: ['BROCK'], limit: Infinity }), 'counter');
  assert.equal(after[0].name, 'MEG');
  assert.ok(after.findIndex(r => r.name === 'MEG') < after.findIndex(r => r.name === 'OLLIE'));
  assert.ok(after.find(r => r.name === 'OLLIE').synergyPenalty > 0);
  assert.ok(after[0].synergy > 0 && after[0].matchup > 0);
});
test('Abreviação banida é reconhecida e gera aviso, sem substituir ou alterar o quadro', () => {
  const names = ['MAISIE', 'MANDY', 'MAX'];
  const state = { first: 0, picks: Array(6).fill(null), bans: ['MANDY', 'MAISIE', null, null, null, null] };
  const before = JSON.stringify(state);
  assert.equal(E.resolveName('man', names, n => n, state.bans), 'MANDY');
  assert.equal(E.resolveName('mand', names, n => n, state.bans), 'MANDY');
  assert.equal(E.resolveName('ma', names, n => n, state.bans), 'MAISIE');
  assert.throws(() => E.appendName(state, E.resolveName('man', names), 'picks', 0), /Brawler banido: MANDY/);
  assert.equal(JSON.stringify(state), before);
});

const F = require('./forecast.js');
const forecast = F.prepare(read('sles-model.json'), read('sles-roles.json').roles);
test('Prognóstico exige draft completo, mapa coberto e brawlers conhecidos', () => {
  assert.equal(forecast.predict('Center Stage', ['GUS'], ['MORTIS']).available, false);
  assert.equal(forecast.predict('No such map', ['GUS', 'BIBI', 'JACKY'], ['MORTIS', 'TICK', 'PIPER']).available, false);
  assert.match(forecast.predict('Center Stage', ['THUNDER FROGS', 'BIBI', 'JACKY'], ['MORTIS', 'TICK', 'PIPER']).reason, /Sem cobertura/);
  assert.equal(forecast.predict('Center Stage', ['GUS', 'BIBI', 'JACKY'], ['GUS', 'TICK', 'PIPER']).available, false);
});
test('Prognósticos nos 32 mapas: soma 100%, chance da série coerente e lados simétricos', () => {
  for (const [id, map] of Object.entries(maps).filter(([, m]) => m.active)) {
    const ctx = E.context(maps, id, read(`draft-pairs-${map.mode}.json`));
    let sides = E.teams(E.generateDemo(ctx, 0));
    // O modelo não cobre Thunder Frogs; usa uma composição conhecida para esse teste.
    if (sides.flat().includes('THUNDER FROGS')) sides = [['GUS', 'BIBI', 'JACKY'], ['MORTIS', 'TICK', 'PIPER']];
    const p = forecast.predict(map.map, sides[0], sides[1]), reverse = forecast.predict(map.map, sides[1], sides[0]);
    assert.equal(p.available, true, id);
    assert.ok(p.gameProbability > 0 && p.gameProbability < 1);
    assert.ok(p.scores.every(v => Number.isFinite(v) && v >= 0 && v <= 1));
    assert.ok(Math.abs(p.scores.reduce((a, b) => a + b, 0) - 1) < 1e-12);
    assert.ok(Math.abs(p.scores[0] + p.scores[1] - p.setProbability) < 1e-12);
    assert.ok(Math.abs(p.setProbability + reverse.setProbability - 1) < 1e-12);
    assert.ok(p.scores.every((v, i) => Math.abs(v - reverse.scores[3 - i]) < 1e-12));
  }
});
test('Ordem dos brawlers dentro da composição não altera o prognóstico', () => {
  const a = ['GUS', 'BIBI', 'JACKY'], b = ['MORTIS', 'TICK', 'PIPER'];
  const p = forecast.predict('Center Stage', a, b), q = forecast.predict('Center Stage', [...a].reverse(), [...b].reverse());
  assert.ok(Math.abs(p.setProbability - q.setProbability) < 1e-12);
});
test('Placar mais provável corresponde ao maior percentual e equilíbrio não favorece um lado', () => {
  const balanced = F.scoreDistribution(.5, .5);
  assert.ok(Math.abs(balanced[0] - balanced[3]) < 1e-12);
  assert.ok(Math.abs(balanced[1] - balanced[2]) < 1e-12);
  const p = forecast.predict('Out in the Open', ['GUS', 'BIBI', 'JACKY'], ['MORTIS', 'TICK', 'PIPER']);
  assert.equal(p.expected, ['2–0', '2–1', '1–2', '0–2'][p.scores.indexOf(Math.max(...p.scores))]);
});
