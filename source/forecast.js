(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DraftForecast = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Implementação independente do modelo público Sles, sem perfil ou ajuste de Elo.
  // Fonte dos parâmetros: https://slesdrafts.com/modell/slengine.json
  const key = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
  const sigmoid = z => z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
  const logit = p => Math.log(clamp(p, .0001, .9999) / (1 - clamp(p, .0001, .9999)));
  const N0 = { b: 15, m: 10, k: 12, r: 6, s: 8, c: 8, q: 10, d: 10 };
  const SCORE_WEIGHTS = [[.2274, .7735, .1343], [-.2188, .3709, -.1066], [-.219, -.3271, -.0481], [.2103, -.8173, .0204]];
  const pairKey = (a, b, separator) => a < b ? a + separator + b : b + separator + a;
  function scoreDistribution(p, setProbability) {
    function raw(probability) {
      const z = logit(probability), logits = SCORE_WEIGHTS.map(w => w[0] + w[1] * z + w[2] * Math.abs(z));
      const max = Math.max(...logits), exp = logits.map(x => Math.exp(x - max)), sum = exp.reduce((a, b) => a + b, 0);
      return exp.map(x => x / sum);
    }
    // Simetria entre os lados e coerência com a chance da série calibrada.
    const a = raw(p), reverse = raw(1 - p).reverse(), q = a.map((v, i) => (v + reverse[i]) / 2);
    const wins = q[0] + q[1], losses = q[2] + q[3];
    return [q[0] / wins * setProbability, q[1] / wins * setProbability, q[2] / losses * (1 - setProbability), q[3] / losses * (1 - setProbability)];
  }
  function prepare(model, roles = {}) {
    if (model.v !== 2 || !Array.isArray(model.br) || !model.w || !Array.isArray(model.ma)) throw new Error('Formato de modelo Sles não suportado.');
    const weights = new Map(), names = new Set(model.br);
    const decode = s => parseInt(s, 36), b = s => model.br[decode(s)], r = s => model.ro[decode(s)], map = s => model.ma[decode(s)]?.k;
    for (const [encoded, value] of Object.entries(model.w)) {
      const type = encoded[0], parts = encoded.slice(1).split('|'); let name;
      if (type === 'b') name = `b|${b(parts[0])}`;
      if (type === 'm') name = `m|${model.mo[decode(parts[0])]}|${b(parts[1])}`;
      if (type === 'k') name = `k|${map(parts[0])}|${b(parts[1])}`;
      if (type === 'r') name = `r|${map(parts[0])}|${r(parts[1])}`;
      if (type === 's' || type === 'c') name = `${type}|${b(parts[0])}${type === 's' ? '+' : '>'}${b(parts[1])}`;
      if (type === 'q' || type === 'd') name = `${type}|${r(parts[0])}${type === 'q' ? '+' : '>'}${r(parts[1])}`;
      if (name) weights.set(name, { coefficient: value[0], n: value[1] });
    }
    const appearances = Object.fromEntries(model.br.map((name, i) => [name, model.brN?.[i] || 0]));
    const mapPicks = {};
    for (const [encoded, rows] of Object.entries(model.pk || {})) mapPicks[map(encoded)] = Object.fromEntries(rows.map(row => [b(row[0]), [row[1], row[2]]]));
    const weight = name => { const w = weights.get(name); return w ? w.coefficient * w.n / (w.n + (N0[name[0]] || 0)) : 0; };
    const ban = model.rb || {}, banReady = ban.g >= 20 && Object.keys(ban.bn || {}).length > 0;
    const banMean = banReady ? Object.values(ban.bn).reduce((a, v) => a + v, 0) / ban.g / names.size : 0;
    function banRate(name, mapKey) {
      if (!banReady) return 0;
      const global = (ban.bn[name] || 0) / ban.g, local = ban.bm?.[mapKey]?.[name] || 0, n = ban.gm?.[mapKey] || 0;
      return Math.min(.95, (local + 8 * global) / (n + 8));
    }
    function popularity(name, mapRow) {
      if (!model.ng) return 0;
      const global = appearances[name] / model.ng, n = mapPicks[mapRow.k]?.[name]?.[0] || 0;
      const rate = (n + 40 * global) / ((mapRow.nd ?? mapRow.n) + 40);
      const base = rate > 0 ? clamp(Math.log(rate / (6 / names.size)), -2.5, 2.5) : -2.5;
      return Math.min(2.5, base - Math.log(Math.max(.25, 1 - banRate(name, mapRow.k))));
    }
    function pairFrequency(a, b) {
      if (a === b) return 0;
      const na = weights.get(`b|${a}`)?.n || 0, nb = weights.get(`b|${b}`)?.n || 0;
      if (na < 20 || nb < 20 || model.gelernt < 200) return 0;
      const n = weights.get(`s|${pairKey(a, b, '+')}`)?.n || 0;
      return clamp(Math.log((n + 4) / (na * nb / model.gelernt * .4 + 4)), -1.5, 1.5);
    }
    function base(name, mode, mapRow) {
      let z = weight(`b|${name}`) + weight(`m|${mode}|${name}`) + weight(`k|${mapRow.k}|${name}`);
      if (roles[name]) z += weight(`r|${mapRow.k}|${roles[name]}`);
      z += (model.th || 0) * popularity(name, mapRow);
      if (banReady) z += .05 * clamp(Math.log((banRate(name, mapRow.k) + .02) / (banMean + .02)), -2, 2);
      return z;
    }
    function synergy(a, b) {
      let value = weight(`s|${pairKey(a, b, '+')}`) + (model.om || 0) * pairFrequency(a, b);
      if (roles[a] && roles[b]) value += weight(`q|${pairKey(roles[a], roles[b], '+')}`);
      return value * .8;
    }
    function counter(a, b) {
      if (a === b) return 0;
      let value = (a < b ? 1 : -1) * weight(`c|${pairKey(a, b, '>')}`);
      if (roles[a] && roles[b] && roles[a] !== roles[b]) value += (roles[a] < roles[b] ? 1 : -1) * weight(`d|${pairKey(roles[a], roles[b], '>')}`);
      return value * 1.1;
    }
    function predict(mapName, allies, enemies) {
      if (allies.length !== 3 || enemies.length !== 3) return { available: false, reason: 'Preencha os seis picks para calcular o prognóstico.' };
      const a = allies.map(key), b = enemies.map(key), mapRow = model.ma.find(m => key(m.k) === key(mapName) || key(m.name) === key(mapName));
      if (new Set([...a, ...b]).size !== 6) return { available: false, reason: 'O prognóstico exige seis brawlers diferentes.' };
      const missing = [...a, ...b].filter(name => !names.has(name));
      if (missing.length || !mapRow) return { available: false, reason: missing.length ? `Sem cobertura no modelo Sles para: ${missing.join(', ')}.` : 'Este mapa não está coberto pelo modelo Sles.' };
      const mode = model.mo[parseInt(mapRow.mo, 36)]; let z = 0;
      for (const [team, sign] of [[a, 1], [b, -1]]) {
        z += sign * team.reduce((sum, name) => sum + base(name, mode, mapRow), 0);
        for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) z += sign * synergy(team[i], team[j]);
      }
      for (const own of a) for (const enemy of b) z += counter(own, enemy);
      const gameProbability = sigmoid((model.tau || 1) * z);
      const slope = (model.sk?.a || 1.262) + (model.sk?.mo?.[mode] || 0);
      const setProbability = sigmoid(slope * logit(gameProbability));
      const scores = scoreDistribution(gameProbability, setProbability);
      const expected = ['2–0', '2–1', '1–2', '0–2'][scores.indexOf(Math.max(...scores))];
      return { available: true, gameProbability, setProbability, opponentProbability: 1 - setProbability, scores, expected, modelTime: model.t, source: 'Slesdrafts · adaptação local, ranks iguais', map: mapRow.k, mode };
    }
    function evaluatePick(mapName, name, allies = [], enemies = []) {
      const n = key(name), a = allies.map(key), e = enemies.map(key);
      const m = model.ma.find(m => key(m.k) === key(mapName) || key(m.name) === key(mapName));
      if (!m || !names.has(n) || [...a,...e].some(n => !names.has(n))) return null;
      const mode = model.mo[parseInt(m.mo,36)];
      return { value: base(n,mode,m) + a.reduce((s,b)=>s+synergy(n,b),0) + e.reduce((s,b)=>s+counter(n,b),0) };
    }
    return { predict, evaluatePick, modelTime: model.t };
  }
  return { prepare, scoreDistribution };
});
