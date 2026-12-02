'use strict';
const E = window.DraftEngine;
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const pct = value => Number.isFinite(value) ? `${value.toFixed(1).replace('.', ',')}%` : '—';
const signed = value => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(1).replace('.', ',')}` : '—';
const tone = value => Number.isFinite(value) ? value > 0 ? 'positive' : value < 0 ? 'negative' : '' : '';
const STORE = 'brawl-draft-local-v1';
let data, ctx, pool = [], queryTarget = null, dialogTarget = null, showing = 7, recommendTeam = 0, busy = false;
let state = { mapId: 'centerstage_brawlball', first: 0, picks: Array(6).fill(null), bans: Array(6).fill(null) };
const history = [];
const display = name => data.names.brawlers?.[name] || name;
const mapName = map => data.names.maps?.[map.map.toUpperCase()] || map.map;
const modeName = map => data.names.modes?.[map.modeFormatted.toUpperCase()] || map.modeFormatted;
const clone = value => JSON.parse(JSON.stringify(value));

function tierText(name) { return display(name) + ' · Meta ' + (data.evidence?.meta(name).tier || '—'); }
function nameHTML(name) {
  const meta = data.evidence?.meta(name), tier = meta?.tier || '—';
  const sources = meta?.votes.map(v => ({planet:'Planet',sles:'Sles'}[v.source] + ': ' + v.tier)).join(' · ');
  return esc(display(name)) + ' <span class="inline-tier tier-' + esc(tier) + '" aria-label="Meta ' + esc(tier) + '" title="' + esc(sources ? 'Meta de consenso · ' + sources : 'Meta sem dados') + '">' + esc(tier) + '</span>';
}
function portrait(name, size = '') { const src = data.icons[name]?.local || '/assets/unknown.svg'; return `<img class="brawler-icon ${size}" src="${esc(src)}" alt="" width="48" height="48" loading="lazy" decoding="async">`; }
function message(text) { $('notice').textContent = text; $('notice').hidden = !text; }
function excluded() { return [...state.bans, ...state.picks].filter(Boolean); }
function blockedMessage(name) { return state.bans.includes(name) ? `Brawler banido: ${display(name)}. Remova o ban para poder escolhê-lo.` : state.picks.includes(name) ? `Brawler já escolhido: ${display(name)}.` : null; }
function mutate(fn, keepExample = false) {
  const next = clone(state); fn(next);
  if (!keepExample) delete next.example;
  const error = E.validateDraft(next);
  if (error) { message(error); return false; }
  history.push(clone(state)); if (history.length > 40) history.shift();
  state = next; save(); message('');
  for (const id of ['myPickStatus', 'enemyPickStatus', 'banStatus']) $(id).textContent = '';
  render(); return true;
}
function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* O app funciona sem persistência. */ } }
function teamEmptySlots(team) { const order = E.order(state.first); return state.picks.map((name, i) => !name && order[i] === team ? i : -1).filter(i => i >= 0); }
function focusNextPick() {
  const side = E.nextTeam(state);
  if (side === null) return;
  const field = $(side ? 'enemyPickInput' : 'myPickInput');
  if (!field.disabled) field.focus({ preventScroll: true });
}
function pairSlots(team) { const slots = teamEmptySlots(team); return slots.length >= 2 && slots[1] === slots[0] + 1 ? slots.slice(0, 2) : []; }
function put(name, team) {
  const index = teamEmptySlots(team)[0];
  if (index === undefined) return message('Este time já tem três escolhas. Remova um pick para testar outra opção.');
  if (mutate(draft => { draft.picks[index] = name; })) focusNextPick();
}
function setContext() { ctx = E.context(data.maps, state.mapId, data.pairs[data.maps[state.mapId].mode], data.evidence); }
function modeIcon(mode) { return '<img class="mode-icon" src="/assets/modes/'+esc(mode)+'.png" width="28" height="28" alt="">'; }
function drawMapOptions() {
  const search = E.normalize($('mapSearch').value);
  const maps = Object.entries(data.maps).filter(([id,m])=>m.active && E.normalize(mapName(m)+' '+m.map+' '+modeName(m)+' '+id).includes(search)).sort((a,b)=>modeName(a[1]).localeCompare(modeName(b[1]),'pt-BR')||mapName(a[1]).localeCompare(mapName(b[1]),'pt-BR'));
  const current = data.maps[state.mapId];
  $('mapSelect').innerHTML = '<option value="'+esc(state.mapId)+'">'+esc(mapName(current))+'</option>'+maps.filter(([id])=>id!==state.mapId).map(([id,m])=>'<option value="'+esc(id)+'">'+esc(mapName(m))+'</option>').join('');
  $('mapSelect').value=state.mapId;
  $('mapMenuSelected').innerHTML=modeIcon(current.mode)+'<span id="mapMenuText"><strong>'+esc(mapName(current))+'</strong><small>'+esc(modeName(current))+'</small></span>';
  const groups = new Map();
  for(const row of maps){const mode=row[1].mode;if(!groups.has(mode))groups.set(mode,[]);groups.get(mode).push(row);}
  $('mapOptions').innerHTML=maps.length?[...groups].map(([mode,rows])=>'<section class="map-mode-group" role="group" aria-labelledby="map-group-'+esc(mode)+'"><h3 id="map-group-'+esc(mode)+'">'+modeIcon(mode)+'<span>'+esc(modeName(rows[0][1]))+'</span><small>'+rows.length+(rows.length===1?' mapa':' mapas')+'</small></h3>'+rows.map(([id,m])=>'<button type="button" class="map-option" role="option" tabindex="-1" aria-selected="'+(id===state.mapId)+'" data-map-id="'+esc(id)+'"><span>'+esc(mapName(m))+'</span>'+(id===state.mapId?'<span class="map-selected-mark" aria-hidden="true">✓</span>':'')+'</button>').join('')+'</section>').join(''):'<p class="map-no-results" role="status">Nenhum mapa encontrado.</p>';
}
function setMapMenu(open,focusOption=false) {
  $('mapMenuPanel').hidden=!open;$('mapMenuButton').setAttribute('aria-expanded',String(open));
  if(open&&focusOption){const option=$('mapOptions').querySelector('[aria-selected="true"]')||$('mapOptions').querySelector('[role="option"]');if(option){option.tabIndex=0;option.focus({preventScroll:true});option.scrollIntoView({block:'nearest'});}}
}
function drawMapMeta() {
  const m = ctx.map;
  $('mapMeta').innerHTML = `<span class="chip yellow mode-chip">${modeIcon(m.mode)}${esc(modeName(m))}</span><span class="chip">${esc(m.map)}</span><span class="chip">${Number(m.match_count || 0).toLocaleString('pt-BR')} partidas no mapa</span><span class="chip">${m.active ? 'Na rotação da fonte' : 'Mapa arquivado'}</span>`;
}
function slot(kind, index, label, next) {
  const name = state[kind][index];
  return `<div class="slot"><button class="slot-main ${name ? 'filled' : ''} ${next ? 'next' : ''}" data-open="${kind}" data-index="${index}" aria-label="${esc(label)}: ${esc(name ? display(name) : 'escolher brawler')}"><span class="slot-label">${esc(label)}</span><span class="slot-content">${name ? portrait(name, kind === 'bans' ? 'tiny' : 'small') : ''}<span class="slot-name">${name ? nameHTML(name) : kind === 'bans' ? '+ Ban' : '+ Escolher'}</span></span></button>${name ? `<button class="slot-remove" data-remove="${kind}" data-index="${index}" aria-label="Remover ${esc(display(name))} de ${esc(label)}">×</button>` : ''}</div>`;
}
function drawDraft() {
  const order = E.order(state.first), next = E.nextPick(state.picks);
  $('firstSelect').value = state.first;
  $('draftTeams').innerHTML = [0, 1].map(team => `<article class="team ${team ? 'enemy' : ''}"><div class="team-heading"><h3>${team ? 'Time adversário' : 'Meu time'}</h3><span>${state.first === team ? 'First pick' : 'Último pick'}</span></div><div class="slots">${order.map((side, index) => side === team ? slot('picks', index, `PICK ${index + 1}`, index === next) : '').join('')}</div></article>`).join('');
  $('sharedBans').innerHTML = state.bans.map((_, i) => slot('bans', i, `BAN ${i + 1}`, false)).join('');
  $('myPickInput').disabled = !teamEmptySlots(0).length;
  $('enemyPickInput').disabled = !teamEmptySlots(1).length;
  $('banInput').disabled = state.bans.every(Boolean);
  $('exampleExplanation').hidden = !state.example;
  if (state.example) $('exampleExplanation').innerHTML = `<strong>Exemplo estatístico em ${esc(mapName(ctx.map))}</strong><p>Seis picks simulados com força no mapa e sinergias em dupla. Bans sugeridos para proteger as composições:</p><ul>${state.example.banReasons.map(b => `<li>${nameHTML(b.name)}: ${b.threatAgainst ? `ameaça ${nameHTML(b.threatAgainst)} (${signed(b.advantage)} no modo)` : `opção forte no mapa (${pct(b.mapWinRate)} de vitórias)`} · ${b.team ? 'protege os adversários' : 'protege seu time'}.</li>`).join('')}</ul>`;
  const bansFilled = state.bans.filter(Boolean).length;
  $('turnStatus').textContent = next < 0 ? `Draft completo · ${bansFilled}/6 bans preenchidos` : `Próximo: pick ${next + 1} · ${order[next] ? 'adversários' : 'meu time'} · ${bansFilled}/6 bans`;
  $('nextSlotButton').disabled = next < 0;
  $('undoButton').disabled = !history.length;
}
function reasons(row) {
  const best = row.matchups.filter(r => r.advantage > 0).sort((a, b) => b.advantage - a.advantage)[0];
  const worst = row.matchups.filter(r => r.advantage < 0).sort((a, b) => a.advantage - b.advantage)[0];
  const ally = row.synergies.filter(r => r.advantage > 0).sort((a, b) => b.advantage - a.advantage)[0];
  const badAlly = row.synergies.filter(r => r.advantage < 0).sort((a, b) => a.advantage - b.advantage)[0];
  const text = [];
  if (row.expectedEnemies) text.push(`<p class="reason"><strong>Cobertura:</strong> ${row.covered}/${row.expectedEnemies} adversários favoráveis · ${row.knownEnemies}/${row.expectedEnemies} relações conhecidas.</p>`);
  if (best) text.push(`<p class="reason"><strong>Resposta a ${nameHTML(best.name)}:</strong> <span class="positive">${signed(best.advantage)}</span> no modo.</p>`);
  if (ally) text.push(`<p class="reason"><strong>Combina com ${nameHTML(ally.name)}:</strong> <span class="positive">${signed(ally.advantage)}</span> de sinergia.</p>`);
  if (badAlly) text.push(`<p class="reason"><strong>Sinergia desfavorável com ${nameHTML(badAlly.name)}:</strong> <span class="negative">${signed(badAlly.advantage)}</span>. A nota recebeu um desconto.</p>`);
  if (worst) text.push(`<p class="reason"><strong>Atenção a ${nameHTML(worst.name)}:</strong> <span class="negative">${signed(worst.advantage)}</span> no confronto.</p>`);
  if (!row.expectedEnemies && !row.synergies.length) text.push('<p class="reason">Ranking inicial pelo mapa e meta das fontes disponíveis. Marque os picks para contextualizar.</p>');
  if (row.missingPenalty > 0) text.push('<p class="reason">Há relações sem dados; a nota recebeu um desconto por informação incompleta.</p>');
  if (row.matchups.length || row.synergies.length) text.push(`<details class="relations"><summary>Ver todos os confrontos e parceiros</summary>${[...row.matchups.map(r => ({...r, label: 'Contra'})), ...row.synergies.map(r => ({...r, label: 'Com'}))].map(r => `<div><span>${r.label} ${nameHTML(r.name)}</span><strong class="${tone(r.advantage)}">${r.advantage === null ? 'Sem dados' : signed(r.advantage)}</strong></div>`).join('')}</details>`);
  return text.join('');
}
function drawCompleteDraft() {
  const compositions = E.teams(state);
  const results = compositions.map((names, side) => E.evaluateTeam(ctx, names, compositions[1 - side]));
  $('recommendTitle').textContent = 'Confronto completo · compare as composições';
  $('priorityHint').textContent = 'Análise dos seis picks marcados. Remova uma escolha para receber alternativas.';
  $('recommendations').innerHTML = forecastHTML(compositions) + `<div class="complete-grid">${results.map((r, side) => `<article class="complete-team ${side ? 'enemy' : ''}"><h3>${side ? 'Time adversário' : 'Meu time'}</h3><div class="complete-roster">${compositions[side].map(n => `<div>${portrait(n)}<strong>${nameHTML(n)}</strong></div>`).join('')}</div><div class="metric-grid"><div><span>Média no mapa</span><strong>${pct(r.mapWinRate)}</strong></div><div><span>Confrontos</span><strong class="${tone(r.matchup)}">${signed(r.matchup)}</strong></div><div><span>Sinergia</span><strong class="${tone(r.synergy)}">${signed(r.synergy)}</strong></div></div><p class="reason">Nota média da composição: <strong>${signed(r.score)}</strong>. Médias descritivas do Planet; o prognóstico usa o modelo Sles separado.</p><div class="complete-duos">${r.duos.map(d => `<p>${d.names.map(n => nameHTML(n)).join(' + ')} <strong class="${tone(d.advantage)}">${signed(d.advantage)}</strong></p>`).join('')}</div><button class="button secondary" data-reopen-last="${side}">Testar alternativa ao último pick deste time</button></article>`).join('')}</div>`;
}
function forecastHTML(compositions) {
  if (!data.forecast) return '<div class="empty">Modelo Sles indisponível. A comparação descritiva do Planet continua funcionando.</div>';
  const prediction = data.forecast.predict(ctx.map.map, compositions[0], compositions[1]);
  if (!prediction.available) return `<div class="empty">${esc(prediction.reason)}</div>`;
  const labels = ['2–0', '2–1', '1–2', '0–2'];
  return `<section class="forecast-panel" aria-label="Prognóstico do confronto"><div class="section-heading"><div><p class="eyebrow">PROGNÓSTICO · MODELO SLES ADAPTADO</p><h3>Chance estimada de vencer a série MD3</h3></div><span class="chip">Drafts iguais nas partidas · ranks iguais</span></div><div class="forecast-head"><div><span>Meu time</span><strong>${pct(prediction.setProbability * 100)}</strong></div><div><span>Adversários</span><strong>${pct(prediction.opponentProbability * 100)}</strong></div></div><div class="forecast-bar" aria-hidden="true"><span style="width:${prediction.setProbability * 100}%"></span></div><div class="forecast-score-heading"><strong>Placar mais provável: ${prediction.expected}</strong><span>Meus pontos – pontos dos adversários</span></div><div class="forecast-scores">${labels.map((label, i) => `<div class="forecast-score ${label === prediction.expected ? 'likely' : ''}"><strong>${label}</strong><span>${pct(prediction.scores[i] * 100)}</span><div><i style="width:${prediction.scores[i] * 100}%"></i></div></div>`).join('')}</div><p class="hint">Estimativa estatística do draft, não garantia de resultado. Os placares 2–0 e 2–1 somam a chance do seu time vencer.</p><details class="forecast-method"><summary>Fonte e método do prognóstico</summary><p>Modelo público do Sles de ${esc(new Date(prediction.modelTime).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}, horário de Brasília. Chance estimada em uma partida: ${pct(prediction.gameProbability * 100)}.</p><p>Implementação local com força no mapa, counters, sinergias, funções e popularidade. Usa a calibração de série e parâmetros de placar do Sles, ajustados para simetria entre os lados e soma coerente das probabilidades. Sem ajuste de Elo, habilidade individual, personalização ou mistura com scrims; pode divergir da página do Sles.</p><p>Não é um consenso das três fontes. As médias dos cartões são do Planet; o ranking de picks agora combina as fontes disponíveis e o meta. <a href="https://slesdrafts.com/engine" target="_blank" rel="noreferrer">Fonte: Slesdrafts</a>.</p></details></section>`;
}
function drawRecommendations() {
  const teams = E.teams(state), allies = teams[recommendTeam], enemies = teams[1 - recommendTeam], slots = teamEmptySlots(recommendTeam);
  $('myTeamButton').classList.toggle('active', recommendTeam === 0); $('enemyTeamButton').classList.toggle('active', recommendTeam === 1);
  $('myTeamButton').setAttribute('aria-pressed', String(recommendTeam === 0)); $('enemyTeamButton').setAttribute('aria-pressed', String(recommendTeam === 1));
  $('recommendTitle').textContent = slots.length === 1 ? `Última escolha ${recommendTeam ? 'dos adversários' : 'do seu time'}` : `Melhores escolhas ${recommendTeam ? 'para os adversários' : 'para o seu time'}`;
  const named = names => names.length ? names.map(tierText).join(', ') : 'nenhum';
  $('recommendContext').textContent = `Aliados: ${named(allies)}. Adversários: ${named(enemies)}. ${slots.length ? `Sugestões para o pick ${slots[0] + 1}.` : 'Este time está completo.'}`;
  $('pairSection').hidden = true;
  $('prioritySelect').disabled = !slots.length;
  if (!slots.length) {
    if (state.picks.every(Boolean)) drawCompleteDraft();
    else { $('priorityHint').textContent = 'Este time está completo; selecione o outro time para analisar as escolhas restantes.'; $('recommendations').innerHTML = '<div class="empty">Os três picks deste time estão preenchidos. Remova uma escolha para comparar alternativas ou selecione o outro time.</div>'; }
    return;
  }
  const priority = $('prioritySelect').value;
  $('priorityHint').textContent = priority === 'counter' && enemies.length ? 'Somente confronto médio favorável no Planet. Com a mesma cobertura, compara o consenso contextual, meta, counters e sinergias. Relações negativas descontam pontos.' : priority === 'coverage' && enemies.length ? 'Ordena pela cobertura de counters, sem excluir médias negativas. A nota geral desempata e considera sinergias.' : !enemies.length && priority !== 'balanced' ? 'Sem inimigos marcados: mostrando opções pelo mapa e sinergia. Adicione um adversário para ativar counters.' : 'Equilíbrio geral: o mapa pode compensar confrontos negativos. Com aliados, a sinergia recebe mais peso e relações negativas descontam pontos.';
  const ranked = E.prioritize(E.rank(ctx, { allies, enemies, bans: state.bans.filter(Boolean), limit: Infinity }), enemies.length ? priority : 'balanced').slice(0, 6);
  $('recommendations').innerHTML = ranked.length ? `<div class="recommend-grid">${ranked.map((r, i) => `<article class="recommend-card"><div class="candidate-top">${portrait(r.name)}<div><h3>${nameHTML(r.name)}</h3><p>${i === 0 ? ['coverage', 'counter'].includes(priority) && enemies.length ? 'MELHOR COBERTURA FAVORÁVEL' : 'MELHOR NOTA GERAL' : `ALTERNATIVA ${i + 1}`}</p></div><div class="score">${signed(r.score)}<small>nota geral</small></div></div><div class="metric-grid"><div><span>No mapa</span><strong>${pct(r.mapWinRate)}</strong></div><div><span>Counter</span><strong class="${tone(r.matchup)}">${signed(r.matchup)}</strong></div><div><span>Sinergia</span><strong class="${tone(r.synergy)}">${signed(r.synergy)}</strong></div></div>${r.matchup < 0 ? '<p class="matchup-warning">Boa nota geral, mas confronto médio desfavorável.</p>' : ''}${metaHTML(r)}${reasons(r)}<button class="button ${i ? 'secondary' : ''}" data-pick="${esc(r.name)}" data-team="${recommendTeam}">Escolher · pick ${slots[0] + 1}</button></article>`).join('')}</div>` : `<div class="empty">${priority === 'counter' && enemies.length ? 'Nenhum candidato disponível com confronto médio favorável. Use Equilíbrio para comparar opções de mapa, incluindo desvantagens.' : 'Nenhum candidato disponível para este mapa.'}</div>`;
  const pair = pairSlots(recommendTeam);
  if (pair.length && allies.length <= 1) {
    const pairs = E.rankPairs(ctx, { allies, enemies, bans: state.bans.filter(Boolean), limit: 3, priority });
    $('pairSection').hidden = !pairs.length;
    $('pairRecommendations').innerHTML = pairs.map(r => `<article class="pair-card"><div class="pair-portraits">${r.names.map(n => portrait(n, 'small')).join('')}</div><h4>${r.names.map(n => nameHTML(n)).join(' + ')}</h4><p>Nota conjunta: <strong>${signed(r.score)}</strong><br>Sinergia da dupla: <span class="${tone(r.synergy)}">${signed(r.synergy)}</span></p><button class="text-button" data-pair="${esc(r.names.join('|'))}" data-team="${recommendTeam}">Usar nos picks ${pair.map(i => i + 1).join(' e ')}</button></article>`).join('');
  }
}
function resolveBrawler(text, unavailable = []) { return E.resolveName(text, pool, display, unavailable); }
function empty(text) { return `<div class="empty">${esc(text)}</div>`; }
function listRow(row, index, type) {
  const metric = type === 'map' ? row.wr : row.advantage;
  return `<div class="analysis-row"><span class="rank">${String(index + 1).padStart(2, '0')}</span>${portrait(row.name || row.brawler, 'small')}<div class="row-name"><button class="row-query" data-query="${esc(row.name || row.brawler)}">${nameHTML(row.name || row.brawler)}</button><small>${type === 'map' ? `Escolha: ${pct(row.ur)}` : `No mapa: ${pct(row.mapWinRate)}`}</small></div><div class="row-number ${type === 'map' ? '' : tone(metric)}">${type === 'map' ? pct(metric) : signed(metric)}<small>${type === 'map' ? 'vitórias' : 'vantagem no modo'}</small></div></div>`;
}
function drawExplore() {
  const raw = $('brawlerSearch').value.trim(), target = resolveBrawler(raw), intent = $('intentSelect').value;
  queryTarget = target;
  const blocked = excluded();
  $('mapSubtitle').textContent = `${mapName(ctx.map)} · apenas disponíveis`;
  const rows = (ctx.map.individual || []).filter(r => !blocked.includes(r.brawler)).sort((a, b) => b.wr - a.wr).slice(0, showing);
  $('mapList').innerHTML = rows.length ? rows.map((r, i) => listRow(r, i, 'map')).join('') : empty('Nenhum brawler disponível.');
  $('queryAction').textContent = intent === 'play' ? 'Adicionar ao meu time' : 'Adicionar aos adversários';
  $('queryAction').disabled = !target || blocked.includes(target) || !teamEmptySlots(intent === 'play' ? 0 : 1).length;
  if (!target) {
    $('counterList').innerHTML = empty(raw ? 'Nome não reconhecido. Selecione uma opção da lista.' : 'Digite um brawler para encontrar respostas contra ele.');
    $('synergyList').innerHTML = empty('Escolha um brawler para ver parceiros em dupla.');
    $('counterSubtitle').textContent = 'Quem tem vantagem contra o brawler'; $('synergySubtitle').textContent = 'Quem combina com o brawler';
    $('querySummary').textContent = 'Digite um nome em português ou inglês. Consultar um brawler não altera os picks.'; return;
  }
  $('counterSubtitle').textContent = `Contra ${tierText(target)} · ${modeName(ctx.map)}`;
  $('synergySubtitle').textContent = `Com ${tierText(target)} · ${modeName(ctx.map)}`;
  const counters = E.direct(ctx, target, 'matchup', blocked).filter(r => r.advantage > 0).slice(0, showing), synergies = E.direct(ctx, target, 'synergy', blocked).filter(r => r.advantage > 0).slice(0, showing);
  $('counterList').innerHTML = counters.length ? counters.map((r, i) => listRow(r, i, 'counter')).join('') : empty('Nenhum counter favorável disponível com dados neste recorte.');
  $('synergyList').innerHTML = synergies.length ? synergies.map((r, i) => listRow(r, i, 'synergy')).join('') : empty('Nenhuma sinergia positiva disponível com dados neste recorte.');
  $('querySummary').textContent = `${intent === 'play' ? `Para jogar com ${tierText(target)}, confira parceiros e ameaças para banir.` : `Para enfrentar ${tierText(target)}, compare os counters com o desempenho no mapa.`}${blocked.includes(target) ? ' Este brawler já está marcado no draft; a consulta continua disponível.' : ''}`;
}
function drawDataDate() {
  const date = data.manifest.collectedAt;
  const fmt = value => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  $('dataDate').textContent = date ? `Última atualização: ${fmt(date)} (Brasília)` : 'Data de atualização indisponível';
}
function render() { setContext(); drawMapOptions(); drawMapMeta(); drawDraft(); drawRecommendations(); drawExplore(); drawBans(); }
function openPicker(kind, index) {
  dialogTarget = { kind, index };
  const team = kind === 'picks' ? E.order(state.first)[index] : Math.floor(index / 3);
  $('pickerTitle').textContent = `${kind === 'picks' ? `Pick ${index + 1}` : `Ban ${index % 3 + 1}`} · ${team ? 'adversários' : 'meu time'}`;
  $('pickerEyebrow').textContent = kind === 'picks' ? 'ESCOLHA UM BRAWLER' : 'BLOQUEIE UM BRAWLER';
  $('pickerSearch').value = ''; drawPicker(); $('pickerDialog').showModal(); $('pickerSearch').focus();
}
function drawPicker() {
  if (!dialogTarget) return;
  const { kind, index } = dialogTarget, search = E.normalize($('pickerSearch').value), current = state[kind][index];
  const blocked = new Set(excluded().filter(name => name !== current));
  const candidates = pool.filter(name => E.normalize(`${name} ${display(name)}`).includes(search)).sort((a, b) => display(a).localeCompare(display(b), 'pt-BR'));
  $('pickerHint').textContent = `${candidates.length} brawlers · escolhas e bans já usados ficam bloqueados`;
  $('pickerHint').className = 'hint';
  $('pickerGrid').innerHTML = candidates.map(name => `<button class="picker-item" data-select="${esc(name)}" ${blocked.has(name) ? 'disabled' : ''}>${portrait(name, 'small')}<span><strong>${nameHTML(name)}</strong><small>${blocked.has(name) ? 'Indisponível' : ctx.rows.has(name) ? `${pct(ctx.rows.get(name).wr)} no mapa` : 'Sem dados neste mapa'}</small></span></button>`).join('') || empty('Nenhum brawler encontrado.');
}
async function readJSON(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Não foi possível carregar ${url} (HTTP ${response.status}).`);
  return response.json();
}
async function loadData() {
  const bundle = await readJSON('/data/snapshot.json');
  const { maps, props, manifest, icons, pairs, model, roles, meta } = bundle;
  const modes = Object.keys(pairs), values = Object.values(pairs);
  data = { maps, names: props.names, manifest, icons: icons.icons, pairs };
  try { data.forecast = model ? window.DraftForecast.prepare(model,roles.roles) : null; } catch { data.forecast = null; }
  data.metaSnapshot = meta; data.evidence = window.DraftEvidence.prepare(meta,data.forecast);
  pool = [...new Set(values.flatMap(v => v.brawlers))];
  $('brawlerNames').innerHTML = pool.map(name => `<option value="${esc(display(name))}">${esc(tierText(name))}</option>`).join('');
  if (!maps[state.mapId]) state.mapId = Object.keys(maps).find(id => maps[id].active);
  drawDataDate(); drawSourceMethod();
}
document.addEventListener('click', event => {
  const button = event.target.closest('button'); if (!button || button.disabled || !data) return;
  if (button.dataset.open) return openPicker(button.dataset.open, Number(button.dataset.index));
  if (button.dataset.remove) return mutate(draft => { draft[button.dataset.remove][Number(button.dataset.index)] = null; });
  if (button.dataset.select && dialogTarget) {
    const { kind, index } = dialogTarget; const changed = mutate(draft => { draft[kind][index] = button.dataset.select; }); $('pickerDialog').close(); if (changed && kind === 'picks') focusNextPick(); return;
  }
  if (button.dataset.ban) { const i=state.bans.findIndex(n=>!n); if(i>=0)return mutate(d=>{d.bans[i]=button.dataset.ban;}); }
  if (button.dataset.pick) return put(button.dataset.pick, Number(button.dataset.team));
  if (button.dataset.reopenLast !== undefined) {
    const team = Number(button.dataset.reopenLast), order = E.order(state.first);
    const index = order.map((s, i) => s === team && state.picks[i] ? i : -1).filter(i => i >= 0).pop();
    recommendTeam = team; return mutate(draft => { draft.picks[index] = null; });
  }
  if (button.dataset.pair) {
    const team = Number(button.dataset.team), slots = pairSlots(team), names = button.dataset.pair.split('|');
    if (slots.length !== 2) return message('As próximas escolhas deste time não formam uma rodada dupla.');
    if (mutate(draft => { slots.forEach((slot, i) => { draft.picks[slot] = names[i]; }); })) focusNextPick(); return;
  }
  if (button.dataset.query) { $('brawlerSearch').value = display(button.dataset.query); drawExplore(); }
});
$('mapSearch').addEventListener('input',()=>{drawMapOptions();setMapMenu(true);});
$('mapMenuButton').onclick=()=>setMapMenu($('mapMenuPanel').hidden,true);
$('mapMenuButton').addEventListener('keydown',event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();setMapMenu(true,true);}});
$('mapOptions').addEventListener('click',event=>{const option=event.target.closest('[data-map-id]');if(!option)return;const id=option.dataset.mapId;setMapMenu(false);if(id!==state.mapId)mutate(draft=>{draft.mapId=id;});$('mapMenuButton').focus({preventScroll:true});});
$('mapOptions').addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();setMapMenu(false);$('mapMenuButton').focus();return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();const options=[...$('mapOptions').querySelectorAll('[role="option"]')];if(!options.length)return;
  const index=options.indexOf(document.activeElement),next=event.key==='Home'?0:event.key==='End'?options.length-1:event.key==='ArrowDown'?Math.min(options.length-1,index+1):Math.max(0,index-1);options.forEach(o=>o.tabIndex=-1);options[next].tabIndex=0;options[next].focus();
});
$('mapSearch').addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();setMapMenu(true,true);}else if(event.key==='Escape'){event.preventDefault();setMapMenu(false);}});
document.addEventListener('click',event=>{if(!event.target.closest('.map-control')&&event.target!==$('mapSearch'))setMapMenu(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('mapMenuPanel').hidden)setMapMenu(false);});
document.addEventListener('focusin',event=>{if(!event.target.closest('.map-control')&&event.target!==$('mapSearch'))setMapMenu(false);});
$('mapSelect').addEventListener('change', event => mutate(draft => { draft.mapId = event.target.value; }));
$('firstSelect').addEventListener('change', event => { if (mutate(draft => { draft.first = Number(event.target.value); })) focusNextPick(); });
$('brawlerSearch').addEventListener('input', () => { drawExplore(); drawBans(); }); $('intentSelect').addEventListener('change', () => { if ($('intentSelect').value === 'counter') { $('prioritySelect').value = 'counter'; drawRecommendations(); } drawExplore(); drawBans(); });
$('pickerSearch').addEventListener('input', drawPicker);
$('pickerSearch').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || !dialogTarget) return;
  event.preventDefault();
  const { kind, index } = dialogTarget;
  const current = state[kind][index];
  const name = resolveBrawler(event.target.value, excluded().filter(n => n !== current));
  if (!name) return;
  if (name !== current && blockedMessage(name)) { $('pickerHint').textContent = blockedMessage(name); $('pickerHint').className = 'hint negative'; return; }
  if (mutate(draft => { draft[kind][index] = name; })) { $('pickerDialog').close(); if (kind === 'picks') focusNextPick(); }
});
$('prioritySelect').addEventListener('change', drawRecommendations);
$('closePicker').onclick = () => $('pickerDialog').close(); $('closeHelp').onclick = () => $('helpDialog').close();
$('helpButton').onclick = () => $('helpDialog').showModal();
$('nextSlotButton').onclick = () => { const next = E.nextPick(state.picks); if (next >= 0) openPicker('picks', next); };
$('myTeamButton').onclick = () => { recommendTeam = 0; drawRecommendations(); drawBans(); };
$('enemyTeamButton').onclick = () => { recommendTeam = 1; drawRecommendations(); drawBans(); };
$('queryAction').onclick = () => { if (queryTarget) { if ($('intentSelect').value === 'counter') $('prioritySelect').value = 'counter'; put(queryTarget, $('intentSelect').value === 'play' ? 0 : 1); } };
$('showMoreButton').onclick = () => { showing = showing === 7 ? 20 : 7; $('showMoreButton').textContent = showing === 7 ? 'Mostrar mais resultados' : 'Mostrar menos resultados'; drawExplore(); };
$('resetButton').onclick = () => mutate(draft => { draft.picks.fill(null); draft.bans.fill(null); });
$('undoButton').onclick = () => { if (history.length) { state = history.pop(); save(); message(''); render(); } };
$('demoButton').onclick = () => {
  try {
    const generated = E.generateDemo(ctx, state.first);
    mutate(draft => { Object.assign(draft, generated); }, true);
    message(`Exemplo completo criado em ${mapName(ctx.map)}. Os bans protegem os times simulados; veja as justificativas abaixo do quadro.`);
  } catch (error) { message(error.message); }
};
for (const [id, kind, team, statusId] of [['myPickInput', 'picks', 0, 'myPickStatus'], ['enemyPickInput', 'picks', 1, 'enemyPickStatus'], ['banInput', 'bans', 0, 'banStatus']]) {
  $(id).addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault(); if (!data) return;
    const name = resolveBrawler(event.target.value, excluded());
    if (!name) { $(statusId).textContent = 'Nome não reconhecido. Use português, inglês ou selecione na lista.'; $(statusId).className = 'entry-status negative'; return; }
    try {
      const unavailable = blockedMessage(name); if (unavailable) throw new Error(unavailable);
      const next = E.appendName(state, name, kind, team);
      if (kind === 'picks' && team === 1 && !E.teams(state)[1].length) $('prioritySelect').value = 'counter';
      if (mutate(draft => Object.assign(draft, next))) {
        event.target.value = ''; $(statusId).textContent = `${display(name)} adicionado. ${kind === 'bans' ? `${state.bans.filter(Boolean).length}/6 bans.` : `${E.teams(state)[team].length}/3 picks.`}`;
        $(statusId).className = 'entry-status positive';
        if (kind === 'picks' || state.bans.every(Boolean)) focusNextPick();
      }
    } catch (error) { $(statusId).textContent = error.message; $(statusId).className = 'entry-status negative'; }
  });
}
document.addEventListener('error', event => { if (event.target.matches?.('img.brawler-icon') && !event.target.src.endsWith('/assets/unknown.svg')) event.target.src = '/assets/unknown.svg'; }, true);
$('refreshButton').onclick = async () => {
  if (busy) return; busy = true; $('refreshButton').disabled = true; $('refreshButton').textContent = 'Atualizando…';
  try {
    const result = await window.DraftPWA.refresh();
    if (result.changed) { save(); location.reload(); return; }
    message(result.warning || (result.cached ? 'Coleta recente: mantivemos a base atual (intervalo mínimo de 15 minutos).' : 'Você já está com a base publicada mais recente.'));
  } catch(error) { message('Atualização indisponível. A última base offline foi preservada. '+error.message); }
  finally { busy = false; $('refreshButton').disabled = false; $('refreshButton').textContent = 'Atualizar estatísticas'; }
};
(async function init() {
  try {
    try { const saved = JSON.parse(localStorage.getItem(STORE)); if (saved && !E.validateDraft(saved)) state = saved; } catch { /* Estado novo se o armazenamento estiver corrompido. */ }
    await loadData();
    if ([...state.picks, ...state.bans].filter(Boolean).some(name => !pool.includes(name))) state.picks = Array(6).fill(null), state.bans = Array(6).fill(null);
    render();
  } catch (error) { message(`${error.message} Abra o protótipo usando iniciar.cmd para carregar os arquivos pelo servidor local.`); }
})();

function metaHTML(row) {
  if(!row.meta)return '<p class="hint">Meta indisponível nesta base.</p>';
  const m=row.meta, labels={planet:'Planet',sles:'Sles'};
  return `<div class="meta-strip"><strong class="tier-badge">Meta ${esc(m.tier||'—')}</strong><span>Top 25% em ${row.agreement}/${row.sourceCount} fontes disponíveis</span></div><details class="source-detail"><summary>${m.disagreement?'Tiers discordam bastante · ':''}Ver fontes e cálculo</summary><p>${m.votes.map(v=>esc(labels[v.source])+': <strong>'+esc(v.tier)+'</strong> ('+esc(v.kind)+')').join('<br>')}</p><p>${row.evidence.map(e=>esc(labels[e.source])+': posição relativa '+Math.round(e.percentile*100)+'% · '+esc(e.scope)).join('<br>')}</p><p>Nota Planet: ${signed(row.planetScore)} · bônus do meta: ${signed(m.bonus)}. Concordância é sobre o ranking, não confiança estatística.</p></details>`;
}
function drawBans(){
  const teams=E.teams(state), own=[...teams[recommendTeam]];
  if($('intentSelect').value==='play'&&queryTarget&&!excluded().includes(queryTarget))own.push(queryTarget);
  const rows=E.rank(ctx,{enemies:own,bans:excluded(),limit:Infinity}).map(r=>({...r,banScore:r.score+Math.max(0,r.matchup||0)*.4})).sort((a,b)=>b.banScore-a.banScore||a.name.localeCompare(b.name)).slice(0,6);
  $('banSuggestions').innerHTML=rows.map(r=>`<article class="ban-card"><div class="candidate-top">${portrait(r.name,'small')}<h3>${nameHTML(r.name)}</h3></div><p>No mapa: <strong>${pct(r.mapWinRate)}</strong>${own.length?' · vantagem contra o time: <strong class="'+tone(r.matchup)+'">'+signed(r.matchup)+'</strong>':''}</p>${metaHTML(r)}<button class="button secondary" data-ban="${esc(r.name)}" ${state.bans.every(Boolean)?'disabled':''}>Adicionar ban</button></article>`).join('');
}
function drawSourceMethod(){
  const labels={planet:'Planet',sles:'Sles'}, fmt=d=>d?new Date(d).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'não publicada';
  $('sourceMethod').innerHTML=`<p>PWA com cópia offline: dados e ícones são salvos após o primeiro carregamento completo. Sem coleta externa durante os picks. No servidor local, Atualizar estatísticas coleta Planet e Sles (intervalo mínimo de 15 minutos). Na hospedagem, o botão baixa a base publicada mais recente; a coleta é feita antes da publicação. Sem internet ou com erro, fica a última cópia completa. O navegador pode remover dados se você limpar o armazenamento.</p><p>Contexto: cada fonte ordena os candidatos disponíveis. Combinamos posições relativas com pesos Planet 55%, Sles 45%, renormalizados quando falta cobertura. Planet usa mapa, counters e sinergias do modo. Sles usa uma adaptação local do modelo para mapa e draft.</p><p>Nota final = 60% da nota contextual Planet + consenso de posições (−4 a +4) + bônus de meta (−2,7 a +2,7). O bônus usa uma mediana ponderada ordinal: Planet 55%, Sles 45%; em empate, prevalece Planet. Como as fontes definem tiers de maneiras diferentes, essa é uma regra prática de agregação, não uma medição calibrada do meta. Sem uma fonte, seus dados não contam como zero.</p><p>Top 25% em X/Y fontes indica quantas colocam o candidato no quartil superior entre os disponíveis neste draft; empates compartilham a posição média. Não significa que o site sugeriu literalmente esse pick. Bans usam o mesmo consenso mais ameaça aos picks do time analisado. Duplas combinam nota Planet, bônus de meta e contribuição limitada do modelo Sles para a dupla; a avaliação das duplas usa as duas fontes.</p><p>A lista geral do Sles foi encontrada no cliente público, com 101 nomes reconhecidos, mas sem data editorial. Ela é distinta do modelo Sles atualizado. Não a apresentamos como uma tier list ranqueada atualizada na hora. Planet tem 109 tiers gerais por vitórias. Tiers ausentes ficam sem voto.</p>${Object.entries(data.metaSnapshot?.sources||{}).map(([id,v])=>'<p><strong>'+labels[id]+'</strong> · '+Object.keys(v.tiers||{}).length+' tiers · coletado '+esc(fmt(v.collectedAt))+' · data da fonte: '+esc(fmt(v.sourceUpdatedAt))+'<br>'+esc(v.tierKind)+(v.status==='cached'?'<br>Última tentativa falhou; cópia preservada. '+esc(v.lastError||''):'')+' · <a target="_blank" rel="noreferrer" href="'+esc(v.url)+'">Abrir fonte</a></p>').join('')}`;
  $('helpDialog').querySelector('.help-content').innerHTML='<p>Selecione mapa e first pick. Digite abreviações e pressione Enter; o foco segue a ordem do draft. Um nome banido ou escolhido gera aviso. Bans sugeridos protegem o time selecionado na área de recomendações; consultar um brawler em Quero jogar também orienta os bans.</p>'+$('sourceMethod').innerHTML+'<h3>Prognóstico MD3</h3><p>Com seis picks, usa o modelo público Sles adaptado localmente para ranks iguais e o mesmo draft entre partidas. Os placares somam 100% e o resultado é simétrico entre os lados. Não é um consenso das três fontes nem garantia de vitória.</p><h3>Salvar o quadro</h3><p>O draft fica salvo neste navegador. Limpar draft começa outra partida. Trocar mapa e first pick mantém as escolhas.</p>';
}
