'use strict';
/**
 * Completa a imagem das notícias que chegam sem foto no feed: abre a página da matéria e lê a imagem de destaque
 * que o próprio portal declara para redes sociais (og:image / twitter:image).
 */
const { decodificarEntidades } = require('./util');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MAX_BYTES = 400 * 1024; // a tag og:image fica no <head>: não precisa baixar a página toda

/** Procura a imagem de destaque no HTML. Devolve URL absoluta ou ''. */
function extrairImagem(html, base) {
  const head = String(html || '').slice(0, MAX_BYTES);
  const metas = head.match(/<meta\b[^>]*>/gi) || [];
  const prioridade = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  let melhor = ''; let nivel = Infinity;
  for (const m of metas) {
    const nome = (m.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const conteudo = (m.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!nome || !conteudo) continue;
    const i = prioridade.indexOf(nome.toLowerCase());
    if (i >= 0 && i < nivel) { nivel = i; melhor = conteudo; }
  }
  if (!melhor) {
    const link = head.match(/<link\b[^>]*rel\s*=\s*["']image_src["'][^>]*>/i);
    if (link) melhor = (link[0].match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  }
  if (!melhor) return '';
  try {
    const u = new URL(decodificarEntidades(melhor.trim()), base);
    if (!/^https?:$/.test(u.protocol)) return '';
    if (u.protocol === 'http:') u.protocol = 'https:'; // o app roda em HTTPS: imagem http seria bloqueada
    // logotipos e imagens padrão do portal não ajudam
    if (/(logo|placeholder|default[-_]?(image|img|share|og)|sem[-_]?imagem|no[-_]?image)/i.test(u.pathname)) return '';
    if (/\.svg$/i.test(u.pathname)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

async function lerInicio(resp) {
  // lê só o começo da página (onde fica o <head>)
  if (!resp.body || !resp.body.getReader) return (await resp.text()).slice(0, MAX_BYTES);
  const leitor = resp.body.getReader(); const partes = []; let total = 0;
  try {
    while (total < MAX_BYTES) {
      const { done, value } = await leitor.read();
      if (done) break;
      partes.push(value); total += value.length;
      if (/<\/head>/i.test(Buffer.from(value).toString('latin1'))) break;
    }
  } finally {
    try { await leitor.cancel(); } catch { /* */ }
  }
  return Buffer.concat(partes.map((p) => Buffer.from(p))).toString('utf8');
}

async function buscarImagem(url, { timeoutMs = 10000 } = {}) {
  if (!/^https?:\/\//i.test(url) || /news\.google\./i.test(url)) return '';
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*;q=0.8', 'accept-language': 'pt-BR,pt;q=0.9' } });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || 'text/html')) return '';
    return extrairImagem(await lerInicio(r), r.url || url);
  } catch {
    return '';
  } finally {
    clearTimeout(t);
  }
}

module.exports = { buscarImagem, extrairImagem };
