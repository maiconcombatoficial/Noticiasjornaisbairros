'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { agrupar } = require('../src/agrupar');
const { naoEhMateria } = require('../src/util');
const { abrir, mesmoVeiculo } = require('../src/db');
const { extrairImagem } = require('../src/imagens');
const { montarResumo, textoResumo } = require('../src/resumo');
const { enviarTelegram, passaFiltro } = require('../src/telegram');
const { problemas } = require('../src/alertas');

const hora = (h) => new Date(Date.UTC(2026, 11, 6, h)).toISOString();

test('agrupa o mesmo fato em veículos diferentes e não junta assuntos diferentes', () => {
  const g = agrupar([
    { id: 'a', fonte: 'ND Mais', titulo: 'Ataque a tiros deixa três mortos e um ferido em Canasvieiras', publicado_em: hora(10) },
    { id: 'b', fonte: 'g1 SC', titulo: 'Ataque a tiros em Canasvieiras deixa três mortos e um ferido; dois presos', publicado_em: hora(12) },
    { id: 'c', fonte: 'NSC Total', titulo: 'Três mortos e um ferido em ataque a tiros em Canasvieiras', publicado_em: hora(13) },
    { id: 'd', fonte: 'SCC10', titulo: 'Prefeitura lança edital do estacionamento rotativo', publicado_em: hora(13) },
    { id: 'e', fonte: 'Imagem da Ilha', titulo: 'Florianópolis, 6 de dezembro de 2026', publicado_em: hora(9) },
    { id: 'f', fonte: 'Outro', titulo: 'Florianópolis, 6 de dezembro de 2026', publicado_em: hora(9) },
  ]);
  assert.equal(g.get('a'), 'a');
  assert.equal(g.get('b'), 'a');
  assert.equal(g.get('c'), 'a');
  assert.equal(g.has('d'), false);
  assert.equal(g.has('e'), false, 'títulos curtos demais não agrupam');
});

test('não agrupa notícias parecidas com mais de 36 h de diferença', () => {
  const g = agrupar([
    { id: 'a', fonte: 'X', titulo: 'Obras da SC-401 terão pausa durante o verão em Florianópolis', publicado_em: hora(0) },
    { id: 'b', fonte: 'Y', titulo: 'Obras da SC-401 terão pausa durante o verão', publicado_em: new Date(Date.UTC(2026, 11, 8, 13)).toISOString() },
  ]);
  assert.equal(g.size, 0);
});

test('páginas de etiqueta/categoria não são matérias', () => {
  assert.equal(naoEhMateria('https://agorafloripa.com.br/tag/premiacao', 'Tag: premiação'), true);
  assert.equal(naoEhMateria('https://news.google.com/rss/articles/x', 'Tag: NASCAR Brasil'), true);
  assert.equal(naoEhMateria('https://x.com.br/categoria/esportes', 'Esportes'), true);
  assert.equal(naoEhMateria('https://x.com.br/2026/12/tag-de-carro-e-roubada', 'Tag de carro é roubada'), false);
});

test('mesmo título em veículos diferentes fica guardado (para agrupar); no mesmo veículo é duplicata', () => {
  const db = abrir(':memory:');
  const base = { resumo: '', imagem: '', fonte_id: 'f', via_gnews: 0, publicado_em: hora(10), coletado_em: hora(10), regioes: '[]', bairros: '[]', assuntos: '[]', pauta: 0, agenda: '', agenda_temas: '[]', geral: 1, titulo: 'Prefeitura abre inscrições', titulo_chave: 'prefeitura abre inscricoes' };
  assert.equal(db.inserirNoticia({ ...base, id: '1', url: 'https://a.com/1', fonte_nome: 'ND Mais' }), 'nova');
  assert.equal(db.inserirNoticia({ ...base, id: '2', url: 'https://b.com/1', fonte_nome: 'NSC Total' }), 'nova');
  assert.equal(db.inserirNoticia({ ...base, id: '3', url: 'https://a.com/outra', fonte_nome: 'ND+' }), 'duplicada');
  // link do Google do mesmo veículo é trocado pelo link direto
  assert.equal(db.inserirNoticia({ ...base, titulo_chave: 'x y z', id: '4', url: 'https://news.google.com/a', fonte_nome: 'SCC10', via_gnews: 1 }), 'nova');
  assert.equal(db.inserirNoticia({ ...base, titulo_chave: 'x y z', id: '5', url: 'https://scc10.com.br/a', fonte_nome: 'SCC10' }), 'substituiu');
  assert.equal(db.total(), 3);
  assert.equal(mesmoVeiculo('g1 Santa Catarina', 'g1'), true);
  assert.equal(mesmoVeiculo('OCP News', 'NSC Total'), false);
  db.fechar();
});

test('extrai a imagem de destaque (og:image) e ignora logotipos', () => {
  assert.equal(extrairImagem('<head><meta property="og:image" content="/fotos/a.jpg"></head>', 'https://x.com/n/1'), 'https://x.com/fotos/a.jpg');
  assert.equal(extrairImagem('<meta name="twitter:image" content="http://cdn.x.com/b.webp">', 'https://x.com'), 'https://cdn.x.com/b.webp');
  assert.equal(extrairImagem('<meta property="og:image" content="https://x.com/logo-site.png">', 'https://x.com'), '');
  assert.equal(extrairImagem('<p>sem meta</p>', 'https://x.com'), '');
});

const cfg = { regioes: [{ id: 'norte', nome: 'Norte da Ilha', cor: '#000', bairros: [{ id: 'canasvieiras', nome: 'Canasvieiras' }] }] };
const agora = Date.UTC(2026, 11, 6, 14);
const noticias = [
  { id: 'a', grupo: 'a', fonte: 'ND Mais', titulo: 'Ataque em Canasvieiras', url: 'https://a', publicado_em: hora(10), coletado_em: hora(13), regioes: ['norte'], bairros: ['canasvieiras'], assuntos: ['seguranca'] },
  { id: 'b', grupo: 'a', fonte: 'g1', titulo: 'Ataque em Canasvieiras deixa mortos', url: 'https://b', publicado_em: hora(11), coletado_em: hora(13), regioes: ['norte'], bairros: ['canasvieiras'], assuntos: ['seguranca'] },
  { id: 'c', fonte: 'SCC10', titulo: 'Feira de adoção no Centro', url: 'https://c', publicado_em: hora(12), coletado_em: hora(13), regioes: [], bairros: [], assuntos: ['cultura'] },
];

test('resumo do dia põe no topo o que mais veículos noticiaram', () => {
  const r = montarResumo(noticias, cfg, agora);
  assert.equal(r.total, 2);
  assert.deepEqual(r.destaques[0].veiculos.sort(), ['ND Mais', 'g1'].sort());
  const txt = textoResumo(r, cfg);
  assert.match(txt, /Resumo do dia em Floripa/);
  assert.match(txt, /\+1 veículos/);
});

test('telegram: filtra por canal, manda cada fato uma vez e não despeja o acumulado na primeira vez', async () => {
  assert.equal(passaFiltro(noticias[0], { bairros: ['canasvieiras'] }), true);
  assert.equal(passaFiltro(noticias[2], { bairros: ['canasvieiras'] }), false);
  const estado = new Map();
  const meta = (k, v) => { if (v === undefined) return estado.has(k) ? estado.get(k) : null; estado.set(k, String(v)); return v; };
  const enviadas = [];
  const p = { noticias, cfgBairros: cfg, meta, token: 't', enviar: async (c) => enviadas.push(c), log: () => {}, cfgTelegram: { canais: [{ chat: '@x', ativo: true, filtro: {} }] } };
  await enviarTelegram({ ...p, agora });
  assert.equal(enviadas.length, 0, 'primeira vez só marca o início');
  estado.set('tg:@x:desde', hora(12));
  await enviarTelegram({ ...p, agora });
  assert.equal(enviadas.length, 2, 'grupo a (2 versões) vira 1 mensagem + notícia c');
  assert.match(enviadas[0].text, /Também noticiado por/);
  estado.set('tg:@x:desde', hora(12));
  await enviarTelegram({ ...p, agora });
  assert.equal(enviadas.length, 2, 'não repete');
});

test('alerta só para fonte fixa falhando ou vazia há várias coletas', () => {
  const r = problemas({ fontes: [
    { fonte_id: 'a', falhas_seguidas: 6 }, { fonte_id: 'b', falhas_seguidas: 2 }, { fonte_id: 'c', vazias_seguidas: 12 },
    { fonte_id: 'gnews-bairro-x', falhas_seguidas: 20 },
  ] });
  assert.deepEqual(r.map((f) => f.fonte_id), ['a', 'c']);
});
