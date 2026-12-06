'use strict';
/**
 * Manda as notícias novas para canais do Telegram, cada canal com seu filtro (bairro, região, assunto, pautas).
 * Só roda se existir o token do bot (variável TELEGRAM_BOT_TOKEN) e algum canal ativo em src/telegram.json.
 * Notícias agrupadas (o mesmo fato em vários veículos) viram uma mensagem só, com os outros veículos listados.
 */
const { espacador } = require('./util');
const { montarResumo, textoResumo } = require('./resumo');

const MAX_GRUPOS_LEMBRADOS = 400;
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function passaFiltro(n, filtro = {}) {
  const tem = (lista) => Array.isArray(lista) && lista.length > 0;
  if (tem(filtro.regioes) && !filtro.regioes.some((r) => (n.regioes || []).includes(r))) return false;
  if (tem(filtro.bairros) && !filtro.bairros.some((b) => (n.bairros || []).includes(b))) return false;
  if (tem(filtro.assuntos) && !filtro.assuntos.some((a) => (n.assuntos || []).includes(a))) return false;
  if (filtro.pautas && !n.pauta) return false;
  return true;
}

function mensagem(n, versoes, nomesBairro) {
  const onde = (n.bairros || []).map((b) => nomesBairro.get(b)).filter(Boolean).slice(0, 3).join(', ');
  const outros = versoes.filter((v) => v.id !== n.id);
  let txt = `<b>${esc(n.titulo)}</b>\n`;
  txt += [onde ? `📍 ${esc(onde)}` : '', `📰 ${esc(n.fonte || 'Fonte')}`].filter(Boolean).join(' · ') + '\n';
  txt += `<a href="${esc(n.url)}">Ler a matéria</a>`;
  if (outros.length) {
    txt += '\n\nTambém noticiado por:\n' + outros.slice(0, 6).map((v) => `• <a href="${esc(v.url)}">${esc(v.fonte || 'outro veículo')}</a>`).join('\n');
    if (outros.length > 6) txt += `\n• e mais ${outros.length - 6}`;
  }
  return txt;
}

function horaBrasilia(agora) {
  const p = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(agora));
  const v = (t) => p.find((x) => x.type === t)?.value;
  return { hora: Number(v('hour')) % 24, dia: `${v('year')}-${v('month')}-${v('day')}` };
}

/**
 * @param {object} p
 * @param {Array} p.noticias  notícias exportadas (com grupo)
 * @param {object} p.cfgTelegram conteúdo de telegram.json
 * @param {object} p.cfgBairros  resumo de bairros (regioes/bairros)
 * @param {(chave:string, valor?:any)=>any} p.meta  estado persistente
 * @param {string} p.token
 * @param {Function} [p.enviar]  (para testes) envia {chat_id,text}
 */
async function enviarTelegram({ noticias, cfgTelegram, cfgBairros, meta, token, enviar, log = console.log, agora = Date.now() }) {
  const canais = (cfgTelegram.canais || []).filter((c) => c.ativo && c.chat);
  if (!token || !canais.length) return { enviadas: 0 };
  const aguardar = espacador(1100); // o Telegram aceita ~1 mensagem por segundo por canal
  const mandar = enviar || (async (corpo) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parse_mode: 'HTML', disable_web_page_preview: false, ...corpo }),
    });
    if (!r.ok) throw new Error(`Telegram HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  });
  const nomesBairro = new Map();
  for (const r of cfgBairros.regioes || []) for (const b of r.bairros || []) nomesBairro.set(b.id, b.nome);
  const porGrupo = new Map();
  for (const n of noticias) { const k = n.grupo || n.id; if (!porGrupo.has(k)) porGrupo.set(k, []); porGrupo.get(k).push(n); }
  const agoraIso = new Date(agora).toISOString();
  let total = 0;
  for (const c of canais) {
    const chave = `tg:${c.chat}`;
    const desde = meta(`${chave}:desde`);
    let lembrados = [];
    try { lembrados = JSON.parse(meta(`${chave}:grupos`) || '[]'); } catch { /* */ }
    const jaFoi = new Set(lembrados);
    try {
      if (!desde) {
        // primeira vez: não despeja o acumulado no canal, começa daqui para frente
        meta(`${chave}:desde`, agoraIso);
        log(`telegram ${c.chat}: canal ligado; as próximas notícias novas serão enviadas`);
      } else {
        const limitePub = agora - 12 * 3600e3;
        const novas = noticias
          .filter((n) => (n.coletado_em || '') > desde && new Date(n.publicado_em).getTime() >= limitePub && passaFiltro(n, c.filtro) && !jaFoi.has(n.grupo || n.id))
          .sort((a, b) => (a.publicado_em || '').localeCompare(b.publicado_em || ''));
        const vistosAgora = new Set();
        let enviadas = 0;
        for (const n of novas) {
          const k = n.grupo || n.id;
          if (vistosAgora.has(k)) continue;
          if (enviadas >= (c.max_por_coleta || 10)) break;
          vistosAgora.add(k);
          await aguardar();
          await mandar({ chat_id: c.chat, text: mensagem(n, porGrupo.get(k) || [n], nomesBairro) });
          jaFoi.add(k); lembrados.push(k); enviadas++;
        }
        meta(`${chave}:desde`, agoraIso);
        if (enviadas) log(`telegram ${c.chat}: ${enviadas} notícias enviadas`);
        total += enviadas;
      }
      if (c.resumo_diario) {
        const { hora, dia } = horaBrasilia(agora);
        if (hora >= (c.hora_resumo ?? 7) && meta(`${chave}:resumo`) !== dia) {
          const filtradas = noticias.filter((n) => passaFiltro(n, c.filtro));
          let texto = textoResumo(montarResumo(filtradas, cfgBairros, agora), cfgBairros, { html: true });
          if (texto.length > 4000) texto = textoResumo(montarResumo(filtradas, cfgBairros, agora), cfgBairros, { html: true, limitePorRegiao: 1 }).slice(0, 4000);
          await aguardar();
          await mandar({ chat_id: c.chat, text: texto, disable_web_page_preview: true });
          meta(`${chave}:resumo`, dia);
          log(`telegram ${c.chat}: resumo do dia enviado`);
        }
      }
    } catch (e) {
      log(`telegram ${c.chat}: falhou (${e.message})`);
    } finally {
      // lembra o que já foi, mesmo se a falha veio no meio: assim nada é mandado duas vezes
      meta(`${chave}:grupos`, JSON.stringify(lembrados.slice(-MAX_GRUPOS_LEMBRADOS)));
    }
  }
  return { enviadas: total };
}

module.exports = { enviarTelegram, passaFiltro, mensagem };
