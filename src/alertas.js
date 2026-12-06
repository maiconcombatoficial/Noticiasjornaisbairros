'use strict';
/**
 * Aviso de fonte quebrada: depois de cada coleta, abre uma "issue" no GitHub para cada fonte que está falhando
 * (ou voltando vazia) há horas seguidas, e fecha sozinha quando ela volta a funcionar.
 * O GitHub manda e-mail ao dono do repositório quando a issue é aberta.
 *
 * Roda no GitHub Actions (precisa de GITHUB_TOKEN e GITHUB_REPOSITORY). Em qualquer outro lugar não faz nada.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROTULO = 'fonte-com-problema';
const FALHAS_PARA_AVISAR = 6;  // ~3 h com coleta a cada 30 min
const VAZIAS_PARA_AVISAR = 12; // ~6 h trazendo zero itens (feed mudou de endereço, busca não acha nada...)

function problemas(status) {
  return (status.fontes || [])
    .filter((f) => !String(f.fonte_id).startsWith('gnews-bairro-')) // buscas por bairro em rodízio: vazio é normal
    .filter((f) => (f.falhas_seguidas || 0) >= FALHAS_PARA_AVISAR || (f.vazias_seguidas || 0) >= VAZIAS_PARA_AVISAR);
}

const marca = (id) => `[fonte:${id}]`;
const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'nunca');

function corpo(f, dono) {
  const falhando = (f.falhas_seguidas || 0) >= FALHAS_PARA_AVISAR;
  const linhas = [
    `${dono ? `@${dono} ` : ''}a fonte **${f.nome}** ${falhando ? `falhou nas últimas ${f.falhas_seguidas} coletas seguidas` : `voltou vazia (0 notícias) nas últimas ${f.vazias_seguidas} coletas seguidas`}.`,
    '',
    `- Tipo: ${f.tipo === 'gnews' ? 'busca no Google Notícias' : 'feed RSS do portal'}`,
    f.erro ? `- Erro: \`${f.erro}\`` : null,
    `- Última vez que funcionou: ${quando(f.ultimo_ok)}`,
    f.site ? `- Site: ${f.site}` : null,
    '',
    '**O que costuma resolver**',
    falhando
      ? '- `HTTP 404` ou "não parece um feed": o portal mudou o endereço do feed. Abra o site e procure o novo link do RSS (costuma ser `/feed/`).\n- `HTTP 403`/`429`: o portal (ou o Google) bloqueou a coleta. Às vezes passa sozinho em algumas horas.\n- `ENOTFOUND`/tempo esgotado: o site pode ter saído do ar.'
      : '- Se é busca no Google, a consulta pode estar errada (ex.: o portal mudou de domínio). Confira a "consulta" em `src/fontes.json`.\n- Se é feed RSS, o portal pode ter parado de publicar nele.',
    '',
    `O endereço e a consulta ficam em \`src/fontes.json\` (id \`${f.fonte_id}\`). Esta issue fecha sozinha quando a fonte voltar a funcionar.`,
  ];
  return linhas.filter((l) => l !== null).join('\n');
}

async function gh(metodo, rota, dados) {
  const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${rota}`, {
    method: metodo,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'coleta-floripa', 'content-type': 'application/json' },
    body: dados ? JSON.stringify(dados) : undefined,
  });
  if (!r.ok && r.status !== 422) throw new Error(`GitHub ${metodo} ${rota}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}

async function main() {
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPOSITORY) { console.log('alertas: fora do GitHub Actions, nada a fazer'); return; }
  const status = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'api', 'status.json'), 'utf8'));
  const ruins = problemas(status);
  const dono = process.env.GITHUB_REPOSITORY_OWNER || '';
  await gh('POST', '/labels', { name: ROTULO, color: 'd93f0b', description: 'Aberta sozinha pela coleta quando uma fonte para de funcionar' });
  const abertas = (await gh('GET', `/issues?state=open&labels=${ROTULO}&per_page=100`)) || [];
  const idsRuins = new Set(ruins.map((f) => f.fonte_id));
  for (const f of ruins) {
    if (abertas.some((i) => i.title.includes(marca(f.fonte_id)))) continue;
    await gh('POST', '/issues', { title: `⚠️ Fonte com problema: ${f.nome} ${marca(f.fonte_id)}`, body: corpo(f, dono), labels: [ROTULO] });
    console.log(`alertas: aberta issue para ${f.nome}`);
  }
  for (const i of abertas) {
    const id = (i.title.match(/\[fonte:([^\]]+)\]/) || [])[1];
    if (!id || idsRuins.has(id)) continue;
    const f = (status.fontes || []).find((x) => x.fonte_id === id);
    await gh('POST', `/issues/${i.number}/comments`, { body: f ? `✅ A fonte voltou a funcionar (${quando(f.ultimo_ok)}). Fechando.` : '✅ Esta fonte não está mais na coleta. Fechando.' });
    await gh('PATCH', `/issues/${i.number}`, { state: 'closed', state_reason: 'completed' });
    console.log(`alertas: fechada issue de ${id}`);
  }
  console.log(`alertas: ${ruins.length} fontes com problema`);
}

if (require.main === module) {
  // aviso nunca derruba a coleta
  main().catch((e) => { console.warn('alertas: falhou:', e.message); });
}

module.exports = { problemas, corpo };
