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
    const cab = ['id', 'data', 'categoria', 'gravidade', 'situacao', 'bairro', 'endereco', 'descricao', 'latitude', 'longitude', 'precisao_m', 'mapa'];
    const linhas = lista.map((o) => [o.id, o.criada_em, categoria(o.categoria).nome, nomeGravidade(o.gravidade), nomeStatus(o.status), o.bairro, o.endereco,
      o.descricao, o.lat, o.lng, o.precisao, linkMapa(o)]);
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
  return { CATEGORIAS, GRAVIDADES, STATUS, categoria, nomeStatus, nomeGravidade, distancia, proximas, coordOk, linkMapa, validar, csv, geojson, textoCompartilhar };
});
