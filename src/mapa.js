'use strict';
/**
 * API do mapa de problemas da cidade (/api/mapa/*): recebe fotos com coordenadas e serve o mapa compartilhado.
 * Qualquer pessoa envia; só aparece para todos depois que a equipe aprova. A equipe entra com o código TOKEN_EQUIPE.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { validar, STATUS, CATEGORIAS, GRAVIDADES } = require('../web/mapa/logica');

const MAX_FOTO = 3 * 1024 * 1024;
const MAX_CORPO = Math.ceil(MAX_FOTO * 4 / 3) + 20000;
const MAX_PENDENTES = 2000; // trava contra envio em massa enchendo o disco
const HORA = 3600e3;

class Falha extends Error { constructor(codigo, msg) { super(msg); this.codigo = codigo; } }

function criarMapa({ pasta, token, analisar = null, limiteIaDia = 300, confiarProxy = false }) {
  const fotos = path.join(pasta, 'fotos');
  fs.mkdirSync(fotos, { recursive: true });
  if (!token) {
    const arq = path.join(pasta, 'codigo-equipe.txt');
    if (!fs.existsSync(arq)) {
      fs.writeFileSync(arq, crypto.randomBytes(9).toString('base64url'), { mode: 0o600 });
      console.log(`Mapa: código da equipe criado em ${arq}`);
    }
    token = fs.readFileSync(arq, 'utf8').trim();
  }
  const db = new DatabaseSync(path.join(pasta, 'mapa.db'));
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS ocorrencias (
      id TEXT PRIMARY KEY, categoria TEXT NOT NULL, gravidade TEXT NOT NULL, status TEXT NOT NULL, descricao TEXT, endereco TEXT, bairro TEXT,
      lat REAL NOT NULL, lng REAL NOT NULL, precisao REAL, criada_em TEXT NOT NULL, recebida_em TEXT NOT NULL, atualizada_em TEXT NOT NULL,
      publicada INTEGER NOT NULL DEFAULT 0, tem_depois INTEGER NOT NULL DEFAULT 0);`);
  const st = {
    um: db.prepare('SELECT * FROM ocorrencias WHERE id = ?'),
    todas: db.prepare('SELECT * FROM ocorrencias ORDER BY criada_em DESC'),
    publicas: db.prepare('SELECT * FROM ocorrencias WHERE publicada = 1 ORDER BY criada_em DESC'),
    pendentes: db.prepare('SELECT COUNT(*) AS n FROM ocorrencias WHERE publicada = 0'),
    inserir: db.prepare(`INSERT INTO ocorrencias VALUES (@id,@categoria,@gravidade,@status,@descricao,@endereco,@bairro,@lat,@lng,@precisao,@criada_em,@recebida_em,@atualizada_em,@publicada,0)`),
    editar: db.prepare(`UPDATE ocorrencias SET categoria=@categoria, gravidade=@gravidade, status=@status, descricao=@descricao, endereco=@endereco, bairro=@bairro,
      publicada=@publicada, atualizada_em=@atualizada_em WHERE id=@id`),
    depois: db.prepare("UPDATE ocorrencias SET tem_depois = 1, status = 'resolvida', atualizada_em = ? WHERE id = ?"),
    apagar: db.prepare('DELETE FROM ocorrencias WHERE id = ?'),
  };
  const sair = (o) => ({ ...o, publicada: !!o.publicada, tem_depois: !!o.tem_depois });

  // limites por endereço de origem, em memória
  const usos = new Map();
  function limitar(chave, max, janela = HORA) {
    const agora = Date.now();
    if (usos.size > 5000) for (const [k, v] of usos) if (v.ate < agora) usos.delete(k);
    let u = usos.get(chave);
    if (!u || u.ate < agora) usos.set(chave, u = { n: 0, ate: agora + janela });
    if (++u.n > max) throw new Falha(429, 'muitos pedidos; tente de novo mais tarde');
  }
  const origem = (req) => (confiarProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;

  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
  const igual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
  const sessao = crypto.createHmac('sha256', token).update('sessao-equipe').digest('hex');
  const ehEquipe = (req) => {
    const m = /(?:^|;\s*)mapa_equipe=([0-9a-f]+)/.exec(req.headers.cookie || '');
    return !!m && igual(m[1], sessao);
  };
  const exigirEquipe = (req) => { if (!ehEquipe(req)) throw new Falha(403, 'só a equipe pode fazer isso'); };

  async function lerJson(req) {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Falha(415, 'envie JSON');
    const partes = []; let total = 0;
    for await (const p of req) {
      total += p.length;
      if (total > MAX_CORPO) throw new Falha(413, 'foto grande demais');
      partes.push(p);
    }
    try { return JSON.parse(Buffer.concat(partes).toString('utf8')) || {}; } catch { throw new Falha(400, 'JSON inválido'); }
  }
  function lerFoto(b64) {
    const b = typeof b64 === 'string' ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
    if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new Falha(400, 'a foto precisa ser JPEG');
    if (b.length > MAX_FOTO) throw new Falha(413, 'foto grande demais');
    return b;
  }
  function json(res, codigo, corpo, extra = {}) {
    res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
    res.end(JSON.stringify(corpo));
  }

  async function rotear(req, res, p) {
    const rota = `${req.method} ${p}`;
    const equipe = ehEquipe(req);
    if (rota === 'GET /config') return json(res, 200, { servidor: true, ia: !!analisar, equipe });
    if (rota === 'POST /entrar') {
      limitar(`entrar:${origem(req)}`, 10);
      const { codigo } = await lerJson(req);
      if (!igual(codigo || '', token)) throw new Falha(403, 'código incorreto');
      const seguro = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
      return json(res, 200, { equipe: true }, { 'set-cookie': `mapa_equipe=${sessao}; Path=/api/mapa; HttpOnly; SameSite=Strict; Max-Age=2592000${seguro}` });
    }
    if (rota === 'POST /sair') return json(res, 200, { equipe: false }, { 'set-cookie': 'mapa_equipe=; Path=/api/mapa; HttpOnly; SameSite=Strict; Max-Age=0' });
    if (rota === 'GET /ocorrencias') return json(res, 200, { equipe, ocorrencias: (equipe ? st.todas : st.publicas).all().map(sair) });

    if (rota === 'POST /ocorrencias') {
      if (!equipe) limitar(`enviar:${origem(req)}`, 60);
      const corpo = await lerJson(req);
      let o;
      try { o = validar(corpo); } catch (e) { throw new Falha(400, e.message); }
      if (st.um.get(o.id)) return json(res, 200, { ok: true, repetida: true }); // reenvio depois de queda de rede
      if (!equipe && st.pendentes.get().n >= MAX_PENDENTES) throw new Falha(503, 'fila de revisão cheia; tente mais tarde');
      const foto = lerFoto(corpo.foto);
      const agora = new Date().toISOString();
      if (!equipe) o.status = 'aberta';
      fs.writeFileSync(path.join(fotos, `${o.id}.jpg`), foto);
      st.inserir.run({ ...o, recebida_em: agora, atualizada_em: agora, publicada: equipe ? 1 : 0 });
      return json(res, 201, { ok: true, publicada: equipe });
    }
    if (rota === 'POST /analisar') {
      if (!analisar) throw new Falha(501, 'análise por IA não configurada');
      const corpo = await lerJson(req);
      const foto = lerFoto(corpo.foto);
      if (!equipe) limitar(`ia:${origem(req)}`, 40);
      limitar('ia:total', limiteIaDia, 24 * HORA);
      try { return json(res, 200, await analisar(foto)); } catch (e) {
        console.warn('análise da foto falhou:', e.message);
        throw new Falha(502, 'não consegui analisar a foto agora');
      }
    }
    const m = /^\/(ocorrencias|fotos)\/([0-9a-f-]{36})(\.jpg|-depois\.jpg|\/depois)?$/.exec(p);
    const o = m && st.um.get(m[2]);
    if (!o) throw new Falha(404, 'não encontrado');
    if (m[1] === 'fotos' && /jpg$/.test(m[3] || '') && req.method === 'GET') {
      if (!o.publicada && !equipe) throw new Falha(404, 'não encontrado');
      const arq = path.join(fotos, `${o.id}${m[3]}`);
      if (!fs.existsSync(arq)) throw new Falha(404, 'não encontrado');
      res.writeHead(200, { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' });
      return fs.createReadStream(arq).pipe(res);
    }
    if (m[1] === 'ocorrencias' && m[3] === '/depois' && req.method === 'POST') { // foto do conserto: marca como resolvida
      exigirEquipe(req);
      fs.writeFileSync(path.join(fotos, `${o.id}-depois.jpg`), lerFoto((await lerJson(req)).foto));
      st.depois.run(new Date().toISOString(), o.id);
      return json(res, 200, sair(st.um.get(o.id)));
    }
    if (m[1] === 'ocorrencias' && !m[3] && req.method === 'PATCH') {
      exigirEquipe(req);
      const c = await lerJson(req);
      for (const [campo, lista] of [['status', STATUS], ['categoria', CATEGORIAS], ['gravidade', GRAVIDADES]]) {
        if (c[campo] !== undefined && !lista.some((x) => x.id === c[campo])) throw new Falha(400, `${campo} inválido`);
      }
      const n = validar({ ...o, ...c, id: o.id, lat: o.lat, lng: o.lng, criada_em: o.criada_em });
      st.editar.run({ id: o.id, categoria: n.categoria, gravidade: n.gravidade, status: n.status, descricao: n.descricao, endereco: n.endereco, bairro: n.bairro,
        publicada: (typeof c.publicada === 'boolean' ? c.publicada : o.publicada) ? 1 : 0, atualizada_em: new Date().toISOString() });
      return json(res, 200, sair(st.um.get(o.id)));
    }
    if (m[1] === 'ocorrencias' && !m[3] && req.method === 'DELETE') {
      exigirEquipe(req);
      st.apagar.run(o.id);
      for (const f of ['.jpg', '-depois.jpg']) fs.rmSync(path.join(fotos, o.id + f), { force: true });
      return json(res, 200, { ok: true });
    }
    throw new Falha(405, 'método não aceito');
  }

  return {
    async tratar(req, res, caminho) {
      try { await rotear(req, res, caminho.slice('/api/mapa'.length)); } catch (e) {
        if (!(e instanceof Falha)) console.error('erro no mapa:', e);
        if (res.headersSent) return res.destroy();
        json(res, e.codigo || 500, { erro: e instanceof Falha ? e.message : 'erro interno' }, e.codigo === 413 ? { connection: 'close' } : {});
      }
    },
    fechar() { db.close(); },
  };
}
module.exports = { criarMapa };
