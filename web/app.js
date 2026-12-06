/* Floripa por Bairro — interface. Sem dependências. Lê api/noticias.json (3 dias), api/antigas.json (sob demanda),
   api/resumo.json e api/bairros.json. */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const el = {
    regioes: $('#regioes'), selBairro: $('#sel-bairro'), selAssunto: $('#sel-assunto'),
    dlgEscolha: $('#dlg-escolha'), escolhaTitulo: $('#escolha-titulo'), escolhaBusca: $('#escolha-busca'), escolhaLista: $('#escolha-lista'), fecharEscolha: $('#fechar-escolha'), lista: $('#lista'), vazio: $('#vazio'), vazioDica: $('#vazio-dica'), mais: $('#mais'),
    busca: $('#busca'), periodo: $('#periodo'), incluirGeral: $('#incluir-geral'), rotuloGeral: $('#rotulo-geral'), contagem: $('#contagem'),
    atualizado: $('#atualizado'), selo: $('#selo-atualizado'), fontesOk: $('#fontes-ok'), btnAtualizar: $('#btn-atualizar'), btnFontes: $('#btn-fontes'),
    dlg: $('#dlg-fontes'), fecharFontes: $('#fechar-fontes'), listaFontes: $('#lista-fontes'), tpl: $('#tpl-card'),
    puxar: $('#puxar'), puxarTexto: $('.puxar-texto'), avisoVersao: $('#aviso-versao'), btnVersao: $('#btn-versao'), toast: $('#toast'), versao: $('#versao'),
    toastTexto: $('#toast-texto'), toastAcao: $('#toast-acao'), btnArquivadas: $('#btn-arquivadas'), btnLerDepois: $('#btn-lerdepois'), btnLote: $('#btn-lote'), barraLote: $('#barra-lote'), barraLoteBotoes: $('#barra-lote-botoes'), btnPautas: $('#btn-pautas'), btnResumo: $('#btn-resumo'), dlgResumo: $('#dlg-resumo'), resumoCorpo: $('#resumo-corpo'), fecharResumo: $('#fechar-resumo'), copiarResumo: $('#copiar-resumo'), btnAgenda: $('#btn-agenda'), subAgenda: $('#sub-agenda'), selFormato: $('#sel-formato'), selTema: $('#sel-tema'),
  };
  const APP_VERSAO = '1.23';
  const PAGINA = 40;
  // Botão "Gerar carrossel": abre o WhatsApp do @Orbis com o pedido já escrito (padrão Maicon Combat)
  const CARROSSEL_WHATSAPP = '5548996102910'; // +55 48 99610-2910
  const LOTE_POR_MENSAGEM = 8; // mensagens muito longas podem ser cortadas pelo WhatsApp
  // Texto do pedido ao Orbis (o mesmo no WhatsApp e no botão de copiar)
  function textoCarrossel(n) {
    return '@Orbis gerar carrossel no padrão Maicon Combat a partir desta matéria:\n\n' +
      '📰 ' + n.titulo + '\n' +
      '🔗 ' + n.url;
  }
  function textoCarrosselLote(itens, parte = 1, partes = 1) {
    const cabeca = `@Orbis gerar carrossel no padrão Maicon Combat a partir de cada uma destas ${itens.length} matérias (um carrossel por matéria)` +
      (partes > 1 ? ` · parte ${parte} de ${partes}` : '') + ':\n\n';
    return cabeca + itens.map((n, i) => `${i + 1}. 📰 ${n.titulo}\n🔗 ${n.url}`).join('\n\n');
  }
  function linkCarrosselLote(itens, parte, partes) {
    return `https://wa.me/${CARROSSEL_WHATSAPP}?text=${encodeURIComponent(textoCarrosselLote(itens, parte, partes))}`;
  }
  function linkCarrossel(n) {
    return `https://wa.me/${CARROSSEL_WHATSAPP}?text=${encodeURIComponent(textoCarrossel(n))}`;
  }
  const estado = { regiao: 'todas', bairro: '', assunto: '', q: '', horas: 72, incluirGeral: true, pagina: 1, visao: 'normal', pauta: false, agenda: false, formato: '', tema: '' };
  let dados = { noticias: [], contagem: { regioes: {}, bairros: {} } };
  let cfg = { regioes: [] };
  let status = null;
  const mapaRegiao = new Map();
  const mapaBairro = new Map();
  const mapaAssunto = new Map();
  const mapaAgenda = new Map();
  const mapaTema = new Map();

  // ---------- utilidades ----------
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function tempoRelativo(iso) {
    const d = new Date(iso); const diff = (Date.now() - d.getTime()) / 1000;
    if (!Number.isFinite(diff)) return '';
    if (diff < 60) return 'agora';
    if (diff < 3600) return `${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h`;
    if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d`;
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  }
  function rotuloDia(iso) {
    const d = new Date(iso); const hoje = new Date(); const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
    const mesmo = (a, b) => a.toDateString() === b.toDateString();
    if (mesmo(d, hoje)) return 'Hoje';
    if (mesmo(d, ontem)) return 'Ontem';
    return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function destacar(texto, termo) {
    if (!termo) return document.createTextNode(texto);
    const frag = document.createDocumentFragment();
    const n = norm(texto); const t = norm(termo); let i = 0;
    while (true) {
      const p = n.indexOf(t, i);
      if (p < 0) { frag.appendChild(document.createTextNode(texto.slice(i))); break; }
      frag.appendChild(document.createTextNode(texto.slice(i, p)));
      const m = document.createElement('mark'); m.textContent = texto.slice(p, p + t.length); frag.appendChild(m);
      i = p + t.length;
    }
    return frag;
  }

  // ---------- listas locais: arquivadas e ler depois (ficam só neste aparelho) ----------
  const chaveTitulo = (t) => norm(t).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 14).join(' ');
  function listaLocal(chave) {
    const porId = new Map(); const porTitulo = new Map();
    try {
      const limite = Date.now() - 45 * 86400e3;
      for (const x of JSON.parse(localStorage.getItem(chave) || '[]')) { if (x.q > limite) { porId.set(x.id, x); if (x.t) porTitulo.set(x.t, x); } }
    } catch { /* sem armazenamento */ }
    const salvar = () => { try { localStorage.setItem(chave, JSON.stringify([...porId.values()])); } catch { /* sem armazenamento */ } };
    return {
      tem: (n) => porId.has(n.id) || porTitulo.has(chaveTitulo(n.titulo)),
      quando: (n) => (porId.get(n.id) || porTitulo.get(chaveTitulo(n.titulo)) || {}).q || 0,
      adicionar(n) { const x = { id: n.id, t: chaveTitulo(n.titulo), q: Date.now() }; porId.set(x.id, x); porTitulo.set(x.t, x); salvar(); },
      remover(n) { const t = chaveTitulo(n.titulo); for (const [k, x] of porId) if (x.id === n.id || x.t === t) porId.delete(k); porTitulo.delete(t); salvar(); },
    };
  }
  const arquivadas = listaLocal('fpb-arquivadas');
  const lerDepois = listaLocal('fpb-ler-depois');
  const lote = listaLocal('fpb-lote-carrossel');
  // ---------- grupos: o mesmo fato em vários veículos ----------
  // Cada versão continua sendo uma notícia; as do mesmo grupo aparecem juntas num cartão só.
  const membrosGrupo = new Map(); // grupo -> [notícias]
  function montarGrupos() {
    membrosGrupo.clear();
    for (const n of dados.noticias) if (n.grupo) { if (!membrosGrupo.has(n.grupo)) membrosGrupo.set(n.grupo, []); membrosGrupo.get(n.grupo).push(n); }
  }
  const membros = (n) => (n.grupo && membrosGrupo.get(n.grupo)) || [n];
  const chaveGrupo = (n) => n.grupo || n.id;
  // arquivar, ler depois e lote valem para o grupo inteiro
  const noGrupo = (lista, n) => membros(n).some((x) => lista.tem(x));
  const tirarDoGrupo = (lista, n) => { for (const x of membros(n)) lista.remover(x); };
  const estaArquivada = (n) => noGrupo(arquivadas, n);

  // ---------- estado na URL (#/regiao/bairro?q=) ----------
  function lerHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [caminho, query] = h.split('?');
    const [regiao, bairro] = caminho.split('/').map(decodeURIComponent);
    estado.regiao = regiao && mapaRegiao.has(regiao) ? regiao : 'todas';
    estado.bairro = bairro && mapaBairro.has(bairro) ? bairro : '';
    const qs = new URLSearchParams(query || '');
    estado.q = qs.get('q') || ''; el.busca.value = estado.q;
    if (qs.has('h')) estado.horas = Number(qs.get('h'));
    estado.assunto = qs.get('a') && mapaAssunto.has(qs.get('a')) ? qs.get('a') : '';
    estado.pauta = qs.get('p') === '1';
    estado.agenda = qs.get('e') === '1';
    estado.formato = qs.get('f') && mapaAgenda.has(qs.get('f')) ? qs.get('f') : '';
    estado.tema = qs.get('t') && mapaTema.has(qs.get('t')) ? qs.get('t') : '';
    if (qs.has('geral')) estado.incluirGeral = qs.get('geral') !== '0';
  }
  function gravarHash() {
    let h = `#/${estado.regiao}`;
    if (estado.bairro) h += `/${estado.bairro}`;
    const qs = new URLSearchParams();
    if (estado.q) qs.set('q', estado.q);
    if (estado.assunto) qs.set('a', estado.assunto);
    if (estado.pauta) qs.set('p', '1');
    if (estado.agenda) qs.set('e', '1');
    if (estado.agenda && estado.formato) qs.set('f', estado.formato);
    if (estado.agenda && estado.tema) qs.set('t', estado.tema);
    if (estado.horas !== 72) qs.set('h', String(estado.horas));
    if (!estado.incluirGeral) qs.set('geral', '0');
    const s = qs.toString();
    history.replaceState(null, '', h + (s ? `?${s}` : ''));
  }

  // ---------- filtragem ----------
  function naVisao(n) {
    if (estado.visao === 'arquivadas') return estaArquivada(n);
    if (estado.visao === 'lote') return noGrupo(lote, n) && !estaArquivada(n);
    if (estado.visao === 'lerdepois') return noGrupo(lerDepois, n) && !estaArquivada(n) && !noGrupo(lote, n);
    return !estaArquivada(n) && !noGrupo(lerDepois, n) && !noGrupo(lote, n); // separada (ler depois / lote) sai da lista principal
  }
  function itensDoLote() {
    return agruparLista(dados.noticias.filter((n) => lote.tem(n) && !estaArquivada(n)).sort((a, b) => lote.quando(a) - lote.quando(b)));
  }
  /** Junta as versões do mesmo fato: fica uma por grupo (a primeira da lista), com as outras em `versoes`. */
  function agruparLista(lista) {
    const vistos = new Set(); const saida = [];
    for (const n of lista) {
      const k = chaveGrupo(n);
      if (vistos.has(k)) continue;
      vistos.add(k);
      n.versoes = membros(n).filter((x) => x !== n).sort((a, b) => (a.publicado_em || '').localeCompare(b.publicado_em || ''));
      saida.push(n);
    }
    return saida;
  }
  function filtrar() {
    if (estado.visao === 'lote') return itensDoLote(); // o lote ignora filtros: mostra (e envia) tudo o que foi separado
    return agruparLista(filtrarSoltas());
  }
  function filtrarSoltas() {
    const limite = estado.horas ? Date.now() - estado.horas * 3600e3 : 0;
    const q = norm(estado.q.trim());
    const termosBairro = q ? [...mapaBairro.values()].filter((b) => norm(b.nome).includes(q)).map((b) => b.id) : [];
    return dados.noticias.filter((n) => {
      if (!naVisao(n)) return false;
      if (limite && new Date(n.publicado_em).getTime() < limite) return false;
      if (estado.bairro) { if (!n.bairros.includes(estado.bairro)) return false; }
      else if (estado.regiao !== 'todas') { if (!n.regioes.includes(estado.regiao)) return false; }
      else if (!estado.incluirGeral && n.geral) return false;
      if (estado.assunto && !n.assuntos.includes(estado.assunto)) return false;
      if (estado.pauta && !n.pauta) return false;
      if (estado.agenda && !n.agenda) return false;
      if (estado.agenda && estado.formato && n.agenda !== estado.formato) return false;
      if (estado.agenda && estado.tema && !n.agenda_temas.includes(estado.tema)) return false;
      if (q) {
        const alvo = norm(`${n.titulo} ${n.resumo} ${n.fonte}`);
        if (!alvo.includes(q) && !n.bairros.some((b) => termosBairro.includes(b))) return false;
      }
      return true;
    });
  }
  function contar(filtroFn) {
    // contagens respeitando período e busca, mas não região/bairro
    const limite = estado.horas ? Date.now() - estado.horas * 3600e3 : 0;
    const q = norm(estado.q.trim());
    const c = { regioes: {}, bairros: {}, assuntos: {}, total: 0, geral: 0, noLugar: 0, pautas: 0, agenda: 0, formatos: {}, temas: {} };
    // conta cada fato uma vez só, mesmo que vários veículos tenham noticiado
    const vistos = new Set();
    const primeira = (balde, n) => { const k = `${balde}|${chaveGrupo(n)}`; if (vistos.has(k)) return false; vistos.add(k); return true; };
    const somar = (obj, chave, n) => { if (primeira(`${obj === c.regioes ? 'r' : obj === c.bairros ? 'b' : obj === c.assuntos ? 'a' : obj === c.formatos ? 'f' : 't'}:${chave}`, n)) obj[chave] = (obj[chave] || 0) + 1; };
    for (const n of dados.noticias) {
      if (!naVisao(n)) continue;
      if (limite && new Date(n.publicado_em).getTime() < limite) continue;
      if (q && !norm(`${n.titulo} ${n.resumo} ${n.fonte}`).includes(q)) continue;
      const noLugar = estado.bairro ? n.bairros.includes(estado.bairro) : estado.regiao !== 'todas' ? n.regioes.includes(estado.regiao) : (estado.incluirGeral || !n.geral);
      const noAssunto = !estado.assunto || n.assuntos.includes(estado.assunto);
      if (noLugar && noAssunto && n.pauta && (!estado.agenda || n.agenda) && primeira('pautas', n)) c.pautas++;
      if (noLugar && noAssunto && n.agenda && (!estado.pauta || n.pauta) && primeira('agenda', n)) c.agenda++;
      if (estado.pauta && !n.pauta) continue;
      if (estado.agenda && !n.agenda) continue;
      if (estado.agenda && noLugar && noAssunto) {
        if (!estado.tema || n.agenda_temas.includes(estado.tema)) somar(c.formatos, n.agenda, n);
        if (!estado.formato || n.agenda === estado.formato) for (const t of n.agenda_temas) somar(c.temas, t, n);
      }
      if (estado.agenda && estado.formato && n.agenda !== estado.formato) continue;
      if (estado.agenda && estado.tema && !n.agenda_temas.includes(estado.tema)) continue;
      if (noLugar) { if (primeira('noLugar', n)) c.noLugar++; for (const a of n.assuntos) somar(c.assuntos, a, n); }
      if (estado.assunto && !n.assuntos.includes(estado.assunto)) continue;
      if (primeira('total', n)) c.total++;
      if (n.geral && primeira('geral', n)) c.geral++;
      for (const r of n.regioes) somar(c.regioes, r, n);
      for (const b of n.bairros) somar(c.bairros, b, n);
    }
    return c;
  }

  // ---------- render ----------
  function renderRegioes(c) {
    el.regioes.innerHTML = '';
    const todas = document.createElement('button');
    todas.innerHTML = `<span class="ponto" style="--c:var(--geral)"></span>Todas <span class="n">${c.total}</span>`;
    todas.classList.toggle('ativo', estado.regiao === 'todas');
    todas.onclick = () => { estado.regiao = 'todas'; estado.bairro = ''; estado.pagina = 1; render(); };
    el.regioes.appendChild(todas);
    for (const r of cfg.regioes) {
      const b = document.createElement('button');
      b.style.setProperty('--c', r.cor);
      b.innerHTML = `<span class="ponto"></span>${r.nome} <span class="n">${c.regioes[r.id] || 0}</span>`;
      b.classList.toggle('ativo', estado.regiao === r.id);
      b.onclick = () => { estado.regiao = r.id; estado.bairro = ''; estado.pagina = 1; render(); };
      el.regioes.appendChild(b);
    }
    el.regioes.querySelector('.ativo')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  function renderSeletores(c) {
    const r = mapaRegiao.get(estado.regiao);
    const b = estado.bairro ? mapaBairro.get(estado.bairro) : null;
    const corRegiao = b ? mapaRegiao.get(b.regiao)?.cor : r?.cor;
    $('.seletor-valor', el.selBairro).textContent = b ? b.nome : r ? `Toda a região` : 'Todos';
    el.selBairro.classList.toggle('ativo', !!b);
    el.selBairro.style.setProperty('--c', corRegiao || 'var(--primaria)');
    const a = estado.assunto ? mapaAssunto.get(estado.assunto) : null;
    $('.seletor-valor', el.selAssunto).textContent = a ? `${a.emoji || ''} ${a.nome}`.trim() : 'Todos';
    el.selAssunto.classList.toggle('ativo', !!a);
  }

  // ---------- painel de escolha (bairro / assunto) ----------
  let escolhaTipo = 'bairro';
  function opcao(texto, n, ativo, cor, onclick, destaque) {
    const bt = document.createElement('button');
    bt.innerHTML = `${texto}<span class="n">${n}</span>`;
    bt.classList.toggle('ativo', ativo); bt.classList.toggle('vazio', n === 0); bt.classList.toggle('destaque', !!destaque);
    if (cor) bt.style.setProperty('--c', cor);
    bt.onclick = () => { onclick(); el.dlgEscolha.close(); estado.pagina = 1; render(); };
    return bt;
  }
  function grupo(nome, cor) {
    const g = document.createElement('div'); g.className = 'folha-grupo';
    g.innerHTML = `<span class="ponto"></span>${nome}`; if (cor) g.style.setProperty('--c', cor);
    return g;
  }
  function renderEscolha() {
    const c = contar();
    const filtro = norm(el.escolhaBusca.value.trim());
    el.escolhaLista.innerHTML = '';
    if (escolhaTipo === 'bairro') {
      const regioes = estado.regiao === 'todas' ? [...mapaRegiao.values()] : [mapaRegiao.get(estado.regiao)];
      if (!filtro) {
        const topo = document.createElement('div'); topo.className = 'folha-opcoes'; topo.style.marginBottom = '8px';
        if (estado.regiao === 'todas') topo.appendChild(opcao('Toda Florianópolis', c.total, !estado.bairro, null, () => { estado.bairro = ''; }, true));
        else topo.appendChild(opcao(`Toda a região · ${mapaRegiao.get(estado.regiao).nome}`, c.regioes[estado.regiao] || 0, !estado.bairro, mapaRegiao.get(estado.regiao).cor, () => { estado.bairro = ''; }, true));
        el.escolhaLista.appendChild(topo);
      }
      for (const r of regioes) {
        const bairros = [...r.bairros].filter((b) => !filtro || norm(b.nome).includes(filtro))
          .sort((x, y) => (c.bairros[y.id] || 0) - (c.bairros[x.id] || 0) || x.nome.localeCompare(y.nome, 'pt-BR'));
        if (!bairros.length) continue;
        el.escolhaLista.appendChild(grupo(r.nome, r.cor));
        const ops = document.createElement('div'); ops.className = 'folha-opcoes';
        for (const b of bairros) ops.appendChild(opcao(b.nome, c.bairros[b.id] || 0, estado.bairro === b.id, r.cor, () => { estado.regiao = r.id; estado.bairro = b.id; }));
        el.escolhaLista.appendChild(ops);
      }
    } else if (escolhaTipo === 'formato' || escolhaTipo === 'tema') {
      const ehFormato = escolhaTipo === 'formato';
      const mapa = ehFormato ? mapaAgenda : mapaTema; const cont = ehFormato ? c.formatos : c.temas;
      const ops = document.createElement('div'); ops.className = 'folha-opcoes';
      const totalAtual = Object.values(cont).reduce((a, b) => a + b, 0);
      if (!filtro) ops.appendChild(opcao(ehFormato ? 'Todos os formatos' : 'Todos os temas', ehFormato ? totalAtual : c.agenda, ehFormato ? !estado.formato : !estado.tema, null, () => { if (ehFormato) estado.formato = ''; else estado.tema = ''; }, true));
      const lista = [...mapa.values()].filter((a) => !filtro || norm(a.nome).includes(filtro)).sort((x, y) => (cont[y.id] || 0) - (cont[x.id] || 0));
      for (const a of lista) ops.appendChild(opcao(`${a.emoji || ''} ${a.nome}`.trim(), cont[a.id] || 0, ehFormato ? estado.formato === a.id : estado.tema === a.id, null, () => { if (ehFormato) estado.formato = a.id; else estado.tema = a.id; }));
      el.escolhaLista.appendChild(ops);
    } else {
      const ops = document.createElement('div'); ops.className = 'folha-opcoes';
      if (!filtro) ops.appendChild(opcao('Todos os assuntos', c.noLugar, !estado.assunto, null, () => { estado.assunto = ''; }, true));
      const lista = [...mapaAssunto.values()].filter((a) => !filtro || norm(a.nome).includes(filtro)).sort((x, y) => (c.assuntos[y.id] || 0) - (c.assuntos[x.id] || 0));
      for (const a of lista) ops.appendChild(opcao(`${a.emoji || ''} ${a.nome}`.trim(), c.assuntos[a.id] || 0, estado.assunto === a.id, null, () => { estado.assunto = a.id; }));
      el.escolhaLista.appendChild(ops);
    }
    if (!el.escolhaLista.children.length) el.escolhaLista.innerHTML = '<p class="painel-nota">Nada encontrado.</p>';
  }
  function abrirEscolha(tipo) {
    escolhaTipo = tipo;
    const titulos = { bairro: 'Escolher bairro', assunto: 'Escolher assunto', formato: 'Formato do evento', tema: 'Tema do evento' };
    el.escolhaTitulo.textContent = titulos[tipo] || 'Escolher';
    el.escolhaBusca.value = ''; el.escolhaBusca.placeholder = 'Filtrar…';
    renderEscolha();
    el.dlgEscolha.showModal();
    el.escolhaLista.scrollTop = 0;
  }
  el.selBairro.addEventListener('click', () => abrirEscolha('bairro'));
  el.selAssunto.addEventListener('click', () => abrirEscolha('assunto'));
  el.selFormato.addEventListener('click', () => abrirEscolha('formato'));
  el.selTema.addEventListener('click', () => abrirEscolha('tema'));
  el.escolhaBusca.addEventListener('input', renderEscolha);
  el.fecharEscolha.addEventListener('click', () => el.dlgEscolha.close());
  el.dlgEscolha.addEventListener('click', (e) => { if (e.target === el.dlgEscolha) el.dlgEscolha.close(); });

  async function copiarTexto(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch { /* sem permissão: usa o método antigo */ }
    try {
      const ta = document.createElement('textarea'); ta.value = texto; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch { return false; }
  }
  function card(n) {
    const frag = el.tpl.content.cloneNode(true);
    const a = $('.card-link', frag); a.href = n.url;
    const btCarrossel = $('.carrossel', frag);
    btCarrossel.href = linkCarrossel(n);
    btCarrossel.addEventListener('click', (e) => {
      e.stopPropagation();
      if (estado.visao !== 'lote') return;
      // enviada do lote: sai do lote e vai para Arquivadas (o WhatsApp abre normalmente)
      setTimeout(() => {
        lote.remover(n); arquivadas.adicionar(n);
        toast('Enviada ao @Orbis e arquivada', 5000, { rotulo: 'Desfazer', ao: () => { arquivadas.remover(n); lote.adicionar(n); render(); } });
        render();
      }, 300);
    });
    // Copiar o pedido ao Orbis (para colar em qualquer conversa ou grupo)
    const btCopiarCarrossel = $('.copiar-carrossel', frag);
    btCopiarCarrossel.onclick = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const ok = await copiarTexto(textoCarrossel(n));
      if (!ok) { toast('Não consegui copiar; tente de novo'); return; }
      btCopiarCarrossel.classList.add('ok'); $('span', btCopiarCarrossel).textContent = '✓ Copiado';
      setTimeout(() => { btCopiarCarrossel.classList.remove('ok'); $('span', btCopiarCarrossel).textContent = '📋 Copiar link para Carrossel'; }, 1800);
      if (estado.visao === 'lote') {
        toast('Copiado. Cole na conversa com o @Orbis', 6000, { rotulo: 'Marcar enviada', ao: () => {
          lote.remover(n); arquivadas.adicionar(n);
          toast('Marcada como enviada e arquivada', 5000, { rotulo: 'Desfazer', ao: () => { arquivadas.remover(n); lote.adicionar(n); render(); } });
          render();
        } });
      } else toast('Copiado. Cole na conversa com o @Orbis');
    };
    const btLote = $('.addlote', frag);
    $('span', btLote).textContent = estado.visao === 'lote' ? '↩ Tirar do Carrossel em Lote' : '➕ Carrossel em Lote';
    btLote.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (estado.visao === 'lote') executar(acaoTirarLote, 1);
      else executar(acaoLote, -1);
    };
    const btCopiar = $('.copiar', frag);
    btCopiar.onclick = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const ok = await copiarTexto(n.url);
      toast(ok ? 'Link copiado' : 'Não consegui copiar; segure o título para copiar o link');
      if (ok) { btCopiar.classList.add('ok'); btCopiar.lastChild.textContent = ' Copiado'; setTimeout(() => { btCopiar.classList.remove('ok'); btCopiar.lastChild.textContent = ' Copiar link'; }, 1800); }
    };
    const artigo = $('.card', frag);
    const movel = $('.card-movel', frag);
    const fundo = $('.card-fundo', frag);
    const btArquivar = $('.arquivar', frag);
    const btLerDepois = $('.lerdepois', frag);
    // O que cada lado do arrasto faz depende da lista que está aberta
    const acaoArquivar = { rotulo: 'Arquivar', cor: '#ef4444', executar: () => { arquivadas.adicionar(n); toast('Notícia arquivada', 4000, { rotulo: 'Desfazer', ao: () => { tirarDoGrupo(arquivadas, n); render(); } }); } };
    const acaoRestaurar = { rotulo: 'Restaurar', cor: '#10b981', executar: () => { tirarDoGrupo(arquivadas, n); toast('Notícia restaurada'); } };
    const acaoSalvar = { rotulo: 'Ler depois', cor: '#0b5fff', executar: () => { lerDepois.adicionar(n); toast('Guardada em Ler depois', 4000, { rotulo: 'Desfazer', ao: () => { lerDepois.remover(n); render(); } }); } };
    const acaoRemover = { rotulo: 'Devolver', cor: '#64748b', executar: () => { tirarDoGrupo(lerDepois, n); toast('Devolvida à lista principal', 4000, { rotulo: 'Desfazer', ao: () => { lerDepois.adicionar(n); render(); } }); } };
    const acaoLote = { rotulo: 'Carrossel em Lote', cor: '#ca8a04', executar: () => { lote.adicionar(n); toast('Separada para o Carrossel em Lote', 4000, { rotulo: 'Desfazer', ao: () => { lote.remover(n); render(); } }); } };
    const acaoTirarLote = { rotulo: 'Tirar do Carrossel em Lote', cor: '#64748b', executar: () => { tirarDoGrupo(lote, n); toast('Devolvida à lista principal', 4000, { rotulo: 'Desfazer', ao: () => { lote.adicionar(n); render(); } }); } };
    let esquerda = null, direita = null;
    if (estado.visao === 'lote') { esquerda = acaoArquivar; direita = acaoTirarLote; }
    else if (estado.visao === 'arquivadas') { direita = acaoRestaurar; }
    else if (estado.visao === 'lerdepois') { esquerda = acaoArquivar; direita = acaoRemover; }
    else { esquerda = acaoArquivar; direita = acaoSalvar; }
    $('span', btArquivar).textContent = estado.visao === 'arquivadas' ? 'Restaurar' : 'Arquivar';
    $('span', btLerDepois).textContent = estado.visao === 'lerdepois' ? 'Devolver' : 'Ler depois';
    function executar(acao, direcao) {
      if (acao.semSumir) { movel.classList.add('animando'); movel.style.transform = ''; acao.executar(); setTimeout(render, 150); return; }
      movel.classList.add('animando');
      movel.style.transform = `translateX(${direcao > 0 ? '110%' : '-110%'})`; movel.style.opacity = '0';
      setTimeout(() => { acao.executar(); render(); }, 230);
    }
    btArquivar.onclick = (e) => { e.preventDefault(); e.stopPropagation(); executar(estado.visao === 'arquivadas' ? acaoRestaurar : acaoArquivar, estado.visao === 'arquivadas' ? 1 : -1); };
    btLerDepois.onclick = (e) => { e.preventDefault(); e.stopPropagation(); executar(estado.visao === 'lerdepois' ? acaoRemover : acaoSalvar, 1); };
    // arrastar para os lados (celular)
    let x0 = null, y0 = null, dx = 0, modo = null, passou = false, ultimoX = 0, ultimoT = 0, vel = 0;
    const limiar = () => Math.min(90, artigo.offsetWidth * 0.25);
    artigo.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      x0 = ultimoX = e.touches[0].clientX; y0 = e.touches[0].clientY; ultimoT = performance.now();
      dx = 0; vel = 0; modo = null; passou = false; movel.classList.remove('animando');
    }, { passive: true });
    artigo.addEventListener('touchmove', (e) => {
      if (x0 === null) return;
      const x = e.touches[0].clientX, agora = performance.now();
      const mx = x - x0, my = e.touches[0].clientY - y0;
      // decide o sentido do gesto: horizontal ganha empates (antes exigia 30% a mais, e gestos levemente inclinados falhavam)
      if (!modo) { if (Math.abs(mx) < 10 && Math.abs(my) < 10) return; modo = Math.abs(mx) >= Math.abs(my) ? 'h' : 'v'; }
      if (modo !== 'h') return;
      if (agora > ultimoT) vel = (x - ultimoX) / (agora - ultimoT);
      ultimoX = x; ultimoT = agora;
      const acao = mx < 0 ? esquerda : direita;
      dx = acao ? mx : mx * 0.15; // sem ação daquele lado, quase não anda
      if (acao) {
        const pronto = Math.abs(dx) >= limiar();
        fundo.textContent = pronto ? `✓ ${acao.rotulo}` : acao.rotulo;
        fundo.style.background = acao.cor; fundo.style.opacity = pronto ? '1' : '0.75';
        fundo.style.justifyContent = mx < 0 ? 'flex-end' : 'flex-start';
        if (pronto && !passou && navigator.vibrate) { try { navigator.vibrate(10); } catch { /* */ } }
        passou = pronto;
      }
      movel.style.transform = `translateX(${dx}px)`;
    }, { passive: true });
    const soltar = () => {
      if (x0 === null) return;
      const acao = dx < 0 ? esquerda : direita;
      const rapido = Math.abs(vel) > 0.6 && Math.abs(dx) > 40 && Math.sign(vel) === Math.sign(dx); // toque rápido para o lado
      if (modo === 'h' && acao && (Math.abs(dx) >= limiar() || rapido)) executar(acao, dx < 0 ? -1 : 1);
      else { movel.classList.add('animando'); movel.style.transform = ''; }
      if (modo === 'h') { arrastou = true; setTimeout(() => { arrastou = false; }, 400); }
      x0 = y0 = null; modo = null;
    };
    artigo.addEventListener('touchend', soltar, { passive: true });
    // depois de um arrasto, não abre a matéria por engano
    let arrastou = false;
    $('.card-link', artigo).addEventListener('click', (e) => { if (arrastou) { e.preventDefault(); e.stopPropagation(); } });
    artigo.addEventListener('touchcancel', soltar, { passive: true });
    const btCompartilhar = $('.compartilhar', frag);
    if (navigator.share) {
      btCompartilhar.hidden = false;
      btCompartilhar.onclick = async (e) => {
        e.preventDefault(); e.stopPropagation();
        try { await navigator.share({ title: n.titulo, text: `${n.titulo} (${n.fonte})`, url: n.url }); } catch { /* cancelado */ }
      };
    }
    const imagem = n.imagem || (n.versoes || []).map((v) => v.imagem).find(Boolean);
    if (imagem) { const w = $('.card-img', frag); w.hidden = false; const img = $('img', w); img.src = imagem; img.onerror = () => { w.hidden = true; }; }
    if (n.versoes && n.versoes.length) renderVersoes($('.card-versoes', frag), n);
    $('.fonte', frag).textContent = n.fonte || 'Fonte';
    const t = $('time', frag); t.dateTime = n.publicado_em; t.textContent = tempoRelativo(n.publicado_em);
    t.title = new Date(n.publicado_em).toLocaleString('pt-BR');
    $('.titulo', frag).appendChild(destacar(n.titulo, estado.q.trim()));
    if (n.resumo && norm(n.resumo) !== norm(n.titulo)) $('.resumo', frag).appendChild(destacar(n.resumo, estado.q.trim()));
    const tags = $('.tags', frag);
    const regioesComBairro = new Set(n.bairros.map((b) => mapaBairro.get(b)?.regiao));
    for (const rid of n.regioes) {
      if (regioesComBairro.has(rid)) continue;
      const r = mapaRegiao.get(rid); if (!r) continue;
      const s = document.createElement('span'); s.className = 'tag regiao'; s.style.setProperty('--c', r.cor); s.textContent = r.nome; tags.appendChild(s);
    }
    for (const bid of n.bairros) {
      const b = mapaBairro.get(bid); if (!b) continue;
      const s = document.createElement('span'); s.className = 'tag'; s.style.setProperty('--c', mapaRegiao.get(b.regiao)?.cor || 'var(--geral)'); s.textContent = b.nome; tags.appendChild(s);
    }
    if (!n.regioes.length && !n.bairros.length) { const s = document.createElement('span'); s.className = 'tag'; s.textContent = 'Floripa'; tags.appendChild(s); }
    if (n.agenda && mapaAgenda.has(n.agenda)) {
      const a = mapaAgenda.get(n.agenda); const s = document.createElement('span'); s.className = 'tag agenda'; s.textContent = `${a.emoji} ${a.nome}`; tags.appendChild(s);
      for (const tid of n.agenda_temas) { const t = mapaTema.get(tid); if (!t || tid === 'outros') continue; const st = document.createElement('span'); st.className = 'tag tema'; st.textContent = `${t.emoji} ${t.nome}`; tags.appendChild(st); }
    }
    if (n.pauta) { const s = document.createElement('span'); s.className = 'tag pauta'; s.textContent = '📣 Pauta'; s.title = 'A comunidade reclama, cobra ou pede providências'; tags.appendChild(s); }
    for (const aid of n.assuntos) {
      const a = mapaAssunto.get(aid); if (!a) continue;
      const s = document.createElement('span'); s.className = 'tag assunto'; s.textContent = `${a.emoji || ''} ${a.nome}`.trim();
      s.title = `Ver só ${a.nome}`; s.style.cursor = 'pointer';
      s.onclick = (e) => { e.preventDefault(); e.stopPropagation(); estado.assunto = aid; estado.pagina = 1; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      tags.appendChild(s);
    }
    return frag;
  }
  /** Lista das outras versões do mesmo fato (cada veículo pode trazer uma informação diferente). */
  function renderVersoes(caixa, n) {
    const vs = n.versoes;
    const veiculos = [...new Set(vs.map((v) => v.fonte).filter((f) => f && f !== n.fonte))];
    caixa.hidden = false;
    const det = document.createElement('details');
    const sum = document.createElement('summary');
    const nomes = veiculos.slice(0, 3).join(', ') + (veiculos.length > 3 ? ` e mais ${veiculos.length - 3}` : '');
    sum.innerHTML = `<span class="versoes-n">+${vs.length}</span> <span>${vs.length === 1 ? 'outra versão' : 'outras versões'} desta notícia${nomes ? `: <b></b>` : ''}</span>`;
    if (nomes) $('b', sum).textContent = nomes;
    det.appendChild(sum);
    const lista = document.createElement('ul');
    for (const v of vs) {
      const li = document.createElement('li');
      const a = document.createElement('a'); a.href = v.url; a.target = '_blank'; a.rel = 'noopener';
      const meta = document.createElement('span'); meta.className = 'versao-meta';
      meta.textContent = `${v.fonte || 'Fonte'} · ${tempoRelativo(v.publicado_em)}`;
      const tit = document.createElement('span'); tit.className = 'versao-titulo'; tit.appendChild(destacar(v.titulo, estado.q.trim()));
      a.append(meta, tit);
      if (v.resumo && norm(v.resumo) !== norm(v.titulo)) { const r = document.createElement('span'); r.className = 'versao-resumo'; r.textContent = v.resumo; a.appendChild(r); }
      li.appendChild(a);
      const cp = document.createElement('button'); cp.type = 'button'; cp.className = 'versao-copiar'; cp.title = 'Copiar link desta versão'; cp.textContent = '🔗';
      cp.onclick = async (e) => { e.preventDefault(); e.stopPropagation(); toast((await copiarTexto(v.url)) ? `Link do ${v.fonte || 'veículo'} copiado` : 'Não consegui copiar'); };
      li.appendChild(cp);
      lista.appendChild(li);
    }
    det.appendChild(lista);
    // abrir as versões não deve disparar o arrasto do cartão
    det.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    caixa.appendChild(det);
  }
  function cabecalhoGrupo(texto, cor, aoClicar, n) {
    const h = document.createElement('div'); h.className = 'dia' + (aoClicar ? ' grupo-bairro' : '');
    h.innerHTML = `${cor ? `<span class="ponto" style="--c:${cor}"></span>` : ''}<span>${texto}</span>${n !== undefined ? `<span class="n">${n}</span>` : ''}`;
    if (aoClicar) { h.title = 'Ver só este bairro'; h.onclick = aoClicar; }
    return h;
  }
  function renderLista(itens) {
    el.lista.innerHTML = '';
    const mostrar = estado.visao === 'lote' ? itens : itens.slice(0, estado.pagina * PAGINA);
    if (estado.visao === 'lote') {
      mostrar.forEach((n, i) => { const c = card(n); const t = c.querySelector('.titulo'); if (t) t.prepend(`${i + 1}. `); el.lista.appendChild(c); });
    } else if (estado.agenda && !estado.pauta && mostrar.length) {
      // Cursos e eventos: agrupados por tema (ou por formato, quando um tema já foi escolhido)
      const porTema = !estado.tema;
      const grupos = new Map();
      for (const n of mostrar) { const k = porTema ? (n.agenda_temas[0] || 'outros') : n.agenda; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(n); }
      const mapa = porTema ? mapaTema : mapaAgenda;
      const ordem = [...grupos.keys()].sort((a, b) => (a === 'outros') - (b === 'outros') || grupos.get(b).length - grupos.get(a).length);
      for (const k of ordem) {
        const t = mapa.get(k) || { emoji: '📌', nome: 'Outros' }; const lista = grupos.get(k);
        const clique = porTema && k !== 'outros' ? () => { estado.tema = k; estado.pagina = 1; render(); window.scrollTo({ top: 0 }); } : null;
        el.lista.appendChild(cabecalhoGrupo(`${t.emoji} ${t.nome}`, null, clique, lista.length));
        for (const n of lista) el.lista.appendChild(card(n));
      }
    } else if (estado.pauta && !estado.bairro && mostrar.length) {
      // Pautas da comunidade: agrupadas por bairro (a notícia entra no primeiro bairro identificado)
      const grupos = new Map();
      for (const n of mostrar) {
        const bid = n.bairros.find((b) => mapaBairro.has(b)) || '';
        const rid = bid ? mapaBairro.get(bid).regiao : (n.regioes.find((r) => mapaRegiao.has(r)) || '');
        const chave = bid || (rid ? `regiao:${rid}` : 'geral');
        if (!grupos.has(chave)) grupos.set(chave, { bid, rid, itens: [] });
        grupos.get(chave).itens.push(n);
      }
      const ordem = [...grupos.values()].sort((a, b) => (!!b.bid - !!a.bid) || (!!b.rid - !!a.rid) || b.itens.length - a.itens.length || nomeGrupo(a).localeCompare(nomeGrupo(b), 'pt-BR'));
      for (const g of ordem) {
        const r = mapaRegiao.get(g.rid);
        const clique = g.bid ? () => { estado.regiao = g.rid; estado.bairro = g.bid; estado.pagina = 1; render(); window.scrollTo({ top: 0 }); } : null;
        el.lista.appendChild(cabecalhoGrupo(nomeGrupo(g), r ? r.cor : 'var(--geral)', clique, g.itens.length));
        for (const n of g.itens) el.lista.appendChild(card(n));
      }
    } else {
      let diaAtual = '';
      for (const n of mostrar) {
        const d = rotuloDia(n.publicado_em);
        if (d !== diaAtual) { diaAtual = d; el.lista.appendChild(cabecalhoGrupo(d)); }
        el.lista.appendChild(card(n));
      }
    }
    el.vazio.hidden = itens.length > 0;
    el.mais.hidden = mostrar.length >= itens.length;
    if (!itens.length) {
      el.vazioDica.textContent = estado.visao === 'lote'
        ? 'Toque em "➕ Carrossel em Lote" nas notícias para separá-las aqui. Depois envie todas de uma vez ao @Orbis.'
        : estado.visao === 'arquivadas'
        ? 'Arraste uma notícia para a esquerda (ou toque em Arquivar) para guardá-la aqui.'
        : estado.visao === 'lerdepois'
        ? 'Arraste uma notícia para a direita (ou toque em Ler depois) para guardá-la aqui. Daqui, arrastar para a direita devolve à lista e para a esquerda arquiva.'
        : dados.noticias.length
        ? 'Tente outro período, outro bairro ou veja as notícias gerais de Floripa.'
        : 'A primeira coleta ainda não rodou. Em modo servidor ela começa sozinha; no GitHub Pages, aguarde a ação agendada.';
    }
  }
  function nomeGrupo(g) {
    if (g.bid) { const b = mapaBairro.get(g.bid); const r = mapaRegiao.get(g.rid); return `${b.nome}${r ? ` · ${r.nome}` : ''}`; }
    if (g.rid) return `${mapaRegiao.get(g.rid).nome} · sem bairro identificado`;
    return 'Florianópolis · sem bairro identificado';
  }
  function renderBarraLote(itens) {
    el.barraLoteBotoes.innerHTML = '';
    const partes = Math.ceil(itens.length / LOTE_POR_MENSAGEM);
    for (let p = 0; p < partes; p++) {
      const grupo = itens.slice(p * LOTE_POR_MENSAGEM, (p + 1) * LOTE_POR_MENSAGEM);
      const a = document.createElement('a');
      a.href = linkCarrosselLote(grupo, p + 1, partes); a.target = '_blank'; a.rel = 'noopener';
      a.textContent = partes > 1 ? `📤 Enviar parte ${p + 1} de ${partes} (${grupo.length})` : `📤 Enviar Carrossel em Lote ao @Orbis (${grupo.length})`;
      a.addEventListener('click', () => {
        // enviadas: saem do lote e vão para Arquivadas
        setTimeout(() => {
          for (const n of grupo) { lote.remover(n); arquivadas.adicionar(n); }
          toast(`${grupo.length} ${grupo.length === 1 ? 'matéria enviada' : 'matérias enviadas'} ao @Orbis e arquivadas`, 6000, {
            rotulo: 'Desfazer', ao: () => { for (const n of grupo) { arquivadas.remover(n); lote.adicionar(n); } render(); },
          });
          render();
        }, 300);
      });
      el.barraLoteBotoes.appendChild(a);
    }
    const copiar = document.createElement('button'); copiar.type = 'button'; copiar.className = 'copiar-lote';
    copiar.textContent = `📋 Copiar Carrossel em Lote (${itens.length})`;
    copiar.onclick = async () => {
      const ok = await copiarTexto(textoCarrosselLote(itens)); // copiar não tem limite de tamanho: vai tudo numa mensagem só
      if (!ok) { toast('Não consegui copiar; tente de novo'); return; }
      toast(`${itens.length} ${itens.length === 1 ? 'matéria copiada' : 'matérias copiadas'}. Cole na conversa com o @Orbis`, 7000, { rotulo: 'Marcar enviadas', ao: () => {
        for (const n of itens) { lote.remover(n); arquivadas.adicionar(n); }
        toast('Marcadas como enviadas e arquivadas', 5000, { rotulo: 'Desfazer', ao: () => { for (const n of itens) { arquivadas.remover(n); lote.adicionar(n); } render(); } });
        render();
      } });
    };
    el.barraLoteBotoes.appendChild(copiar);
    const limpar = document.createElement('button'); limpar.type = 'button'; limpar.textContent = 'Devolver todas';
    limpar.onclick = () => {
      for (const n of itens) lote.remover(n);
      toast('Carrossel em Lote esvaziado; matérias devolvidas à lista', 5000, { rotulo: 'Desfazer', ao: () => { for (const n of itens) lote.adicionar(n); render(); } });
      render();
    };
    el.barraLoteBotoes.appendChild(limpar);
  }
  function render() {
    gravarHash();
    if (precisaAntigas()) garantirAntigas();
    const c = contar();
    renderRegioes(c);
    renderSeletores(c);
    el.btnArquivadas.classList.toggle('ativo', estado.visao === 'arquivadas');
    $('.n', el.btnArquivadas).textContent = new Set(dados.noticias.filter(estaArquivada).map(chaveGrupo)).size;
    const doLote = itensDoLote();
    el.btnLote.classList.toggle('ativo', estado.visao === 'lote');
    $('.n', el.btnLote).textContent = doLote.length;
    el.barraLote.hidden = estado.visao !== 'lote' || !doLote.length;
    if (estado.visao === 'lote' && doLote.length) renderBarraLote(doLote);
    el.btnLerDepois.classList.toggle('ativo', estado.visao === 'lerdepois');
    $('.n', el.btnLerDepois).textContent = new Set(dados.noticias.filter((n) => noGrupo(lerDepois, n) && !estaArquivada(n)).map(chaveGrupo)).size;
    el.btnPautas.classList.toggle('ativo', estado.pauta);
    $('.n', el.btnPautas).textContent = c.pautas;
    el.btnAgenda.classList.toggle('ativo', estado.agenda);
    $('.n', el.btnAgenda).textContent = c.agenda;
    el.subAgenda.hidden = !estado.agenda;
    const f = estado.formato ? mapaAgenda.get(estado.formato) : null; const t = estado.tema ? mapaTema.get(estado.tema) : null;
    $('.seletor-valor', el.selFormato).textContent = f ? `${f.emoji} ${f.nome}` : 'Todos'; el.selFormato.classList.toggle('ativo', !!f);
    $('.seletor-valor', el.selTema).textContent = t ? `${t.emoji} ${t.nome}` : 'Todos'; el.selTema.classList.toggle('ativo', !!t);
    el.rotuloGeral.hidden = estado.regiao !== 'todas' || estado.visao !== 'normal';
    const itens = filtrar();
    const onde = estado.bairro ? mapaBairro.get(estado.bairro)?.nome : estado.regiao === 'todas' ? 'Florianópolis' : mapaRegiao.get(estado.regiao)?.nome;
    const assuntoNome = estado.assunto ? mapaAssunto.get(estado.assunto)?.nome : '';
    el.contagem.textContent = `${itens.length} ${itens.length === 1 ? 'notícia' : 'notícias'}${estado.visao === 'arquivadas' ? (itens.length === 1 ? ' arquivada' : ' arquivadas') : estado.visao === 'lerdepois' ? ' para ler depois' : estado.visao === 'lote' ? ' no Carrossel em Lote' : ''}${estado.visao === 'lote' ? '' : ` · ${onde}`}${estado.pauta ? ' · Pautas da comunidade' : ''}${estado.agenda ? ' · Cursos e eventos' : ''}${estado.agenda && estado.formato ? ` · ${mapaAgenda.get(estado.formato)?.nome}` : ''}${estado.agenda && estado.tema ? ` · ${mapaTema.get(estado.tema)?.nome}` : ''}${assuntoNome ? ` · ${assuntoNome}` : ''}${estado.q ? ` · “${estado.q}”` : ''}`;
    if (carregandoAntigas) el.contagem.textContent += ' · carregando as mais antigas…';
    renderLista(itens);
  }
  let toastTimer;
  function toast(msg, ms = 2200, acao = null) {
    el.toastTexto.textContent = msg; el.toast.hidden = false;
    el.toastAcao.hidden = !acao;
    if (acao) { el.toastAcao.textContent = acao.rotulo; el.toastAcao.onclick = () => { el.toast.hidden = true; acao.ao(); }; }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.toast.hidden = true; }, ms);
  }
  // selo no topo: "Atualizado há X" (laranja quando a última coleta passou de 3 horas)
  function renderSelo() {
    if (!dados.gerado_em) { el.selo.hidden = true; return; }
    const d = new Date(dados.gerado_em);
    const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60e3));
    const txt = min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 48 * 60 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} dias`;
    el.selo.textContent = `Atualizado ${txt}`;
    el.selo.title = `Última coleta: ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    el.selo.classList.toggle('atrasado', min > 180);
    el.selo.hidden = false;
  }
  setInterval(() => { if (!document.hidden) renderSelo(); }, 60e3);
  function renderRodape() {
    el.versao.textContent = `app v${APP_VERSAO}`;
    if (dados.gerado_em) {
      const d = new Date(dados.gerado_em);
      el.atualizado.textContent = `Atualizado ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    }
    renderSelo();
    if (status && status.fontes) {
      const ok = status.fontes.filter((f) => !f.erro).length;
      el.fontesOk.textContent = `${ok}/${status.fontes.length} fontes respondendo`;
    }
  }
  function renderFontes() {
    el.listaFontes.innerHTML = '';
    if (!status || !status.fontes || !status.fontes.length) { el.listaFontes.innerHTML = '<p class="painel-nota">Nenhuma coleta registrada ainda.</p>'; return; }
    const fontes = [...status.fontes].sort((a, b) => (b.total_itens || 0) - (a.total_itens || 0));
    for (const f of fontes) {
      const div = document.createElement('div');
      div.className = 'fonte-linha' + (f.erro ? (f.falhas_seguidas >= 8 ? ' pausada' : ' erro') : '');
      const rel = f.ultimo_ok ? tempoRelativo(f.ultimo_ok) : '';
      const quando = f.ultimo_ok ? (rel === 'agora' ? 'respondeu agora' : /^\d/.test(rel) ? `ok há ${rel}` : `ok em ${rel}`) : 'nunca respondeu';
      const detalhe = f.erro ? `${f.falhas_seguidas >= 8 ? 'pausada' : 'erro'}: ${f.erro} · ${quando}` : `${quando} · ${f.itens_ultima || 0} itens na última coleta`;
      div.innerHTML = `<span class="status"></span><div><div>${f.nome}${f.site ? ` <a href="${f.site}" target="_blank" rel="noopener" style="color:var(--texto-2)">↗</a>` : ''}</div><small>${detalhe}</small></div><div class="num">${f.total_itens || 0}<small>notícias</small></div>`;
      el.listaFontes.appendChild(div);
    }
  }

  // ---------- resumo do dia ----------
  let resumo = null;
  function textoDoResumo(r) {
    const data = new Date(r.gerado_em).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    const linha = (x) => {
      const onde = x.bairros.map((b) => mapaBairro.get(b)?.nome).filter(Boolean).slice(0, 2).join(', ');
      const mais = x.veiculos.length > 1 ? ` (+${x.veiculos.length - 1} veículos)` : '';
      return `• ${x.titulo}${onde ? ` — ${onde}` : ''}${mais}\n  ${x.url}`;
    };
    const partes = [`📰 *Resumo do dia em Floripa · ${data}*`, ''];
    if (r.destaques.length) { partes.push('*🔥 Destaques*'); r.destaques.slice(0, 5).forEach((x) => partes.push(linha(x))); partes.push(''); }
    for (const g of r.regioes) { if (!g.itens.length) continue; partes.push(`*📍 ${g.nome}*`); g.itens.slice(0, 3).forEach((x) => partes.push(linha(x))); partes.push(''); }
    return partes.join('\n').trim();
  }
  function itemResumo(x) {
    const a = document.createElement('a'); a.className = 'resumo-item'; a.href = x.url; a.target = '_blank'; a.rel = 'noopener';
    if (x.imagem) { const img = document.createElement('img'); img.src = x.imagem; img.alt = ''; img.loading = 'lazy'; img.onerror = () => img.remove(); a.appendChild(img); }
    const corpo = document.createElement('div');
    const t = document.createElement('strong'); t.textContent = x.titulo;
    const onde = x.bairros.map((b) => mapaBairro.get(b)?.nome).filter(Boolean).slice(0, 2).join(', ');
    const m = document.createElement('small');
    m.textContent = [x.fonte, x.veiculos.length > 1 ? `+${x.veiculos.length - 1} veículos` : '', onde, tempoRelativo(x.publicado_em)].filter(Boolean).join(' · ');
    corpo.append(t, m); a.appendChild(corpo);
    return a;
  }
  async function abrirResumo() {
    el.resumoCorpo.innerHTML = '<p class="painel-nota">Carregando…</p>';
    el.dlgResumo.showModal();
    try { resumo = await carregarJson('api/resumo.json'); } catch { el.resumoCorpo.innerHTML = '<p class="painel-nota">O resumo ainda não foi gerado. Ele sai na próxima coleta.</p>'; return; }
    el.resumoCorpo.innerHTML = '';
    const nota = document.createElement('p'); nota.className = 'painel-nota';
    nota.textContent = `${resumo.total} ${resumo.total === 1 ? 'fato' : 'fatos'} nas últimas ${resumo.horas} horas. No topo, o que mais veículos noticiaram.`;
    el.resumoCorpo.appendChild(nota);
    const secao = (titulo, itens, cor) => {
      if (!itens.length) return;
      el.resumoCorpo.appendChild(cabecalhoGrupo(titulo, cor));
      for (const x of itens) el.resumoCorpo.appendChild(itemResumo(x));
    };
    secao('🔥 Destaques', resumo.destaques);
    for (const g of resumo.regioes) secao(g.nome, g.itens, g.cor);
    if (!resumo.total) el.resumoCorpo.insertAdjacentHTML('beforeend', '<p class="painel-nota">Nenhuma notícia nas últimas 24 horas.</p>');
  }
  el.btnResumo.addEventListener('click', abrirResumo);
  el.fecharResumo.addEventListener('click', () => el.dlgResumo.close());
  el.dlgResumo.addEventListener('click', (e) => { if (e.target === el.dlgResumo) el.dlgResumo.close(); });
  el.copiarResumo.addEventListener('click', async () => {
    if (!resumo) return;
    toast((await copiarTexto(textoDoResumo(resumo))) ? 'Resumo copiado. Cole no WhatsApp, Telegram ou Instagram' : 'Não consegui copiar; tente de novo', 4000);
  });

  // ---------- carregamento ----------
  async function carregarJson(url) {
    const r = await fetch(`${url}?_=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
    return r.json();
  }
  // Notícias de mais de 3 dias ficam em antigas.json e só são baixadas quando precisa (período maior,
  // Arquivadas, Ler depois, Lote): o app abre bem mais rápido, principalmente no 4G.
  const preparar = (x) => ({ ...x, regioes: x.regioes || [], bairros: x.bairros || [], assuntos: x.assuntos || [], pauta: !!x.pauta, agenda: x.agenda || '', agenda_temas: x.agenda_temas || [] });
  const ordenar = (lista) => lista.sort((x, y) => (y.publicado_em || '').localeCompare(x.publicado_em || ''));
  let recentes = [];
  let antigas = null; let carregandoAntigas = null;
  const horasRecentes = () => dados.horas || 72;
  const precisaAntigas = () => estado.visao !== 'normal' || !estado.horas || estado.horas > horasRecentes();
  function garantirAntigas() {
    if (antigas || carregandoAntigas || !dados.total_antigas) return carregandoAntigas;
    el.contagem.textContent = 'Carregando notícias mais antigas…';
    carregandoAntigas = carregarJson('api/antigas.json')
      .then((a) => { antigas = (a.noticias || []).map(preparar); })
      .catch(() => { antigas = []; toast('Não consegui carregar as notícias mais antigas'); })
      .finally(() => {
        carregandoAntigas = null;
        dados.noticias = ordenar(recentes.concat(antigas || []));
        montarGrupos(); render();
      });
    return carregandoAntigas;
  }
  async function carregar() {
    el.btnAtualizar.classList.add('girando');
    try {
      const [b, n, s] = await Promise.all([
        carregarJson('api/bairros.json').catch(() => cfg),
        carregarJson('api/noticias.json').catch(() => ({ noticias: [], contagem: {} })),
        carregarJson('api/status.json').catch(() => null),
      ]);
      cfg = b; dados = n; status = s;
      const tinhaAntigas = !!antigas; antigas = null;
      mapaRegiao.clear(); mapaBairro.clear(); mapaAssunto.clear();
      for (const r of cfg.regioes || []) { mapaRegiao.set(r.id, r); for (const bb of r.bairros) mapaBairro.set(bb.id, { ...bb, regiao: r.id }); }
      for (const a of cfg.assuntos || []) mapaAssunto.set(a.id, a);
      mapaAgenda.clear(); for (const a of cfg.agenda || []) mapaAgenda.set(a.id, a);
      mapaTema.clear(); for (const a of cfg.agenda_temas || []) mapaTema.set(a.id, a);
      recentes = (dados.noticias || []).map(preparar);
      dados.noticias = ordenar([...recentes]);
      montarGrupos();
      lerHash();
      if (tinhaAntigas) garantirAntigas();
      sincronizarControles();
      render();
      renderRodape();
    } finally {
      el.btnAtualizar.classList.remove('girando');
    }
  }
  function sincronizarControles() {
    for (const b of el.periodo.querySelectorAll('button')) b.classList.toggle('ativo', Number(b.dataset.h) === estado.horas);
    el.incluirGeral.checked = estado.incluirGeral;
  }

  // ---------- eventos ----------
  let tmr;
  el.busca.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(() => { estado.q = el.busca.value; estado.pagina = 1; render(); }, 180); });
  el.periodo.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; estado.horas = Number(b.dataset.h); estado.pagina = 1; sincronizarControles(); render(); });
  const btnTopo = $('#btn-topo');
  btnTopo.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('scroll', () => { btnTopo.classList.toggle('visivel', window.scrollY > 400); }, { passive: true });
  el.btnAgenda.addEventListener('click', () => { estado.agenda = !estado.agenda; if (!estado.agenda) { estado.formato = ''; estado.tema = ''; } estado.pagina = 1; render(); });
  el.btnPautas.addEventListener('click', () => { estado.pauta = !estado.pauta; estado.pagina = 1; render(); });
  el.btnArquivadas.addEventListener('click', () => { estado.visao = estado.visao === 'arquivadas' ? 'normal' : 'arquivadas'; estado.pagina = 1; render(); window.scrollTo({ top: 0 }); });
  el.btnLote.addEventListener('click', () => { estado.visao = estado.visao === 'lote' ? 'normal' : 'lote'; estado.pagina = 1; render(); window.scrollTo({ top: 0 }); });
  el.btnLerDepois.addEventListener('click', () => { estado.visao = estado.visao === 'lerdepois' ? 'normal' : 'lerdepois'; estado.pagina = 1; render(); window.scrollTo({ top: 0 }); });
  el.incluirGeral.addEventListener('change', () => { estado.incluirGeral = el.incluirGeral.checked; estado.pagina = 1; render(); });
  el.mais.addEventListener('click', () => { estado.pagina++; render(); });
  async function atualizarTudo() {
    // Em modo servidor, pede uma coleta nova; em modo estático só recarrega o JSON.
    try { await fetch('api/coletar', { method: 'GET' }); } catch { /* estático */ }
    const antes = dados.gerado_em;
    const total = dados.noticias.length;
    await carregar();
    verificarNovaVersao();
    if (dados.gerado_em !== antes || dados.noticias.length !== total) toast(`Notícias atualizadas (${dados.noticias.length})`);
    else toast('Você já está com a lista mais recente');
  }
  el.btnAtualizar.addEventListener('click', atualizarTudo);

  // ---------- puxar para baixo para atualizar (celular) ----------
  (() => {
    const LIMIAR = 70;
    let y0 = null; let x0 = null; let puxando = false; let dist = 0; let ocupado = false;
    const topoDaPagina = () => (window.scrollY || document.documentElement.scrollTop) <= 0;
    document.addEventListener('touchstart', (e) => {
      if (ocupado || !topoDaPagina() || e.touches.length !== 1 || el.dlg.open || el.dlgEscolha.open) { y0 = null; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; puxando = false; dist = 0;
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (y0 === null || ocupado) return;
      const dy = e.touches[0].clientY - y0;
      const dxp = Math.abs(e.touches[0].clientX - x0);
      if (!puxando && dxp > 10 && dxp > dy) { y0 = null; return; } // gesto horizontal: é o arquivar
      if (dy <= 0 || !topoDaPagina()) { if (puxando) soltar(false); y0 = dy <= 0 ? y0 : null; return; }
      puxando = true;
      dist = Math.min(dy * 0.5, 110);
      el.puxar.classList.add('visivel');
      el.puxar.classList.toggle('pronto', dist >= LIMIAR);
      el.puxarTexto.textContent = dist >= LIMIAR ? 'Solte para atualizar' : 'Puxe para atualizar';
      el.puxar.style.transform = `translateY(${dist}px)`;
    }, { passive: true });
    async function soltar(disparar) {
      const foiPronto = dist >= LIMIAR;
      y0 = null; puxando = false;
      if (disparar && foiPronto) {
        ocupado = true;
        el.puxar.classList.add('carregando'); el.puxar.classList.remove('pronto');
        el.puxarTexto.textContent = 'Atualizando…';
        el.puxar.style.transform = `translateY(${LIMIAR}px)`;
        try { await atualizarTudo(); } finally {
          el.puxar.classList.remove('carregando', 'visivel'); el.puxar.style.transform = '';
          ocupado = false;
        }
        return;
      }
      el.puxar.classList.remove('visivel', 'pronto'); el.puxar.style.transform = ''; dist = 0;
    }
    document.addEventListener('touchend', () => { if (puxando) soltar(true); else y0 = null; }, { passive: true });
    document.addEventListener('touchcancel', () => { if (puxando) soltar(false); y0 = null; }, { passive: true });
  })();
  el.btnFontes.addEventListener('click', () => { renderFontes(); el.dlg.showModal(); });
  el.fecharFontes.addEventListener('click', () => el.dlg.close());
  el.dlg.addEventListener('click', (e) => { if (e.target === el.dlg) el.dlg.close(); });
  window.addEventListener('hashchange', () => { lerHash(); sincronizarControles(); render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    verificarNovaVersao();
    if (dados.gerado_em && Date.now() - new Date(dados.gerado_em).getTime() > 10 * 60e3) carregar();
  });
  setInterval(() => { if (!document.hidden) carregar(); }, 15 * 60e3);

  // ---------- nova versão do app ----------
  // O service worker novo se ativa sozinho; a página recarrega uma vez para usar o código novo.
  let registro = null;
  let recarregando = false;
  function mostrarAvisoVersao(sw) {
    el.avisoVersao.hidden = false;
    el.btnVersao.onclick = () => { el.btnVersao.textContent = 'Atualizando…'; sw.postMessage({ tipo: 'ATIVAR' }); };
    sw.postMessage({ tipo: 'ATIVAR' }); // ativa sem esperar o toque
  }
  function verificarNovaVersao() {
    if (registro) registro.update().catch(() => {});
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      registro = reg;
      if (reg.waiting && navigator.serviceWorker.controller) mostrarAvisoVersao(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const novo = reg.installing;
        if (!novo) return;
        novo.addEventListener('statechange', () => {
          if (novo.state === 'installed' && navigator.serviceWorker.controller) mostrarAvisoVersao(novo);
        });
      });
      verificarNovaVersao();
      setInterval(verificarNovaVersao, 15 * 60e3);
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recarregando) return; recarregando = true; location.reload();
    });
  }
  // ---------- tela de senha (proteção simples, só na interface) ----------
  const CHAVE_ACESSO = 'fpb-acesso';
  async function sha256(texto) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function verificarAcesso() {
    let acesso = null;
    try { acesso = await carregarJson('api/acesso.json'); } catch { return true; }
    if (!acesso || !acesso.ativo || !acesso.hash) return true;
    let lembrado = '';
    try { lembrado = localStorage.getItem(CHAVE_ACESSO) || ''; } catch { /* sem armazenamento */ }
    if (lembrado === acesso.hash) { mostrarSair(); return true; }
    if (!window.isSecureContext || !crypto.subtle) { alert('A tela de senha precisa de HTTPS.'); return true; }
    return new Promise((resolver) => {
      const portao = $('#portao'); const form = $('#portao-form'); const campo = $('#portao-senha'); const erro = $('#portao-erro');
      document.body.classList.add('bloqueado'); portao.hidden = false; setTimeout(() => campo.focus(), 50);
      let tentativas = 0;
      form.onsubmit = async (e) => {
        e.preventDefault();
        const hash = await sha256(acesso.sal + campo.value.normalize('NFC'));
        if (hash === acesso.hash) {
          try { localStorage.setItem(CHAVE_ACESSO, hash); } catch { /* sem armazenamento */ }
          portao.hidden = true; document.body.classList.remove('bloqueado'); mostrarSair(); resolver(true);
        } else {
          tentativas++; erro.hidden = false; campo.value = ''; campo.disabled = true;
          form.classList.add('tremer'); setTimeout(() => form.classList.remove('tremer'), 350);
          setTimeout(() => { campo.disabled = false; campo.focus(); }, Math.min(1000 * tentativas, 8000));
        }
      };
    });
  }
  function mostrarSair() {
    const sair = $('#sair'); sair.hidden = false;
    sair.onclick = (e) => { e.preventDefault(); try { localStorage.removeItem(CHAVE_ACESSO); } catch { /* */ } location.reload(); };
  }
  verificarAcesso().then(() => carregar()).catch((e) => { el.contagem.textContent = `Não consegui carregar as notícias: ${e.message}`; });
})();
