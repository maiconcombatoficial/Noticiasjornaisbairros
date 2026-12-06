'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS noticias (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  titulo TEXT NOT NULL,
  titulo_chave TEXT NOT NULL,
  resumo TEXT,
  imagem TEXT,
  fonte_id TEXT,
  fonte_nome TEXT,
  via_gnews INTEGER DEFAULT 0,
  publicado_em TEXT,
  coletado_em TEXT,
  regioes TEXT NOT NULL DEFAULT '[]',
  bairros TEXT NOT NULL DEFAULT '[]',
  assuntos TEXT NOT NULL DEFAULT '[]',
  pauta INTEGER DEFAULT 0,
  agenda TEXT NOT NULL DEFAULT '',
  agenda_temas TEXT NOT NULL DEFAULT '[]',
  geral INTEGER DEFAULT 0,
  imagem_tentada INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_noticias_pub ON noticias(publicado_em);
CREATE INDEX IF NOT EXISTS idx_noticias_titulo ON noticias(titulo_chave);
CREATE TABLE IF NOT EXISTS fontes_status (
  fonte_id TEXT PRIMARY KEY,
  nome TEXT,
  tipo TEXT,
  ultimo_ok TEXT,
  ultimo_erro TEXT,
  erro TEXT,
  falhas_seguidas INTEGER DEFAULT 0,
  total_itens INTEGER DEFAULT 0,
  itens_ultima INTEGER DEFAULT 0,
  novos_ultima INTEGER DEFAULT 0,
  ultima_coleta TEXT,
  vazias_seguidas INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS meta (chave TEXT PRIMARY KEY, valor TEXT);
`;

function abrir(caminho) {
  if (caminho !== ':memory:') fs.mkdirSync(path.dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  // Migração: bancos criados antes da coluna 'assuntos'
  const colunas = db.prepare('PRAGMA table_info(noticias)').all().map((c) => c.name);
  if (!colunas.includes('assuntos')) db.exec("ALTER TABLE noticias ADD COLUMN assuntos TEXT NOT NULL DEFAULT '[]'");
  if (!colunas.includes('pauta')) db.exec('ALTER TABLE noticias ADD COLUMN pauta INTEGER DEFAULT 0');
  if (!colunas.includes('agenda')) db.exec("ALTER TABLE noticias ADD COLUMN agenda TEXT NOT NULL DEFAULT ''");
  if (!colunas.includes('agenda_temas')) db.exec("ALTER TABLE noticias ADD COLUMN agenda_temas TEXT NOT NULL DEFAULT '[]'");
  if (!colunas.includes('imagem_tentada')) db.exec('ALTER TABLE noticias ADD COLUMN imagem_tentada INTEGER DEFAULT 0');
  const colStatus = db.prepare('PRAGMA table_info(fontes_status)').all().map((c) => c.name);
  if (!colStatus.includes('vazias_seguidas')) db.exec('ALTER TABLE fontes_status ADD COLUMN vazias_seguidas INTEGER DEFAULT 0');

  const st = {
    porId: db.prepare('SELECT id, via_gnews FROM noticias WHERE id = ?'),
    porTitulo: db.prepare('SELECT id, via_gnews, fonte_id, fonte_nome FROM noticias WHERE titulo_chave = ?'),
    inserir: db.prepare(`INSERT INTO noticias (id,url,titulo,titulo_chave,resumo,imagem,fonte_id,fonte_nome,via_gnews,publicado_em,coletado_em,regioes,bairros,assuntos,pauta,agenda,agenda_temas,geral,imagem_tentada)
      VALUES (@id,@url,@titulo,@titulo_chave,@resumo,@imagem,@fonte_id,@fonte_nome,@via_gnews,@publicado_em,@coletado_em,@regioes,@bairros,@assuntos,@pauta,@agenda,@agenda_temas,@geral,@imagem_tentada)`),
    semImagem: db.prepare("SELECT id, url FROM noticias WHERE (imagem IS NULL OR imagem = '') AND imagem_tentada = 0 AND via_gnews = 0 AND publicado_em >= ? ORDER BY publicado_em DESC LIMIT ?"),
    salvarImagem: db.prepare('UPDATE noticias SET imagem = ?, imagem_tentada = 1 WHERE id = ?'),
    apagar: db.prepare('DELETE FROM noticias WHERE id = ?'),
    recentes: db.prepare('SELECT * FROM noticias WHERE publicado_em >= ? ORDER BY publicado_em DESC LIMIT ?'),
    limpar: db.prepare('DELETE FROM noticias WHERE publicado_em < ?'),
    contar: db.prepare('SELECT COUNT(*) AS n FROM noticias'),
    statusTodos: db.prepare('SELECT * FROM fontes_status ORDER BY nome'),
    statusUm: db.prepare('SELECT * FROM fontes_status WHERE fonte_id = ?'),
    statusUpsert: db.prepare(`INSERT INTO fontes_status (fonte_id,nome,tipo,ultimo_ok,ultimo_erro,erro,falhas_seguidas,total_itens,itens_ultima,novos_ultima,ultima_coleta,vazias_seguidas)
      VALUES (@fonte_id,@nome,@tipo,@ultimo_ok,@ultimo_erro,@erro,@falhas_seguidas,@total_itens,@itens_ultima,@novos_ultima,@ultima_coleta,@vazias_seguidas)
      ON CONFLICT(fonte_id) DO UPDATE SET nome=excluded.nome, tipo=excluded.tipo, ultimo_ok=excluded.ultimo_ok, ultimo_erro=excluded.ultimo_erro, erro=excluded.erro,
      falhas_seguidas=excluded.falhas_seguidas, total_itens=excluded.total_itens, itens_ultima=excluded.itens_ultima, novos_ultima=excluded.novos_ultima, ultima_coleta=excluded.ultima_coleta,
      vazias_seguidas=excluded.vazias_seguidas`),
    metaTodos: db.prepare('SELECT chave, valor FROM meta'),
    gnewsPendentes: db.prepare('SELECT id, url, titulo_chave FROM noticias WHERE via_gnews = 1 ORDER BY publicado_em DESC LIMIT ?'),
    atualizarUrl: db.prepare('UPDATE noticias SET url = ?, via_gnews = 0 WHERE id = ?'),
    metaGet: db.prepare('SELECT valor FROM meta WHERE chave = ?'),
    metaSet: db.prepare('INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor'),
  };

  const api = {
    raw: db,
    /** Já existe esta notícia (mesma URL, ou mesmo título no mesmo veículo)? */
    jaConhecida(n) {
      return !!(st.porId.get(n.id) || st.porTitulo.all(n.titulo_chave).some((e) => mesmoVeiculo(e.fonte_nome, n.fonte_nome)));
    },
    /**
     * Insere com deduplicação: mesma URL, ou mesmo título no mesmo veículo, é a mesma notícia.
     * O mesmo título em veículos diferentes é guardado (o app agrupa as versões num cartão só).
     * @returns {'nova'|'duplicada'|'substituiu'}
     */
    inserirNoticia(n) {
      if (st.porId.get(n.id)) return 'duplicada';
      const iguais = st.porTitulo.all(n.titulo_chave);
      for (const e of iguais) {
        const veiculo = mesmoVeiculo(e.fonte_nome, n.fonte_nome);
        // Preferimos o link direto do portal ao redirecionamento do Google Notícias.
        if (e.via_gnews && !n.via_gnews && (veiculo || !e.fonte_nome)) {
          st.apagar.run(e.id);
          st.inserir.run({ imagem_tentada: 0, ...n });
          return 'substituiu';
        }
        if (veiculo) return 'duplicada';
      }
      st.inserir.run({ imagem_tentada: 0, ...n });
      return 'nova';
    },
    /** Notícias recentes sem imagem que ainda não tentamos completar. */
    semImagem(desdeIso, limite = 60) {
      return st.semImagem.all(desdeIso, limite);
    },
    salvarImagem(id, imagem) {
      st.salvarImagem.run(imagem || '', id);
    },
    metaTodos() {
      return Object.fromEntries(st.metaTodos.all().map((r) => [r.chave, r.valor]));
    },
    /** Notícias ainda com link do Google Notícias, das mais novas para as mais antigas. */
    gnewsPendentes(limite = 80) {
      return st.gnewsPendentes.all(limite);
    },
    /** Troca o link do Google pela URL direta; se já existir a mesma URL direta, remove a duplicata. */
    resolverUrl(id, urlDireta, idDireto) {
      if (idDireto !== id && st.porId.get(idDireto)) { st.apagar.run(id); return 'duplicada'; }
      st.atualizarUrl.run(urlDireta, id);
      return 'atualizada';
    },
    recentes(desdeIso, limite = 5000) {
      return st.recentes.all(desdeIso, limite).map(desserializar);
    },
    limparAntigas(antesIso) {
      return st.limpar.run(antesIso).changes;
    },
    total() {
      return st.contar.get().n;
    },
    statusFontes() {
      return st.statusTodos.all();
    },
    statusFonte(id) {
      return st.statusUm.get(id) || null;
    },
    salvarStatus(s) {
      st.statusUpsert.run(s);
    },
    meta(chave, valor) {
      if (valor === undefined) {
        const r = st.metaGet.get(chave);
        return r ? r.valor : null;
      }
      st.metaSet.run(chave, String(valor));
      return valor;
    },
    transacao(fn) {
      db.exec('BEGIN');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    fechar() {
      db.close();
    },
  };
  return api;
}

/** "ND Mais" e "ND+", "g1" e "g1 Santa Catarina": o mesmo veículo escrito de jeitos diferentes. */
function mesmoVeiculo(a, b) {
  const x = String(a || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const y = String(b || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x)));
}

function desserializar(linha) {
  return {
    ...linha,
    regioes: JSON.parse(linha.regioes || '[]'),
    bairros: JSON.parse(linha.bairros || '[]'),
    assuntos: JSON.parse(linha.assuntos || '[]'),
    pauta: !!linha.pauta,
    agenda: linha.agenda || '',
    agenda_temas: JSON.parse(linha.agenda_temas || '[]'),
    geral: !!linha.geral,
    via_gnews: !!linha.via_gnews,
    imagem_tentada: !!linha.imagem_tentada,
  };
}

module.exports = { abrir, mesmoVeiculo };
