'use strict';
/**
 * Agrupa notícias sobre o mesmo fato vindas de veículos diferentes.
 * Nada é descartado: cada versão continua existindo, só ganha o mesmo `grupo`, e o app mostra o grupo
 * num cartão só com todas as versões (cada jornal pode trazer uma informação que o outro não tem).
 *
 * Critério: títulos com muitas palavras em comum (comparando os 5 primeiros caracteres de cada palavra,
 * para "pausa"/"pausadas" casarem), publicados com até 36 h de diferença.
 */
const { normalizar } = require('./util');

const PARADAS = new Set(('a o as os um uma uns umas de da do das dos em na no nas nos por pela pelo pelas pelos para pra com sem sob sobre ' +
  'e ou que se ao aos à às é são foi ser vai vão tem têm mais menos muito muita como quando onde qual quais seu sua seus suas ' +
  'ja já após apos ate até entre contra desde durante este esta esse essa isso isto aquele aquela hoje ontem amanha amanhã ' +
  'florianopolis floripa capital catarinense sc santa catarina ilha cidade veja saiba confira video videos fotos edicao ' +
  'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro ' +
  'segunda terca quarta quinta sexta sabado domingo feira semana dia dias').split(' ').map(normalizar));

const JANELA_MS = 36 * 3600e3;
const MIN_COMUNS = 4;
const MIN_PROPORCAO = 0.6;

function tokens(titulo) {
  const vistos = new Set();
  for (const w of normalizar(titulo).replace(/[^a-z0-9 ]+/g, ' ').split(' ')) {
    if (!w || PARADAS.has(w)) continue;
    if (/^\d+$/.test(w)) { if (w.length >= 3 && !/^(19|20)\d\d$/.test(w)) vistos.add(w); continue; } // dia, mês e ano não contam
    if (w.length < 3) continue;
    vistos.add(w.slice(0, 5));
  }
  return vistos;
}

function parecidas(a, b) {
  let comuns = 0;
  for (const t of a) if (b.has(t)) comuns++;
  const menor = Math.min(a.size, b.size);
  if (!menor) return false;
  // títulos muito curtos ("Florianópolis, 3 de dezembro") não dão base para comparar
  return menor >= 3 && comuns >= Math.min(MIN_COMUNS, menor) && comuns / menor >= MIN_PROPORCAO;
}

const nomeFonte = (n) => normalizar(n.fonte || n.fonte_nome || '').replace(/[^a-z0-9]/g, '');

/**
 * @param {Array<{id:string,titulo:string,publicado_em:string,fonte?:string,fonte_nome?:string}>} noticias
 * @returns {Map<string,string>} id da notícia -> id do grupo (o id da versão mais antiga). Só inclui quem tem par.
 */
function agrupar(noticias) {
  const itens = noticias.map((n) => ({ n, t: tokens(n.titulo), ms: new Date(n.publicado_em).getTime() || 0, f: nomeFonte(n) }))
    .sort((a, b) => a.ms - b.ms);
  // Cada grupo tem uma notícia-referência (a primeira a sair). Uma nova versão só entra se for parecida
  // com a referência: assim o grupo não "escorrega" de um assunto para outro por tabela.
  const grupos = []; // { ref, membros, fontes:Set }
  const indice = new Map(); // palavra -> grupos cuja referência tem a palavra
  for (const x of itens) {
    const vistos = new Set();
    let escolhido = null; let melhor = 0;
    for (const t of x.t) {
      for (const g of indice.get(t) || []) {
        if (vistos.has(g)) continue; vistos.add(g);
        if (x.ms - g.ref.ms > JANELA_MS) continue;
        if (g.fontes.has(x.f) && g.ref.f === x.f) continue; // mesma fonte da referência: outra matéria do mesmo veículo
        if (!parecidas(x.t, g.ref.t)) continue;
        let comuns = 0; for (const w of x.t) if (g.ref.t.has(w)) comuns++;
        if (comuns > melhor) { melhor = comuns; escolhido = g; }
      }
    }
    if (escolhido) { escolhido.membros.push(x); if (x.f) escolhido.fontes.add(x.f); continue; }
    const g = { ref: x, membros: [x], fontes: new Set(x.f ? [x.f] : []) };
    grupos.push(g);
    for (const t of x.t) { if (!indice.has(t)) indice.set(t, []); indice.get(t).push(g); }
  }
  const grupo = new Map();
  for (const g of grupos) {
    if (g.membros.length < 2) continue;
    for (const x of g.membros) grupo.set(x.n.id, g.ref.n.id);
  }
  return grupo;
}

module.exports = { agrupar, tokens, parecidas };
