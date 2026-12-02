'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = __dirname;
const dataRoot = path.join(root, 'data');
const pwaMode=process.env.BRAWL_DRAFT_STATIC==='1'?'hosted':'local';
require('./build-pwa.cjs').build(root,pwaMode);
const port = Number(process.env.BRAWL_DRAFT_PORT || 3210);
const sources = ['brawlers.json.gz', 'pl-results.json.gz', ...['brawlBall', 'gemGrab', 'bounty', 'heist', 'hotZone', 'knockout'].map(mode => `draft/pairs-${mode}.json.gz`)];
const base = 'https://storage.googleapis.com/brawlanalyzer-public/';
let refreshing = null;
let lastRefresh = 0;
function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); }
function validate(file, value) {
  if (file === 'brawlers.json.gz' && (!Array.isArray(value) || !value.length)) throw new Error('Catálogo inválido.');
  if (file === 'pl-results.json.gz' && (!value || !Object.keys(value).length || !Object.values(value).every(m => typeof m.mode === 'string' && Array.isArray(m.individual)))) throw new Error('Mapas inválidos.');
  if (file.startsWith('draft/')) {
    const n = value.brawlers?.length;
    if (!n || file !== `draft/pairs-${value.mode}.json.gz`) throw new Error('Modo incompatível.');
    for (const kind of ['matchup', 'synergy']) for (const metric of ['adv', 'wr']) {
      const matrix = value[kind]?.[metric];
      if (!Array.isArray(matrix) || matrix.length !== n || matrix.some(row => !Array.isArray(row) || row.length !== n || row.some(v => v !== null && !Number.isFinite(v)))) throw new Error('Matriz inválida.');
    }
  }
}
async function refresh() {
  const previous = JSON.parse(fs.readFileSync(path.join(dataRoot,'manifesto.json'),'utf8'));
  const staged = [], manifest = { ...previous, collectedAt: new Date().toISOString(), files: [] };
  let warning;
  for (const file of sources) {
    const cached = previous.files?.find(r=>r.source===base+file), headers={};
    if(cached?.etag)headers['If-None-Match']=cached.etag;else if(cached?.lastModified)headers['If-Modified-Since']=cached.lastModified;
    const response = await fetch(base + file, { headers, signal: AbortSignal.timeout(25000) });
    if(response.status===304){const local=JSON.parse(fs.readFileSync(path.join(dataRoot,cached.filename),'utf8'));validate(file,local);manifest.files.push({...cached,checkedAt:manifest.collectedAt,unchanged:true});continue;}
    if (!response.ok) throw new Error(`A fonte retornou HTTP ${response.status}.`);
    let bytes = Buffer.from(await response.arrayBuffer());
    if (bytes[0] === 31 && bytes[1] === 139) bytes = zlib.gunzipSync(bytes);
    const value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    validate(file, value);
    const filename = file.replaceAll('/', '-').replace(/\.gz$/, '');
    staged.push([filename, JSON.stringify(value)]);
    manifest.files.push({ source: base + file, filename, lastModified: response.headers.get('last-modified'), etag: response.headers.get('etag') });
  }
  try {
    const source = 'https://slesdrafts.com/modell/slengine.json';
    const response = await fetch(source, { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const model = await response.json();
    if (model.v !== 2 || !Array.isArray(model.br) || model.br.length < 50 || !model.w || !Array.isArray(model.ma) || !Number.isFinite(Date.parse(model.t))) throw new Error('Formato inválido');
    staged.push(['sles-model.json', JSON.stringify(model)]);
    manifest.sles = { source, modelTime: model.t, fetchedAt: new Date().toISOString() };
  } catch { warning = 'Não foi possível atualizar o Sles; o modelo local anterior foi mantido.'; }
  const metaFile=path.join(dataRoot,'meta-sources.json');
  try {
    const result=await require('./collect-meta.cjs').collect(JSON.parse(fs.readFileSync(metaFile,'utf8')),JSON.parse((staged.find(r=>r[0]==='draft-pairs-knockout.json')||[])[1]||fs.readFileSync(path.join(dataRoot,'draft-pairs-knockout.json'),'utf8')).brawlers);
    staged.push(['meta-sources.json',JSON.stringify(result.snapshot,null,2)]);
    if(result.warnings.length)warning=[warning,...result.warnings].filter(Boolean).join(' ');
  } catch(e){warning=[warning,'Tiers mantidos: '+e.message].filter(Boolean).join(' ');}
  // Nenhum arquivo é alterado antes de todas as respostas serem validadas.
  const backups = staged.map(([name]) => [name, fs.readFileSync(path.join(dataRoot, name))]);
  backups.push(['manifesto.json', fs.readFileSync(path.join(dataRoot, 'manifesto.json'))]);
  try {
    for (const [name, content] of staged) fs.writeFileSync(path.join(dataRoot, name), content);
    fs.writeFileSync(path.join(dataRoot, 'manifesto.json'), JSON.stringify(manifest, null, 2));
    require('./build-pwa.cjs').build(root,pwaMode);
  } catch (error) {
    for (const [name, content] of backups) fs.writeFileSync(path.join(dataRoot, name), content);
    require('./build-pwa.cjs').build(root,pwaMode);
    throw error;
  }
  lastRefresh = Date.now(); return { ok: true, collectedAt: manifest.collectedAt, warning };
}
const publicFiles = new Set(['index.html', 'style.css', 'app.js', 'engine.js', 'forecast.js', 'evidence.js', 'theme.js', 'pwa.js', 'sw.js', 'manifest.webmanifest', 'offline-index.json', 'config.json', ...fs.readdirSync(dataRoot).filter(name => name.endsWith('.json')).map(name => `data/${name}`)]);
for (const name of fs.readdirSync(path.join(root, 'assets/brawlers'))) if (name.endsWith('.webp')) publicFiles.add(`assets/brawlers/${name}`);
publicFiles.add('assets/unknown.svg');
for(const name of fs.readdirSync(path.join(root,'assets/brand')))if(name.endsWith('.png'))publicFiles.add('assets/brand/'+name);
for(const name of fs.readdirSync(path.join(root,'assets/modes')))if(name.endsWith('.png'))publicFiles.add('assets/modes/'+name);
for(const name of fs.readdirSync(path.join(root,'assets/pwa')))publicFiles.add('assets/pwa/'+name);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const expectedHost = `127.0.0.1:${port}`;
  if (req.headers.host !== expectedHost && req.headers.host !== `localhost:${port}`) return json(res, 403, { error: 'Host não permitido.' });
  let pathname; try { pathname = decodeURIComponent(new URL(req.url, `http://${expectedHost}`).pathname); } catch { return json(res, 400, { error: 'URL inválida.' }); }
  if (pathname === '/api/refresh') {
    if(pwaMode==='hosted')return json(res,404,{error:'Coleta disponível apenas na versão local.'});
    if (req.method !== 'POST') return json(res, 405, { error: 'Use POST.' });
    if (req.headers['x-draft-client'] !== 'local') return json(res, 403, { error: 'Cliente inválido.' });
    const origin = req.headers.origin;
    if (origin && ![`http://${expectedHost}`, `http://localhost:${port}`].includes(origin)) return json(res, 403, { error: 'Origem inválida.' });
    if (Date.now() - lastRefresh < 15 * 60 * 1000) return json(res, 200, { ok: true, cached: true });
    if (refreshing) return json(res, 409, { error: 'Uma atualização já está em andamento.' });
    try { refreshing = refresh(); json(res, 200, await refreshing); } catch (error) { json(res, 502, { error: error.message }); } finally { refreshing = null; }
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'Método não permitido.' });
  if (pathname === '/health') return json(res, 200, { ok: true, app: 'brawl-draft', version: '0.6.0' });
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (!publicFiles.has(relative)) return json(res, 404, { error: 'Arquivo não encontrado.' });
  try {
    const content = fs.readFileSync(path.join(root, relative));
    res.writeHead(200, { 'Content-Type': types[path.extname(relative)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch { json(res, 500, { error: 'Não foi possível ler o arquivo local.' }); }
});
server.requestTimeout = 240000;
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `A porta ${port} já está em uso. Abra http://127.0.0.1:${port} ou defina BRAWL_DRAFT_PORT.` : error.message);
  process.exitCode = 1;
});
module.exports={refresh,validate};
if(require.main===module&&process.argv.includes('--refresh'))refresh().then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message);process.exitCode=1;});
else if(require.main===module)server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}`;
  console.log(`Brawl Draft disponível em ${url}\nMantenha esta janela aberta. Ctrl+C encerra o servidor.`);
  if (process.argv.includes('--open')) {
    const { spawn } = require('node:child_process');
    const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(command, [url], { stdio: 'ignore', windowsHide: true });
    child.on('error', () => console.log(`Abra ${url} no navegador.`));
    child.unref();
  }
});
