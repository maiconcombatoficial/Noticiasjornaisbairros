/* Regras puras do mapa de problemas: usadas pelo navegador (window.Mapa) e pelo servidor/testes (require). */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Mapa = fabrica();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const CATEGORIAS = [
    { id: 'buraco', nome: 'Buraco na via', emoji: '🕳️' },
    { id: 'mato', nome: 'Mato alto', emoji: '🌿' },
    { id: 'lixo', nome: 'Lixo ou entulho', emoji: '🗑️' },
    { id: 'alagamento', nome: 'Alagamento', emoji: '🌊' },
    { id: 'esgoto', nome: 'Esgoto ou vazamento', emoji: '🚰' },
    { id: 'bueiro', nome: 'Bueiro aberto ou entupido', emoji: '⚠️' },
    { id: 'calcada', nome: 'Calçada danificada', emoji: '🚶' },
    { id: 'iluminacao', nome: 'Iluminação pública', emoji: '💡' },
    { id: 'sinalizacao', nome: 'Sinalização', emoji: '🚧' },
    { id: 'arvore', nome: 'Árvore ou galho', emoji: '🌳' },
    { id: 'fiacao', nome: 'Fiação ou poste', emoji: '🔌' },
    { id: 'veiculo', nome: 'Veículo abandonado', emoji: '🚗' },
    { id: 'vandalismo', nome: 'Vandalismo ou abandono', emoji: '🏚️' },
    { id: 'outro', nome: 'Outro problema', emoji: '📍' },
  ];
  const GRAVIDADES = [{ id: 'alta', nome: 'Alta' }, { id: 'media', nome: 'Média' }, { id: 'baixa', nome: 'Baixa' }];
  const STATUS = [{ id: 'aberta', nome: 'Aberta' }, { id: 'andamento', nome: 'Em andamento' }, { id: 'resolvida', nome: 'Resolvida' }];
  const achar = (lista, id) => lista.find((x) => x.id === id);
  const categoria = (id) => achar(CATEGORIAS, id) || CATEGORIAS[CATEGORIAS.length - 1];
  const nomeStatus = (id) => (achar(STATUS, id) || STATUS[0]).nome;
  const nomeGravidade = (id) => (achar(GRAVIDADES, id) || GRAVIDADES[1]).nome;

  /** Distância em metros entre dois pontos {lat, lng}. */
  function distancia(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad; const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** Registros não resolvidos da mesma categoria a até `raio` metros, do mais perto ao mais longe. */
  function proximas(lista, novo, raio = 40) {
    return lista
      .filter((o) => o.id !== novo.id && o.categoria === novo.categoria && o.status !== 'resolvida')
      .map((o) => ({ o, d: distancia(o, novo) })).filter((x) => x.d <= raio).sort((a, b) => a.d - b.d);
  }
  const RISCO = { buraco: 20, alagamento: 20, fiacao: 20, bueiro: 20, arvore: 20, sinalizacao: 20, esgoto: 12, calcada: 12, iluminacao: 12 };
  /** Nota de 0 a 100 para decidir o que atacar primeiro, com os motivos por extenso. Resolvida = 0. */
  function prioridade(o, lista, agora = Date.now()) {
    if (o.status === 'resolvida') return { nota: 0, motivos: ['já resolvida'] };
    const motivos = [`gravidade ${nomeGravidade(o.gravidade).toLowerCase()}`];
    let nota = { alta: 50, media: 30, baixa: 10 }[o.gravidade] || 30;
    const risco = RISCO[o.categoria] || 5; nota += risco;
    if (risco === 20) motivos.push('pode causar acidente');
    const dias = Math.max(0, Math.floor((agora - new Date(o.criada_em)) / 864e5));
    nota += Math.min(15, Math.floor(dias / 4));
    if (dias >= 4) motivos.push(`aberta há ${dias} dias`);
    const vizinhas = lista.filter((x) => x.id !== o.id && x.categoria === o.categoria && distancia(x, o) <= 40).length;
    nota += Math.min(15, vizinhas * 5);
    if (vizinhas) motivos.push(`${vizinhas} outro(s) registro(s) igual(is) a até 40 m`);
    return { nota: Math.min(100, nota), motivos };
  }
  /** Rota no Google Maps: as `max` ocorrências mais urgentes, visitadas sempre indo à mais próxima. */
  function rotaDoDia(lista, max = 8) {
    const resta = lista.filter((o) => o.status !== 'resolvida').map((o) => ({ o, n: prioridade(o, lista).nota })).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.o);
    if (!resta.length) return null;
    const ordem = [resta.shift()];
    while (resta.length) {
      const u = ordem[ordem.length - 1];
      resta.sort((a, b) => distancia(u, a) - distancia(u, b)); ordem.push(resta.shift());
    }
    const pt = (o) => `${o.lat.toFixed(6)},${o.lng.toFixed(6)}`;
    const q = new URLSearchParams({ api: '1', travelmode: 'driving', destination: pt(ordem[ordem.length - 1]) });
    if (ordem.length > 1) q.set('waypoints', ordem.slice(0, -1).map(pt).join('|'));
    return { ordem, link: `https://www.google.com/maps/dir/?${q}` };
  }
  const coordOk = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  const linkMapa = (o) => `https://www.google.com/maps?q=${o.lat.toFixed(6)},${o.lng.toFixed(6)}`;

  function texto(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max); }
  /** Confere e limpa um registro vindo de fora (rede ou arquivo). Lança Error com mensagem legível. */
  function validar(e) {
    if (!e || typeof e !== 'object') throw new Error('registro inválido');
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(e.id || '')) throw new Error('identificador inválido');
    if (!achar(CATEGORIAS, e.categoria)) throw new Error('categoria inválida');
    if (!coordOk(e.lat, e.lng)) throw new Error('coordenadas inválidas');
    const quando = new Date(e.criada_em);
    const agora = Date.now();
    const valida = !Number.isNaN(quando.getTime()) && quando.getTime() <= agora + 3600e3;
    return {
      id: e.id, categoria: e.categoria, lat: e.lat, lng: e.lng,
      gravidade: achar(GRAVIDADES, e.gravidade) ? e.gravidade : 'media',
      status: achar(STATUS, e.status) ? e.status : 'aberta',
      descricao: texto(e.descricao, 1000), endereco: texto(e.endereco, 200), bairro: texto(e.bairro, 80),
      precisao: Number.isFinite(e.precisao) && e.precisao >= 0 ? Math.round(e.precisao) : null,
      criada_em: (valida ? quando : new Date(agora)).toISOString(),
    };
  }

  function csv(lista) {
    const cel = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // evita fórmula ao abrir na planilha
      return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const cab = ['id', 'data', 'categoria', 'gravidade', 'situacao', 'bairro', 'endereco', 'descricao', 'latitude', 'longitude', 'precisao_m', 'mapa', 'prioridade'];
    const linhas = lista.map((o) => [o.id, o.criada_em, categoria(o.categoria).nome, nomeGravidade(o.gravidade), nomeStatus(o.status), o.bairro, o.endereco,
      o.descricao, o.lat, o.lng, o.precisao, linkMapa(o), prioridade(o, lista).nota]);
    return `\ufeff${[cab, ...linhas].map((l) => l.map(cel).join(';')).join('\r\n')}\r\n`;
  }
  function geojson(lista) {
    return { type: 'FeatureCollection', features: lista.map((o) => ({
      type: 'Feature', id: o.id, geometry: { type: 'Point', coordinates: [o.lng, o.lat] },
      properties: { categoria: o.categoria, gravidade: o.gravidade, situacao: o.status, bairro: o.bairro, endereco: o.endereco, descricao: o.descricao, data: o.criada_em, precisao_m: o.precisao },
    })) };
  }
  function textoCompartilhar(o) {
    const c = categoria(o.categoria);
    return [`${c.emoji} *${c.nome}*${o.bairro ? ` — ${o.bairro}` : ''}`, o.descricao, o.endereco && `📌 ${o.endereco}`,
      `Gravidade: ${nomeGravidade(o.gravidade)} · Situação: ${nomeStatus(o.status)}`,
      `Registrado em ${new Date(o.criada_em).toLocaleDateString('pt-BR')}`, `🗺️ ${linkMapa(o)}`].filter(Boolean).join('\n');
  }
  return { CATEGORIAS, GRAVIDADES, STATUS, categoria, nomeStatus, nomeGravidade, distancia, proximas, prioridade, rotaDoDia, coordOk, linkMapa, validar, csv, geojson, textoCompartilhar };
});
