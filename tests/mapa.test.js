'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const L = require('../web/mapa/logica');
const { criarMapa } = require('../src/mapa');
const { criarAnalise } = require('../src/analise');

const FOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]).toString('base64');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const reg = (n, extra = {}) => ({ id: id(n), categoria: 'buraco', gravidade: 'alta', lat: -27.6, lng: -48.5, criada_em: '2026-01-02T10:00:00Z', ...extra });

async function subir(t, opcoes = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mapa-'));
  const mapa = criarMapa({ pasta, token: 'segredo', ...opcoes });
  const s = http.createServer((q, r) => mapa.tratar(q, r, q.url));
  await new Promise((ok) => s.listen(0, ok));
  t.after(() => { s.close(); s.closeAllConnections(); mapa.fechar(); fs.rmSync(pasta, { recursive: true }); });
  return (caminho, method = 'GET', corpo, cookie) => fetch(`http://127.0.0.1:${s.address().port}/api/mapa${caminho}`, {
    method, headers: { ...(corpo && { 'content-type': 'application/json' }), ...(cookie && { cookie }) }, body: corpo && JSON.stringify(corpo) });
}
const entrar = async (p) => (await p('/entrar', 'POST', { codigo: 'segredo' })).headers.get('set-cookie').split(';')[0];

test('distância e registros próximos', () => {
  assert.ok(Math.abs(L.distancia({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111195) < 10);
  const lista = [reg(1), reg(2, { lat: -27.7 }), reg(3, { categoria: 'lixo' }), reg(4, { status: 'resolvida' })];
  assert.deepEqual(L.proximas(lista, reg(9)).map((x) => x.o.id), [id(1)]);
});
test('CSV protege contra fórmulas e GeoJSON usa longitude primeiro', () => {
  const o = L.validar(reg(1, { descricao: '=1+1;"x"' }));
  assert.match(L.csv([o]), /"'=1\+1;""x"""/);
  assert.match(L.csv([o]), /;-27\.6;-48\.5;/);
  assert.deepEqual(L.geojson([o]).features[0].geometry.coordinates, [-48.5, -27.6]);
});
test('validação recusa coordenadas, categoria e id ruins', () => {
  for (const x of [{ lat: 91 }, { lat: '1' }, { lat: 0, lng: 0 }, { categoria: 'x' }, { id: '../../etc' }]) assert.throws(() => L.validar(reg(1, x)));
});
test('envio público fica oculto até a equipe aprovar', async (t) => {
  const p = await subir(t);
  assert.equal((await p('/ocorrencias', 'POST', { ...reg(1, { status: 'resolvida', publicada: true }), foto: FOTO })).status, 201);
  assert.equal((await (await p('/ocorrencias')).json()).ocorrencias.length, 0);
  assert.equal((await p(`/fotos/${id(1)}.jpg`)).status, 404);
  assert.equal((await p(`/ocorrencias/${id(1)}`, 'PATCH', { publicada: true })).status, 403);
  assert.equal((await p(`/ocorrencias/${id(1)}`, 'DELETE')).status, 403);
  assert.equal((await p('/entrar', 'POST', { codigo: 'errado' })).status, 403);
  const c = await entrar(p);
  assert.equal((await (await p('/ocorrencias', 'GET', null, c)).json()).ocorrencias[0].status, 'aberta');
  assert.equal((await p(`/fotos/${id(1)}.jpg`, 'GET', null, c)).status, 200);
  assert.equal((await p(`/ocorrencias/${id(1)}`, 'PATCH', { status: 'xx' }, c)).status, 400);
  assert.equal((await p(`/ocorrencias/${id(1)}`, 'PATCH', { publicada: true, lat: 1 }, c)).status, 200);
  const pub = (await (await p('/ocorrencias')).json()).ocorrencias;
  assert.equal(pub.length, 1); assert.equal(pub[0].lat, -27.6);
  assert.equal((await p(`/fotos/${id(1)}.jpg`)).status, 200);
  assert.equal((await p(`/ocorrencias/${id(1)}`, 'DELETE', null, c)).status, 200);
  assert.equal((await p(`/fotos/${id(1)}.jpg`, 'GET', null, c)).status, 404);
});
test('reenvio não duplica nem altera; foto que não é JPEG e foto enorme são recusadas', async (t) => {
  const p = await subir(t); const c = await entrar(p);
  await p('/ocorrencias', 'POST', { ...reg(1), foto: FOTO }, c);
  const r = await (await p('/ocorrencias', 'POST', { ...reg(1, { descricao: 'outra' }), foto: FOTO })).json();
  assert.equal(r.repetida, true);
  const l = (await (await p('/ocorrencias')).json()).ocorrencias;
  assert.equal(l.length, 1); assert.equal(l[0].descricao, '');
  assert.equal((await p('/ocorrencias', 'POST', { ...reg(2), foto: Buffer.alloc(300).toString('base64') })).status, 400);
  const g = await p('/ocorrencias', 'POST', { ...reg(3), foto: 'A'.repeat(5e6) }).then((x) => x.status, () => 'cortada');
  assert.ok(g === 413 || g === 'cortada');
});
test('limites de tentativas', async (t) => {
  const p = await subir(t, { analisar: async () => ({ ok: 1 }), limiteIaDia: 1 });
  assert.equal((await p('/analisar', 'POST', { foto: FOTO })).status, 200);
  assert.equal((await p('/analisar', 'POST', { foto: FOTO })).status, 429);
  let u; for (let i = 0; i < 11; i++) u = await p('/entrar', 'POST', { codigo: 'x' });
  assert.equal(u.status, 429);
});
test('análise por IA: interpreta a resposta e rejeita recusa', async () => {
  assert.equal(criarAnalise({}), null);
  let pedido; let resposta;
  const cliente = { beta: { messages: { create: async (p) => { pedido = p; return resposta; } } } };
  const analisar = criarAnalise({ MODELO_IA: 'modelo-x' }, cliente);
  resposta = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ problema: true, categoria: 'mato', outros: ['mato', 'lixo'], gravidade: 'media', confianca: 'alta', descricao: 'x', dados_pessoais: false }) }] };
  assert.deepEqual((await analisar(Buffer.from('abc'))).outros, ['lixo']);
  assert.equal(pedido.messages[0].content[0].source.data, 'YWJj');
  resposta = { stop_reason: 'refusal', content: [] };
  await assert.rejects(analisar(Buffer.from('abc')), /refusal/);
});
test('prioridade explica o motivo e a rota começa pela mais urgente', () => {
  const agora = Date.parse('2026-01-22T10:00:00Z');
  const lista = [reg(1), reg(2, { categoria: 'vandalismo', gravidade: 'baixa', lat: -27.7 }), reg(3, { status: 'resolvida', lat: -27.8 }), reg(4, { lat: -27.6001 })];
  const p = L.prioridade(lista[0], lista, agora);
  assert.equal(p.nota, 80); assert.match(p.motivos.join(), /há 20 dias/);
  assert.equal(L.prioridade(lista[2], lista, agora).nota, 0);
  assert.deepEqual(L.rotaDoDia(lista).ordem.map((o) => o.id), [id(1), id(4), id(2)]);
  assert.equal(L.rotaDoDia([]), null);
});
test('foto do conserto: só a equipe, e marca como resolvida', async (t) => {
  const p = await subir(t); const c = await entrar(p);
  await p('/ocorrencias', 'POST', { ...reg(1), foto: FOTO }, c);
  assert.equal((await p(`/ocorrencias/${id(1)}/depois`, 'POST', { foto: FOTO })).status, 403);
  const r = await (await p(`/ocorrencias/${id(1)}/depois`, 'POST', { foto: FOTO }, c)).json();
  assert.equal(r.status, 'resolvida'); assert.equal(r.tem_depois, true);
  assert.equal((await p(`/fotos/${id(1)}-depois.jpg`)).status, 200);
});
