/* Mapa de problemas da cidade. Cada registro é guardado primeiro no aparelho (IndexedDB); se houver servidor, é enviado depois. */
(() => {
  'use strict';
  const M = window.Mapa;
  const CENTRO = [-27.595, -48.52]; // Florianópolis; mude aqui para outra cidade
  const API = '../api/mapa';
  const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const CREDITO = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const LADO_MAX = 1600;

  const $ = (s) => document.querySelector(s);
  function criar(tag, props = {}, ...filhos) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...filhos.filter((f) => f != null && f !== false));
    return e;
  }
  const estado = { servidor: false, ia: false, equipe: false, locais: [], remotos: [], ronda: [], tela: 'mapa', bairros: [] };

  // ---------- armazenamento no aparelho ----------
  const banco = new Promise((ok, falha) => {
    const p = indexedDB.open('mapa-problemas', 1);
    p.onupgradeneeded = () => { for (const n of ['ocorrencias', 'ronda']) p.result.createObjectStore(n, { keyPath: 'id' }); };
    p.onsuccess = () => ok(p.result); p.onerror = () => falha(p.error);
  });
  async function bd(modo, fn, nome = 'ocorrencias') {
    const t = (await banco).transaction(nome, modo);
    const r = fn(t.objectStore(nome));
    return new Promise((ok, falha) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => falha(t.error || new Error('sem espaço no aparelho')); });
  }
  const gravar = (o) => bd('readwrite', (s) => s.put(o));
  const remover = (id) => bd('readwrite', (s) => s.delete(id));
  const lerLocais = () => bd('readonly', (s) => s.getAll());

  // ---------- servidor (opcional) ----------
  async function api(caminho, metodo = 'GET', corpo) {
    const r = await fetch(API + caminho, { method: metodo, cache: 'no-store', ...(corpo ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) } : {}) });
    const j = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
    if (!r.ok || !j) throw Object.assign(new Error((j && j.erro) || 'servidor indisponível'), { codigo: r.status });
    return j;
  }
  const emBase64 = (blob) => new Promise((ok, falha) => {
    const l = new FileReader(); l.onload = () => ok(l.result.split(',')[1]); l.onerror = () => falha(l.error); l.readAsDataURL(blob);
  });
  async function conectar() {
    try {
      const c = await api('/config');
      Object.assign(estado, { servidor: c.servidor === true, ia: !!c.ia, equipe: !!c.equipe });
      if (estado.servidor) localStorage.setItem('mapa-servidor', '1');
    } catch (e) {
      Object.assign(estado, { servidor: false, ia: false, equipe: false });
      if (e.codigo === 404 || e.codigo === 200) localStorage.removeItem('mapa-servidor'); // hospedagem sem servidor, e não só queda de rede
    }
  }
  const temServidor = () => estado.servidor || localStorage.getItem('mapa-servidor') === '1';
  let enviando = false;
  async function sincronizar() {
    if (!estado.servidor || enviando) return;
    enviando = true;
    try {
      for (const o of estado.locais.filter((x) => !x.enviada)) {
        try {
          const { foto, depois, enviada, erro, ...dados } = o;
          const r = await api('/ocorrencias', 'POST', { ...dados, foto: await emBase64(foto) });
          if (depois && estado.equipe) await api(`/ocorrencias/${o.id}/depois`, 'POST', { foto: await emBase64(depois) });
          o.enviada = true; o.publicada = !!r.publicada; delete o.erro;
        } catch (e) {
          if (![400, 413].includes(e.codigo)) { avisar(`Envio adiado: ${e.message}`); break; } // tenta de novo depois
          o.erro = e.message;
        }
        await gravar(o);
      }
      estado.remotos = (await api('/ocorrencias')).ocorrencias;
    } catch (e) { avisar(`Não atualizei o mapa: ${e.message}`); } finally { enviando = false; }
  }

  // ---------- lista combinada ----------
  function todas() {
    const ids = new Set(estado.remotos.map((o) => o.id));
    return [...estado.remotos.map((o) => ({ ...o, remota: true })), ...estado.locais.filter((o) => !ids.has(o.id))]
      .sort((a, b) => b.criada_em.localeCompare(a.criada_em));
  }
  function filtradas() {
    const [c, s, b] = ['#f-categoria', '#f-status', '#f-bairro'].map((x) => $(x).value);
    return todas().filter((o) => (!c || o.categoria === c) && (!b || o.bairro === b)
      && (!s || (s === 'pendentes' ? o.status !== 'resolvida' : s === 'revisar' ? o.remota && !o.publicada : o.status === s)));
  }
  const urls = new Map();
  const temDepois = (o) => (o.remota ? o.tem_depois : !!o.depois);
  function urlFoto(o, depois = false) {
    if (o.remota) return `${API}/fotos/${o.id}${depois ? '-depois' : ''}.jpg${depois ? `?v=${encodeURIComponent(o.atualizada_em)}` : ''}`;
    const blob = depois ? o.depois : o.foto;
    if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
    return urls.get(blob);
  }
  function situacaoEnvio(o) {
    if (o.remota) return o.publicada ? '' : 'Aguardando revisão';
    if (o.erro) return `Não enviado: ${o.erro}`;
    if (!temServidor()) return '';
    return o.enviada ? 'Enviado, aguardando a equipe' : 'Aguardando envio';
  }
  const data = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  function selos(o) {
    const s = [criar('span', { className: `selo s-${o.gravidade}`, textContent: `Gravidade ${M.nomeGravidade(o.gravidade).toLowerCase()}` }),
      criar('span', { className: `selo ${o.status === 'resolvida' ? 's-resolvida' : 's-neutro'}`, textContent: M.nomeStatus(o.status) })];
    if (o.status !== 'resolvida') s.unshift(criar('span', { className: 'selo s-neutro', textContent: `Prioridade ${M.prioridade(o, todas()).nota}` }));
    const envio = situacaoEnvio(o);
    if (envio) s.push(criar('span', { className: 'selo s-media', textContent: envio }));
    return s;
  }

  // ---------- mapa ----------
  const mapa = L.map('mapa', { zoomControl: false }).setView(CENTRO, 11);
  L.tileLayer(TILES, { maxZoom: 19, attribution: CREDITO }).addTo(mapa);
  const grupo = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 44,
    iconCreateFunction: (g) => L.divIcon({ className: '', iconSize: [42, 42], html: `<div class="grupo">${g.getChildCount()}</div>` }) }).addTo(mapa);
  let marcadorEu = null;

  function desenhar() {
    const lista = filtradas();
    grupo.clearLayers();
    grupo.addLayers(lista.map((o) => {
      const c = M.categoria(o.categoria);
      const cor = o.status === 'resolvida' ? 'resolvida' : o.gravidade;
      return L.marker([o.lat, o.lng], { title: `${c.nome}${o.bairro ? `, ${o.bairro}` : ''}`, alt: c.nome,
        icon: L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 42],
          html: `<div class="pino c-${cor} ${situacaoEnvio(o) ? 'pendente' : ''}"><span>${c.emoji}</span></div>` }) }).on('click', () => abrirDetalhe(o.id));
    }));
    const total = todas();
    const emOrdem = estado.ordem === 'data' ? lista : lista.map((o) => [o, M.prioridade(o, total).nota]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    const ordenar = criar('select', { ariaLabel: 'Ordem da lista', onchange: () => { estado.ordem = ordenar.value; desenhar(); } }, new Option('Mais urgentes primeiro', 'prioridade'), new Option('Mais recentes primeiro', 'data'));
    ordenar.value = estado.ordem || 'prioridade';
    $('#lista').replaceChildren(...(lista.length ? [ordenar, ...emOrdem.map((o) => {
      const c = M.categoria(o.categoria);
      const b = criar('button', { type: 'button', className: 'item', onclick: () => abrirDetalhe(o.id) },
        criar('img', { src: urlFoto(o), alt: '', loading: 'lazy' }),
        criar('div', {}, criar('strong', { textContent: `${c.emoji} ${c.nome}` }), criar('small', { textContent: [o.bairro, o.endereco].filter(Boolean).join(' · ') || 'Sem endereço' }),
          criar('small', { textContent: data(o.criada_em) }), ...selos(o)));
      return b;
    })] : [criar('p', { className: 'vazio', textContent: todas().length ? 'Nenhum registro com esses filtros.' : 'Nenhum problema registrado ainda. Toque em Fotografar para começar.' })]));
    desenharPainel(lista);
    atualizarBairros();
    $('#modo').textContent = estado.equipe ? 'Equipe' : temServidor() ? (estado.servidor ? 'Mapa compartilhado' : 'Sem conexão') : 'Só neste aparelho';
    $('#f-status').querySelector('[value=revisar]').hidden = !estado.equipe;
  }
  function barras(titulo, lista, chave) {
    const n = new Map();
    lista.forEach((o) => { const k = chave(o); n.set(k, (n.get(k) || 0) + 1); });
    const ordem = [...n].sort((a, b) => b[1] - a[1]).slice(0, 15);
    return [criar('h2', { textContent: titulo }), ...ordem.map(([k, v]) => {
      const i = criar('i'); i.style.width = `${v / ordem[0][1] * 100}%`;
      return criar('div', { className: 'barra' }, criar('span', { textContent: k }), i, criar('b', { textContent: v }));
    })];
  }
  function desenharPainel(lista) {
    if (!lista.length) return $('#painel').replaceChildren(criar('p', { className: 'vazio', textContent: 'O resumo aparece quando houver registros.' }));
    const num = (t, v) => criar('div', {}, criar('dt', { textContent: t }), criar('dd', { textContent: v }));
    const rota = M.rotaDoDia(lista);
    $('#painel').replaceChildren(
      criar('dl', { className: 'numeros' }, num('Registros', lista.length), num('Sem solução', lista.filter((o) => o.status !== 'resolvida').length),
        num('Graves em aberto', lista.filter((o) => o.gravidade === 'alta' && o.status !== 'resolvida').length)),
      rota && criar('p', {}, criar('a', { href: rota.link, target: '_blank', rel: 'noopener', textContent: `🚗 Abrir a rota do dia (${rota.ordem.length} mais urgentes)` })),
      ...barras('Por tipo de problema', lista, (o) => { const c = M.categoria(o.categoria); return `${c.emoji} ${c.nome}`; }),
      ...barras('Por bairro', lista, (o) => o.bairro || 'Sem bairro'));
  }
  function atualizarBairros() {
    const s = $('#f-bairro'); const atual = s.value;
    const nomes = [...new Set(todas().map((o) => o.bairro).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
    if (atual && !nomes.includes(atual)) nomes.push(atual);
    s.replaceChildren(new Option('Bairro', ''), ...nomes.map((n) => new Option(n, n)));
    s.value = atual;
  }

  // ---------- localização ----------
  const gps = () => new Promise((ok, falha) => {
    if (!navigator.geolocation) return falha(new Error('Este aparelho não informa a localização.'));
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
      (e) => falha(new Error(e.code === 1 ? 'O acesso à localização está bloqueado para este site.' : 'Não consegui obter a localização.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
  });
  async function endereco(lat, lng) {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=pt-BR&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`);
    if (!r.ok) throw new Error('endereço indisponível');
    const a = (await r.json()).address || {};
    const simples = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const candidatos = [a.suburb, a.neighbourhood, a.quarter, a.village, a.city_district, a.town].filter(Boolean);
    const oficial = candidatos.map((c) => estado.bairros.find((b) => simples(b) === simples(c))).find(Boolean);
    return { endereco: [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(', '), bairro: oficial || candidatos[0] || '' };
  }

  // ---------- novo registro ----------
  const tela = $('#novo-foto');
  let novo = null; let fila = []; let total = 0; let mini = null; let relogio = null;

  function carregarImagem(arquivo) {
    return new Promise((ok, falha) => {
      const url = URL.createObjectURL(arquivo); const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Não consegui abrir esta foto.')); };
      img.src = url;
    });
  }
  const exportarFoto = () => new Promise((ok, falha) => tela.toBlob((b) => (b ? ok(b) : falha(new Error('Não consegui preparar a foto.'))), 'image/jpeg', 0.82));

  function receber(arquivos, daCamera) {
    if (!arquivos.length) return;
    fila = [...arquivos].map((arquivo) => ({ arquivo, daCamera })); total = fila.length;
    proxima();
  }
  async function proxima() {
    const item = fila.shift();
    const daRonda = item && item.ronda;
    if (!item) { novo = null; if ($('#dlg-novo').open) $('#dlg-novo').close(); return; }
    let img;
    try { img = await carregarImagem(item.arquivo); } catch (e) { avisar(e.message); return proxima(); }
    const escala = Math.min(1, LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    tela.width = Math.round(img.naturalWidth * escala); tela.height = Math.round(img.naturalHeight * escala);
    tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height); // redesenhar elimina os metadados da foto original
    const atual = novo = { id: uuid(), lat: null, lng: null, precisao: null, criada_em: daRonda ? daRonda.criada_em : new Date().toISOString(), mexeu: false, ronda: daRonda || null };
    $('#btn-nada').hidden = !daRonda;
    $('#form-novo').reset();
    $('#form-novo').querySelector('[name=gravidade][value=media]').checked = true;
    ['#ia-aviso', '#perto-aviso', '#novo-erro'].forEach((s) => { $(s).hidden = true; });
    borrar(false);
    $('#novo-titulo').textContent = total > 1 ? `Foto ${total - fila.length} de ${total}` : 'Novo registro';
    $('#btn-ia').hidden = !estado.ia; $('#btn-ia').disabled = false;
    $('#gps-aviso').textContent = 'Procurando a localização…'; $('#gps-aviso').className = 'nota';
    if (!$('#dlg-novo').open) $('#dlg-novo').showModal();
    $('#dlg-novo').scrollTop = 0;
    if (!mini) {
      mini = L.map('mini-mapa', { zoomControl: true, attributionControl: true });
      L.tileLayer(TILES, { maxZoom: 19, attribution: CREDITO }).addTo(mini);
      mini.on('dragend', () => { fixar({ ...centro(), precisao: null }, 'Ponto marcado por você no mapa.'); });
    }
    mini.invalidateSize(); mini.setView(mapa.getCenter(), Math.max(mapa.getZoom(), 13), { animate: false });
    if (daRonda) {
      if (daRonda.sugestao) aplicarSugestao(daRonda.sugestao, atual); else if (estado.ia) analisar();
      return fixar(daRonda, 'Localização registrada durante a ronda. Arraste o mapa se precisar corrigir.', true);
    }
    if (estado.ia) analisar();

    let p = null;
    try {
      const [pos, exif] = await Promise.all([exifr.gps(item.arquivo).catch(() => null), exifr.parse(item.arquivo, { exif: true, gps: false }).catch(() => null)]);
      if (exif && exif.DateTimeOriginal instanceof Date && !Number.isNaN(+exif.DateTimeOriginal)) atual.criada_em = exif.DateTimeOriginal.toISOString();
      if (pos && M.coordOk(pos.latitude, pos.longitude)) p = { lat: pos.latitude, lng: pos.longitude, precisao: null };
    } catch { /* foto sem metadados */ }
    if (novo !== atual || atual.mexeu) return;
    if (p) return fixar(p, 'Localização lida da própria foto. Arraste o mapa se precisar corrigir.', true);
    if (item.daCamera) return usarGps(atual);
    pedirPonto('Esta foto não traz a localização. Arraste o mapa até o ponto certo e toque em “O ponto é aqui”.');
  }
  // crypto.randomUUID só existe em HTTPS; isto funciona também em rede local
  function uuid() {
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  }
  const centro = () => { const c = mini.getCenter().wrap(); return { lat: c.lat, lng: c.lng }; };
  function pedirPonto(msg) { $('#gps-aviso').textContent = msg; $('#gps-aviso').className = 'nota alerta'; }
  async function usarGps(alvo = novo) {
    $('#gps-aviso').textContent = 'Procurando a localização…'; $('#gps-aviso').className = 'nota';
    try {
      const p = await gps();
      if (novo !== alvo) return;
      fixar(p, `Localização do aparelho, precisão de ${Math.round(p.precisao)} m. Arraste o mapa se precisar corrigir.`, true);
    } catch (e) { if (novo === alvo && alvo.lat === null) pedirPonto(`${e.message} Arraste o mapa até o ponto certo e toque em “O ponto é aqui”.`); }
  }
  function fixar(p, msg, centralizar) {
    Object.assign(novo, { lat: p.lat, lng: p.lng, precisao: p.precisao, mexeu: true });
    if (centralizar) mini.setView([p.lat, p.lng], 18, { animate: false });
    $('#gps-aviso').textContent = msg; $('#gps-aviso').className = 'nota'; $('#novo-erro').hidden = true;
    verificarPerto();
    clearTimeout(relogio);
    const alvo = novo;
    relogio = setTimeout(async () => { // espera parar de arrastar, para não sobrecarregar o serviço de endereços
      try {
        const e = await endereco(p.lat, p.lng);
        if (novo !== alvo || novo.lat !== p.lat || novo.lng !== p.lng) return;
        for (const c of ['endereco', 'bairro']) { const i = $(`#novo-${c}`); if (!i.value || i.value === novo[`auto_${c}`]) i.value = novo[`auto_${c}`] = e[c]; }
      } catch { /* sem internet: a pessoa preenche */ }
    }, 1100);
  }
  function verificarPerto() {
    const cat = $('#form-novo').elements.categoria.value; const a = $('#perto-aviso');
    const perto = novo && novo.lat !== null && cat ? M.proximas(todas(), { ...novo, categoria: cat }) : [];
    a.hidden = !perto.length;
    if (perto.length) a.textContent = `Já existe um registro de “${M.categoria(cat).nome}” a ${Math.round(perto[0].d)} m daqui, de ${data(perto[0].o.criada_em)}. Veja se não é o mesmo problema.`;
  }
  function aplicarSugestao(r, alvo) {
    const a = $('#ia-aviso'); const f = $('#form-novo');
    const certeza = { alta: '', media: ' (confira)', baixa: ' (pouca certeza, confira)' }[r.confianca] || '';
    let msg = 'A IA não encontrou um problema urbano nesta foto. Se houver, escolha abaixo.';
    if (r.problema) {
      if (!f.elements.categoria.value) f.elements.categoria.value = r.categoria;
      if (!alvo.gravidadeManual) f.elements.gravidade.value = r.gravidade;
      if (!$('#novo-descricao').value) $('#novo-descricao').value = r.descricao;
      msg = `Sugestão da IA: ${M.categoria(r.categoria).nome}${certeza}.`;
      if (r.outros.length) msg += ` Também aparece: ${r.outros.map((c) => M.categoria(c).nome.toLowerCase()).join(', ')}.`;
      verificarPerto();
    }
    if (r.dados_pessoais) msg += ' Há rosto ou placa visível: borre antes de salvar.';
    a.hidden = false; a.className = r.dados_pessoais ? 'nota alerta' : 'nota'; a.textContent = msg;
  }
  async function analisar() {
    const alvo = novo; const a = $('#ia-aviso');
    a.hidden = false; a.className = 'nota'; a.textContent = 'Analisando a foto…'; $('#btn-ia').disabled = true;
    try {
      const r = await api('/analisar', 'POST', { foto: await emBase64(await exportarFoto()) });
      if (novo === alvo) aplicarSugestao(r, alvo);
    } catch (e) { if (novo === alvo) a.textContent = `Análise automática indisponível: ${e.message}. Escolha o problema abaixo.`; } finally { if (novo === alvo) $('#btn-ia').disabled = false; }
  }
  function borrar(ligar) { $('#btn-borrar').setAttribute('aria-pressed', ligar); $('.foto-caixa').classList.toggle('borrando', ligar); }
  function borrarEm(ev) {
    if (!$('.foto-caixa').classList.contains('borrando') || (ev.type === 'pointermove' && !ev.buttons)) return;
    const r = tela.getBoundingClientRect(); const k = tela.width / r.width; const lado = Math.round(Math.max(tela.width, tela.height) * 0.07);
    const x = Math.round((ev.clientX - r.left) * k - lado / 2); const y = Math.round((ev.clientY - r.top) * k - lado / 2);
    // a área vira uma única cor média: não dá para recuperar o que havia embaixo
    const x0 = Math.max(0, x); const y0 = Math.max(0, y); const w = Math.min(tela.width, x + lado) - x0; const h = Math.min(tela.height, y + lado) - y0;
    if (w <= 0 || h <= 0) return;
    const ctx = tela.getContext('2d'); const px = ctx.getImageData(x0, y0, w, h).data; const m = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let j = 0; j < 3; j++) m[j] += px[i + j];
    ctx.fillStyle = `rgb(${m.map((v) => Math.round(v / (px.length / 4))).join(',')})`; ctx.fillRect(x0, y0, w, h);
  }
  async function salvar(ev) {
    ev.preventDefault();
    const f = ev.target; const erro = $('#novo-erro'); const botao = f.querySelector('.principal');
    const falta = !f.elements.categoria.value ? 'Escolha qual é o problema.' : novo.lat === null ? 'Marque no mapa onde fica o problema.' : '';
    erro.hidden = !falta; erro.textContent = falta;
    if (falta) return;
    botao.disabled = true;
    try {
      if (novo.auto_endereco === undefined && !$('#novo-endereco').value && !$('#novo-bairro').value) { // salvou antes de o endereço chegar
        const e = await Promise.race([endereco(novo.lat, novo.lng).catch(() => null), new Promise((ok) => setTimeout(ok, 3000))]);
        if (e) { $('#novo-endereco').value = e.endereco; $('#novo-bairro').value = e.bairro; }
      }
      const o = M.validar({ ...novo, categoria: f.elements.categoria.value, gravidade: f.elements.gravidade.value, status: 'aberta',
        descricao: $('#novo-descricao').value, endereco: $('#novo-endereco').value, bairro: $('#novo-bairro').value });
      o.foto = await exportarFoto(); o.enviada = false;
      await gravar(o);
      estado.locais.push(o);
      if (novo.ronda) await tirarDaRonda(novo.ronda);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      ['#f-categoria', '#f-status', '#f-bairro'].forEach((s) => { $(s).value = ''; });
      desenhar(); mapa.setView([o.lat, o.lng], 17);
      avisar('Salvo no mapa.');
      proxima();
      if (estado.servidor) { await sincronizar(); desenhar(); }
    } catch (e) { erro.hidden = false; erro.textContent = `Não consegui salvar: ${e.message}`; } finally { botao.disabled = false; }
  }

  // ---------- ronda: uma foto a cada PASSO metros ----------
  const PASSO = 20; const MAX_RONDA = 1500;
  let ronda = null; let separando = false;
  const guardarRonda = (r) => bd('readwrite', (s) => s.put(r), 'ronda');
  async function tirarDaRonda(r) { await bd('readwrite', (s) => s.delete(r.id), 'ronda'); estado.ronda = estado.ronda.filter((x) => x.id !== r.id); mostrarRonda(); }
  function mostrarRonda(info) {
    const n = estado.ronda.length; const achados = estado.ronda.filter((r) => r.sugestao).length;
    $('#ronda-n').hidden = !n; $('#ronda-n').textContent = n;
    $('#ronda-video').hidden = !ronda; $('#ronda-iniciar').textContent = ronda ? 'Encerrar ronda' : 'Iniciar ronda';
    $('#ronda-fila').hidden = !n || !!ronda;
    $('#ronda-fila-titulo').textContent = `${n} foto(s) para rever${achados ? `, ${achados} com problema apontado pela IA` : ''}`;
    $('#ronda-ia').hidden = !estado.ia || achados === n; $('#ronda-ia').textContent = separando ? 'Parar' : '✨ Separar com IA';
    if (info) $('#ronda-info').textContent = info;
  }
  async function iniciarRonda() {
    if (ronda) return encerrarRonda();
    const v = $('#ronda-video'); const esta = ronda = { fotos: 0, ultima: null, quando: 0, ocupado: false };
    try {
      if (!navigator.mediaDevices || !navigator.geolocation) throw new Error('Este navegador não oferece câmera e localização (é preciso HTTPS).');
      const fluxo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (ronda !== esta) { fluxo.getTracks().forEach((t) => t.stop()); return; }
      esta.fluxo = fluxo;
      fluxo.getVideoTracks()[0].onended = () => { if (ronda === esta) encerrarRonda('A câmera foi interrompida pelo aparelho. '); };
      v.srcObject = fluxo; await v.play();
    } catch (e) {
      if (ronda === esta) encerrarRonda(e.name === 'NotAllowedError' ? 'O acesso à câmera está bloqueado para este site. ' : `Não consegui abrir a câmera: ${e.message} `);
      return;
    }
    if (ronda !== esta) return;
    segurarTela();
    esta.vigia = navigator.geolocation.watchPosition((p) => capturar(esta, p.coords),
      (e) => { if (e.code === 1) encerrarRonda('O acesso à localização está bloqueado para este site. '); else mostrarRonda('Sem sinal de GPS. As fotos voltam quando o sinal voltar.'); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    mostrarRonda('Procurando o GPS…');
  }
  async function segurarTela() {
    try { if (ronda && navigator.wakeLock) ronda.tela = await navigator.wakeLock.request('screen'); } catch { /* a tela pode apagar */ }
  }
  async function capturar(esta, c) {
    if (ronda !== esta || esta.ocupado) return;
    if (c.accuracy > 40) return mostrarRonda(`GPS impreciso (${Math.round(c.accuracy)} m). Esperando melhorar. ${esta.fotos} foto(s).`);
    const p = { lat: c.latitude, lng: c.longitude };
    if (esta.ultima && (M.distancia(esta.ultima, p) < PASSO || Date.now() - esta.quando < 1000)) return;
    const v = $('#ronda-video'); if (!v.videoWidth) return;
    esta.ocupado = true;
    try {
      const k = Math.min(1, LADO_MAX / Math.max(v.videoWidth, v.videoHeight));
      const q = criar('canvas', { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
      q.getContext('2d').drawImage(v, 0, 0, q.width, q.height);
      const foto = await new Promise((ok) => q.toBlob(ok, 'image/jpeg', 0.8));
      if (!foto) return;
      const r = { id: uuid(), ...p, precisao: Math.round(c.accuracy), criada_em: new Date().toISOString(), foto };
      await guardarRonda(r); estado.ronda.push(r); esta.fotos++; esta.ultima = p; esta.quando = Date.now();
      if (ronda === esta) mostrarRonda(`Gravando: ${esta.fotos} foto(s) nesta ronda.`);
      if (estado.ronda.length >= MAX_RONDA) encerrarRonda(`Limite de ${MAX_RONDA} fotos guardadas. `);
    } catch (e) { if (ronda === esta) encerrarRonda(`Não consegui guardar a foto (${e.message}). `); } finally { esta.ocupado = false; }
  }
  function encerrarRonda(motivo = '') {
    const r = ronda; ronda = null; if (!r) return;
    if (r.fluxo) r.fluxo.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    if (r.vigia !== undefined) navigator.geolocation.clearWatch(r.vigia);
    if (r.tela) r.tela.release().catch(() => {});
    $('#ronda-video').srcObject = null;
    mostrarRonda(`${motivo}Ronda encerrada com ${r.fotos} foto(s).`);
  }
  async function separarComIa() {
    if (separando) { separando = false; return; }
    const lista = estado.ronda.filter((r) => !r.sugestao);
    if (!confirm(`Enviar ${lista.length} foto(s) para a IA? As que não mostrarem problema serão apagadas deste aparelho.`)) return;
    separando = true; let vistas = 0; let achados = 0; let fim = '';
    for (const r of lista) {
      if (!separando) break;
      mostrarRonda(`Analisando ${vistas + 1} de ${lista.length}: ${achados} com problema.`);
      try {
        const s = await api('/analisar', 'POST', { foto: await emBase64(r.foto) });
        vistas++;
        if (s.problema) { achados++; r.sugestao = s; await guardarRonda(r); } else if (s.confianca !== 'baixa') await tirarDaRonda(r);
      } catch (e) { fim = ` Parou: ${e.message}. As demais continuam guardadas.`; break; }
    }
    separando = false;
    mostrarRonda(`${vistas} foto(s) analisada(s), ${achados} com problema.${fim}`);
  }
  function reverRonda() {
    fila = [...estado.ronda].sort((a, b) => !!b.sugestao - !!a.sugestao).map((r) => ({ arquivo: r.foto, ronda: r })); total = fila.length;
    $('#dlg-ronda').close(); proxima();
  }

  // ---------- detalhe ----------
  function abrirDetalhe(id) {
    const o = todas().find((x) => x.id === id); if (!o) return;
    const c = M.categoria(o.categoria); const dlg = $('#dlg-detalhe');
    const podeEditar = o.remota ? estado.equipe : !o.enviada;
    const mudar = async (campos) => {
      try {
        if (o.remota) { const r = await api(`/ocorrencias/${o.id}`, 'PATCH', campos); estado.remotos = estado.remotos.map((x) => (x.id === o.id ? r : x)); }
        else { const l = estado.locais.find((x) => x.id === o.id); Object.assign(l, campos); await gravar(l); }
        desenhar(); abrirDetalhe(id);
      } catch (e) { avisar(e.message); }
    };
    const apagar = async () => {
      if (!confirm(o.remota ? 'Apagar este registro e a foto para todos?' : o.enviada ? 'Apagar a cópia deste aparelho? O que já foi enviado continua com a equipe.' : 'Apagar este registro e a foto?')) return;
      try {
        if (o.remota) { await api(`/ocorrencias/${o.id}`, 'DELETE'); estado.remotos = estado.remotos.filter((x) => x.id !== o.id); }
        await remover(o.id); estado.locais = estado.locais.filter((x) => x.id !== o.id);
        dlg.close(); desenhar();
      } catch (e) { avisar(e.message); }
    };
    const seletor = (rotulo, lista, campo) => {
      const s = criar('select', { onchange: () => mudar({ [campo]: s.value }) }, ...lista.map((x) => new Option(x.nome, x.id))); s.value = o[campo];
      return criar('label', {}, rotulo, s);
    };
    const botao = (t, onclick, className = '') => criar('button', { type: 'button', textContent: t, onclick, className });
    const entradaDepois = criar('input', { type: 'file', accept: 'image/*', onchange: async () => {
      try {
        const img = await carregarImagem(entradaDepois.files[0]); const k = Math.min(1, LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
        const q = criar('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
        q.getContext('2d').drawImage(img, 0, 0, q.width, q.height);
        const foto = await new Promise((ok) => q.toBlob(ok, 'image/jpeg', 0.82));
        if (!o.remota) return mudar({ depois: foto, status: 'resolvida' });
        const r = await api(`/ocorrencias/${o.id}/depois`, 'POST', { foto: await emBase64(foto) });
        estado.remotos = estado.remotos.map((x) => (x.id === o.id ? r : x)); desenhar(); abrirDetalhe(id);
      } catch (e) { avisar(e.message); }
    } });
    $('#detalhe').replaceChildren(...[
      criar('div', { className: 'cab' }, criar('h1', { id: 'det-titulo', textContent: `${c.emoji} ${c.nome}` }), Object.assign(botao('✕', () => dlg.close(), 'redondo'), { ariaLabel: 'Fechar' })),
      temDepois(o)
        ? criar('div', { className: 'duas' }, ...[['Antes', false], ['Depois', true]].map(([t, d]) => criar('figure', {}, criar('img', { src: urlFoto(o, d), alt: `${t}: ${c.nome}` }), criar('figcaption', { textContent: t }))))
        : criar('img', { src: urlFoto(o), alt: `Foto: ${c.nome}` }),
      criar('div', {}, ...selos(o)),
      ...(o.status === 'resolvida' ? [] : [criar('p', { className: 'nota', textContent: `Por que essa prioridade: ${M.prioridade(o, todas()).motivos.join(', ')}.` })]),
      o.descricao && criar('p', { textContent: o.descricao }),
      criar('p', { textContent: `📌 ${[o.endereco, o.bairro].filter(Boolean).join(' · ') || 'Sem endereço'}` }),
      criar('p', { className: 'nota', textContent: `${o.lat.toFixed(6)}, ${o.lng.toFixed(6)}${o.precisao ? ` (±${o.precisao} m)` : ''} · ${data(o.criada_em)}` }),
      criar('div', { className: 'linha' }, botao('Compartilhar', () => compartilhar(o)), botao('Ver no mapa', () => { dlg.close(); trocar('mapa'); mapa.setView([o.lat, o.lng], 18); }),
        criar('a', { className: 'botao', href: M.linkMapa(o), target: '_blank', rel: 'noopener', textContent: 'Rota' })),
      ...(podeEditar ? [
        o.remota && !o.publicada && criar('div', { className: 'linha' }, botao('Aprovar e mostrar no mapa', () => mudar({ publicada: true }), 'principal')),
        (o.remota || !temServidor()) && criar('div', { className: 'linha' }, criar('label', { className: 'botao' }, temDepois(o) ? '📷 Trocar foto do conserto' : '📷 Foto do conserto (marca como resolvida)', entradaDepois)),
        seletor('Situação', M.STATUS, 'status'), seletor('Tipo', M.CATEGORIAS, 'categoria'), seletor('Gravidade', M.GRAVIDADES, 'gravidade')] : []),
      ...(podeEditar || !o.remota ? [criar('div', { className: 'linha' }, botao('Apagar', apagar, 'perigo'))] : [])].filter(Boolean));
    if (!dlg.open) dlg.showModal();
  }
  async function compartilhar(o) {
    const text = M.textoCompartilhar(o);
    try {
      if (navigator.canShare) {
        const foto = o.remota ? await (await fetch(urlFoto(o))).blob() : o.foto;
        const files = [new File([foto], 'problema.jpg', { type: 'image/jpeg' })];
        if (navigator.canShare({ files, text })) return await navigator.share({ files, text });
      }
    } catch (e) { if (e.name === 'AbortError') return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }

  // ---------- exportar e importar ----------
  function baixar(nome, conteudo, tipo) {
    const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    criar('a', { href: url, download: nome }).click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const hoje = () => new Date().toLocaleDateString('sv');
  async function copiaCompleta() {
    try {
      const itens = [];
      for (const o of todas()) {
        const foto = o.remota ? await fetch(urlFoto(o)).then((r) => { if (!r.ok) throw new Error('foto indisponível'); return r.blob(); }) : o.foto;
        const depois = temDepois(o) && (o.remota ? await fetch(urlFoto(o, true)).then((r) => { if (!r.ok) throw new Error('foto indisponível'); return r.blob(); }) : o.depois);
        itens.push({ ...M.validar(o), foto: await emBase64(foto), ...(depois && { depois: await emBase64(depois) }) });
      }
      baixar(`problemas-${hoje()}.json`, JSON.stringify({ formato: 'mapa-problemas', versao: 1, itens }), 'application/json');
    } catch (e) { avisar(`Não consegui gerar a cópia: ${e.message}`); }
  }
  async function abrirCopia(arquivo) {
    let ok = 0; let ruins = 0;
    try {
      const j = JSON.parse(await arquivo.text());
      if (j.formato !== 'mapa-problemas' || !Array.isArray(j.itens)) throw new Error('este arquivo não é uma cópia do mapa');
      const ids = new Set(todas().map((o) => o.id));
      for (const item of j.itens) {
        try {
          const o = M.validar(item); if (ids.has(o.id)) continue;
          const abrir = (t) => {
            const b = Uint8Array.from(atob(t), (x) => x.charCodeAt(0));
            if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('foto inválida');
            return new Blob([b], { type: 'image/jpeg' });
          };
          o.foto = abrir(item.foto); if (item.depois) o.depois = abrir(item.depois); o.enviada = false;
          await gravar(o); estado.locais.push(o); ids.add(o.id); ok++;
        } catch { ruins++; }
      }
      avisar(`${ok} registro(s) incluído(s)${ruins ? `, ${ruins} com defeito` : ''}.`);
      desenhar(); $('#dlg-menu').close();
      await sincronizar(); desenhar();
    } catch (e) { avisar(`Não consegui abrir: ${e.message}`); }
  }

  // ---------- interface ----------
  let sumir;
  function avisar(t) { const a = $('#aviso'); a.textContent = t; a.hidden = false; clearTimeout(sumir); sumir = setTimeout(() => { a.hidden = true; }, 4500); }
  function trocar(t) {
    estado.tela = t;
    ['mapa', 'lista', 'painel'].forEach((x) => { $(`#tela-${x}`).hidden = x !== t; });
    document.querySelectorAll('[data-tela]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tela === t));
    if (t === 'mapa') mapa.invalidateSize();
  }
  function abrirMenu() {
    $('#menu-modo').textContent = estado.servidor
      ? (estado.equipe ? 'Você está na equipe: pode aprovar, mudar a situação e apagar.' : 'Mapa compartilhado: o que você envia aparece para todos depois da revisão da equipe.')
      : temServidor() ? 'Sem conexão com o servidor. Os registros ficam guardados e serão enviados depois.'
        : 'Os registros ficam só neste aparelho. Baixe a cópia completa de vez em quando para não perder nada.';
    $('#form-equipe').hidden = !estado.servidor || estado.equipe; $('#equipe-sair').hidden = !estado.equipe;
    $('#dlg-menu').showModal();
  }
  function ligar() {
    $('#f-categoria').append(new Option('Tipo', ''), ...M.CATEGORIAS.map((c) => new Option(`${c.emoji} ${c.nome}`, c.id)));
    $('#f-status').append(new Option('Situação', ''), new Option('Sem solução', 'pendentes'), ...M.STATUS.map((s) => new Option(s.nome, s.id)), new Option('Para revisar', 'revisar'));
    const radio = (nome, x, t) => criar('label', { className: 'opcao' }, criar('input', { type: 'radio', name: nome, value: x.id }), t);
    $('#novo-categorias').append(...M.CATEGORIAS.map((c) => radio('categoria', c, `${c.emoji} ${c.nome}`)));
    $('#novo-gravidades').append(...M.GRAVIDADES.map((g) => radio('gravidade', g, g.nome)));
    $('#novo-categorias').onchange = verificarPerto;
    $('#novo-gravidades').onchange = () => { novo.gravidadeManual = true; };
    ['#f-categoria', '#f-status', '#f-bairro'].forEach((s) => { $(s).onchange = desenhar; });
    document.querySelectorAll('[data-tela]').forEach((b) => { b.onclick = () => trocar(b.dataset.tela); });
    const entrada = (s, fn) => { $(s).onchange = (e) => { const a = [...e.target.files]; e.target.value = ''; fn(a); }; };
    entrada('#in-camera', (a) => receber(a, true)); entrada('#in-galeria', (a) => receber(a, false)); entrada('#in-copia', (a) => a[0] && abrirCopia(a[0]));
    $('#form-novo').onsubmit = salvar;
    const descartar = () => {
      if (novo && novo.ronda) { fila = []; proxima(); return; } // as fotos da ronda continuam guardadas
      if (confirm('Descartar esta foto?')) proxima();
    };
    $('#novo-fechar').onclick = descartar;
    $('#dlg-novo').addEventListener('cancel', (e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); descartar(); });
    $('#dlg-novo').addEventListener('close', () => { novo = null; fila = []; });
    $('#btn-borrar').onclick = () => borrar($('#btn-borrar').getAttribute('aria-pressed') !== 'true');
    tela.onpointerdown = tela.onpointermove = borrarEm;
    $('#btn-ia').onclick = analisar; $('#btn-gps').onclick = () => usarGps();
    $('#btn-aqui').onclick = () => fixar({ ...centro(), precisao: null }, 'Ponto marcado por você no mapa.');
    $('#btn-local').onclick = async () => {
      try {
        const p = await gps(); mapa.setView([p.lat, p.lng], 16);
        if (marcadorEu) marcadorEu.remove();
        marcadorEu = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'eu', iconSize: [16, 16] }), interactive: false, keyboard: false }).addTo(mapa);
      } catch (e) { avisar(e.message); }
    };
    $('#btn-ronda').onclick = () => { mostrarRonda(); $('#dlg-ronda').showModal(); };
    $('#ronda-iniciar').onclick = iniciarRonda; $('#ronda-ia').onclick = separarComIa; $('#ronda-rever').onclick = reverRonda;
    $('#ronda-fechar').onclick = () => $('#dlg-ronda').close();
    $('#dlg-ronda').addEventListener('close', () => { separando = false; encerrarRonda(); });
    $('#ronda-apagar').onclick = async () => {
      if (!confirm(`Apagar as ${estado.ronda.length} fotos da ronda que ainda não foram salvas no mapa?`)) return;
      separando = false; await bd('readwrite', (s) => s.clear(), 'ronda'); estado.ronda = []; mostrarRonda('Fotos da ronda apagadas.');
    };
    $('#btn-nada').onclick = async () => { const r = novo && novo.ronda; if (r) { await tirarDaRonda(r); proxima(); } };
    $('#btn-menu').onclick = abrirMenu;
    document.querySelectorAll('[data-fechar]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
    $('#exp-csv').onclick = () => baixar(`problemas-${hoje()}.csv`, M.csv(filtradas()), 'text/csv;charset=utf-8');
    $('#exp-geo').onclick = () => baixar(`problemas-${hoje()}.geojson`, JSON.stringify(M.geojson(filtradas())), 'application/geo+json');
    $('#exp-copia').onclick = copiaCompleta;
    $('#form-equipe').onsubmit = async (e) => {
      e.preventDefault(); const erro = $('#equipe-erro'); erro.hidden = true;
      try { await api('/entrar', 'POST', { codigo: $('#equipe-codigo').value.trim() }); $('#equipe-codigo').value = ''; $('#dlg-menu').close(); await atualizar(); } catch (x) { erro.textContent = x.message; erro.hidden = false; }
    };
    $('#equipe-sair').onclick = async () => { try { await api('/sair', 'POST'); $('#dlg-menu').close(); await atualizar(); } catch (e) { avisar(e.message); } };
    if (!('closedBy' in HTMLDialogElement.prototype)) document.querySelectorAll('dialog[closedby="any"]').forEach((d) => {
      const fora = (e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
      let apertou = false;
      d.addEventListener('pointerdown', (e) => { apertou = fora(e); });
      d.addEventListener('pointerup', (e) => { if (apertou && fora(e)) d.close(); });
    });
    window.addEventListener('online', atualizar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { segurarTela(); atualizar(); } });
  }
  async function atualizar() { await conectar(); await sincronizar(); if (!estado.servidor && !temServidor()) estado.remotos = []; desenhar(); }

  async function iniciar() {
    ligar();
    try { estado.locais = await lerLocais(); estado.ronda = await bd('readonly', (s) => s.getAll(), 'ronda'); mostrarRonda(); } catch (e) { avisar(`Este navegador não deixa guardar registros: ${e.message}`); }
    desenhar();
    fetch('../api/bairros.json').then((r) => r.json()).then((j) => {
      estado.bairros = j.regioes.flatMap((r) => r.bairros.map((b) => b.nome));
      $('#bairros').append(...estado.bairros.map((n) => new Option(n)));
    }).catch(() => {});
    await atualizar();
    const l = todas();
    if (l.length) mapa.fitBounds(L.latLngBounds(l.map((o) => [o.lat, o.lng])), { padding: [40, 40], maxZoom: 16 });
  }
  iniciar();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
})();
