'use strict';
/**
 * Serve o app (pasta web/) e a API do mapa compartilhado.
 * Variáveis: PORT (3000), MAPA_PASTA (data), TOKEN_EQUIPE, ANTHROPIC_API_KEY, MODELO_IA, IA_LIMITE_DIA (300), CONFIAR_PROXY (false)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { criarMapa } = require('./mapa');
const { criarAnalise } = require('./analise');

const RAIZ = path.resolve(__dirname, '..');
const WEB = path.join(RAIZ, 'web');
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

const analisar = criarAnalise();
const mapa = criarMapa({ pasta: process.env.MAPA_PASTA || path.join(RAIZ, 'data'), token: process.env.TOKEN_EQUIPE, analisar,
  limiteIaDia: Number(process.env.IA_LIMITE_DIA || 300), confiarProxy: process.env.CONFIAR_PROXY === 'true' });

function texto(res, codigo, t) { res.writeHead(codigo, { 'content-type': 'text/plain; charset=utf-8' }); res.end(t); }
http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return texto(res, 400, 'endereço inválido'); }
  if (p === '/healthz') return texto(res, 200, 'ok');
  if (p.startsWith('/api/mapa/')) return mapa.tratar(req, res, p);
  if (p.endsWith('/')) p += 'index.html';
  const arquivo = path.normalize(path.join(WEB, p));
  if (p.includes('\0') || !arquivo.startsWith(WEB + path.sep) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) return texto(res, 404, 'não encontrado');
  res.writeHead(200, { 'content-type': MIME[path.extname(arquivo)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin' });
  fs.createReadStream(arquivo).pipe(res);
}).listen(PORT, () => console.log(`Problemas da Cidade em http://localhost:${PORT} (IA ${analisar ? 'ligada' : 'desligada'})`));
