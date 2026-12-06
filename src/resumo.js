'use strict';
/**
 * Resumo do dia: as notícias mais importantes das últimas 24 horas, no geral e por região.
 * "Importante" aqui é o que mais veículos noticiaram (grupos grandes), com peso extra para pautas da comunidade
 * e para notícias com bairro identificado.
 */

const HORAS = 24;

function pontuar(versoes) {
  const fontes = new Set(versoes.map((n) => (n.fonte || '').toLowerCase())).size;
  const n = versoes[0];
  let p = fontes * 3;
  if (versoes.some((v) => v.pauta)) p += 2;
  if (versoes.some((v) => (v.bairros || []).length)) p += 1;
  if (versoes.some((v) => v.imagem)) p += 0.5;
  // desempate pela mais recente
  p += (new Date(n.publicado_em).getTime() || 0) / 1e15;
  return p;
}

/**
 * @param {Array} noticias  notícias exportadas (com `grupo`)
 * @param {object} cfg      resumo de bairros.json ({ regioes: [{id,nome,bairros:[{id,nome}]}] })
 */
function montarResumo(noticias, cfg, agora = Date.now()) {
  const desde = agora - HORAS * 3600e3;
  const recentes = noticias.filter((n) => new Date(n.publicado_em).getTime() >= desde);
  const grupos = new Map();
  for (const n of recentes) {
    const k = n.grupo || n.id;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(n);
  }
  const itens = [...grupos.values()].map((versoes) => {
    versoes.sort((a, b) => (a.publicado_em || '').localeCompare(b.publicado_em || ''));
    // a versão principal: a que tem resumo e imagem, de preferência link direto
    const principal = [...versoes].sort((a, b) => (!!b.imagem - !!a.imagem) || (!!b.resumo - !!a.resumo) || (!!a.via_gnews - !!b.via_gnews))[0];
    const uniao = (campo) => [...new Set(versoes.flatMap((v) => v[campo] || []))];
    return {
      id: principal.id, grupo: principal.grupo || '', titulo: principal.titulo, url: principal.url, fonte: principal.fonte,
      imagem: principal.imagem || '', publicado_em: versoes[0].publicado_em,
      regioes: uniao('regioes'), bairros: uniao('bairros'), assuntos: uniao('assuntos'), pauta: versoes.some((v) => v.pauta),
      veiculos: [...new Set(versoes.map((v) => v.fonte).filter(Boolean))],
      pontos: pontuar(versoes),
    };
  }).sort((a, b) => b.pontos - a.pontos);

  const destaques = itens.slice(0, 8);
  const jaNosDestaques = new Set(destaques.map((x) => x.id));
  const regioes = (cfg.regioes || []).map((r) => ({
    id: r.id, nome: r.nome, cor: r.cor,
    itens: itens.filter((x) => x.regioes.includes(r.id) && !jaNosDestaques.has(x.id)).slice(0, 5),
    total: itens.filter((x) => x.regioes.includes(r.id)).length,
  }));
  return {
    gerado_em: new Date(agora).toISOString(),
    horas: HORAS,
    total: itens.length,
    destaques,
    regioes,
  };
}

/** Texto pronto para colar no WhatsApp/Telegram. `html` usa <b> e links do Telegram. */
function textoResumo(resumo, cfg, { html = false, limitePorRegiao = 3 } = {}) {
  const nomesBairro = new Map();
  for (const r of cfg.regioes || []) for (const b of r.bairros || []) nomesBairro.set(b.id, b.nome);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const negrito = (s) => (html ? `<b>${esc(s)}</b>` : `*${s}*`);
  const data = new Date(resumo.gerado_em).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });
  const linha = (x) => {
    const onde = x.bairros.map((b) => nomesBairro.get(b)).filter(Boolean).slice(0, 2).join(', ');
    const mais = x.veiculos.length > 1 ? ` (+${x.veiculos.length - 1} veículos)` : '';
    const titulo = html ? `<a href="${esc(x.url)}">${esc(x.titulo)}</a>` : x.titulo;
    return `• ${titulo}${onde ? ` — ${html ? esc(onde) : onde}` : ''}${html ? esc(mais) : mais}${html ? '' : `\n  ${x.url}`}`;
  };
  const partes = [`📰 ${negrito(`Resumo do dia em Floripa · ${data}`)}`, ''];
  if (resumo.destaques.length) {
    partes.push(negrito('🔥 Destaques'));
    for (const x of resumo.destaques.slice(0, 5)) partes.push(linha(x));
    partes.push('');
  }
  for (const r of resumo.regioes) {
    if (!r.itens.length) continue;
    partes.push(negrito(`📍 ${r.nome}`));
    for (const x of r.itens.slice(0, limitePorRegiao)) partes.push(linha(x));
    partes.push('');
  }
  if (!resumo.total) partes.push('Nenhuma notícia nas últimas 24 horas.');
  return partes.join('\n').trim();
}

module.exports = { montarResumo, textoResumo };
