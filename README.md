# Floripa por Bairro — notícias de Florianópolis por região e bairro

App (PWA, instalável no celular) que reúne as notícias de Florianópolis de **todos os portais possíveis**
e as organiza por região — **Norte da Ilha, Centro, Continente, Sul da Ilha e Leste da Ilha** — e,
dentro de cada região, por **bairro**. A divisão segue o Decreto Municipal 29.142/2026 (5 regiões, 56 bairros),
com localidades conhecidas (Joaquina, Praia Mole, Santinho, Matadeiro…) tratadas como bairros para facilitar a busca.

Sem dependências externas: só Node.js 22+ (usa `fetch` e `node:sqlite` nativos).

## Como funciona

```
portais (RSS) + Google Notícias (RSS de busca)  →  coletor  →  classificador por bairro  →  SQLite  →  web/api/*.json  →  app
```

1. **Coleta** (`src/coletor.js`): baixa os feeds listados em `src/fontes.json`. Dois tipos:
   - `rss`: feed direto do portal (ND Mais, NSC Total, g1 SC, SCC10, RIC, OCP, Portal da Ilha, Jornal do Campeche, Sul de Floripa, UFSC…).
   - `gnews`: busca no Google Notícias em formato RSS. Alcança qualquer portal, inclusive os que não têm feed
     (Prefeitura, Câmara, Portal Norte da Ilha, CBN, Rádio Guarujá, jornais nacionais…). Além das buscas fixas,
     a cada coleta roda um lote rotativo de buscas `"<bairro>" Florianópolis`, cobrindo todos os bairros ao longo do dia.
2. **Classificação** (`src/classificar.js` + `src/bairros.json`): cada notícia ganha regiões e bairros a partir do
   título e do resumo. Termos únicos (Canasvieiras, Itacorubi, Jurerê…) bastam; termos ambíguos (Centro, Pantanal,
   Daniela, Estreito, Balneário…) só contam quando o texto fala de Florianópolis **e** o termo aparece como lugar
   ("no bairro Pantanal", "Estreito, em Florianópolis"). Há listas de vetos ("Mato Grosso" ⇒ não é o Pantanal da Trindade).
   Também reconhece pontos de referência: UFSC ⇒ Trindade, aeroporto ⇒ Carianos, Ponte Hercílio Luz ⇒ Centro, etc.
   Notícias de Florianópolis sem bairro identificado ficam como "gerais de Floripa"; notícias de outras cidades são descartadas.
   Links do Google Notícias (`news.google.com/rss/articles/...`) são resolvidos para o endereço real do portal
   antes de salvar (`src/gnews.js`); se não der, o link do Google é mantido. Desligue com `RESOLVER_GNEWS=false`.
3. **Deduplicação**: a mesma URL, ou o mesmo título no mesmo veículo (feed direto + Google Notícias), vira uma notícia só,
   preferindo o link direto do portal. Páginas de etiqueta/categoria dos portais ("Tag: …", `/tag/`, `/categoria/`) são descartadas.
4. **Agrupamento** (`src/agrupar.js`): o mesmo fato noticiado por vários veículos **não é descartado**: cada versão continua
   no app, e todas ganham o mesmo `grupo`. O app mostra o grupo num cartão só, com "+N outras versões desta notícia"
   para abrir e ler cada uma (um jornal pode trazer uma informação que o outro não tem). Critério: títulos com muitas
   palavras em comum, publicados com até 36 h de diferença. Arquivar, Ler depois e Lote valem para o grupo inteiro.
5. **Imagens** (`src/imagens.js`): notícias que chegam sem foto no feed ganham a imagem de destaque da própria página
   da matéria (`og:image`), até 60 por coleta (`IMAGENS_POR_COLETA`).
6. **App** (`web/`): lê `web/api/noticias.json` (só os últimos 3 dias, para abrir rápido) e baixa `antigas.json` apenas
   quando você escolhe 7 dias/Tudo ou abre Arquivadas, Ler depois ou Lote. Abas por região, chips por bairro com contagem,
   busca, período (24 h / 3 d / 7 d / tudo), agrupamento por dia, modo escuro, funciona offline (service worker).

### Resumo do dia

O botão **🗞️ Resumo do dia** mostra as notícias mais importantes das últimas 24 horas: no topo, o que mais veículos
noticiaram; depois, os destaques de cada região. **📋 Copiar resumo em texto** copia tudo pronto para colar no
WhatsApp, Telegram ou Instagram. O resumo é gerado a cada coleta em `web/api/resumo.json` (`src/resumo.js`).

### Pautas da comunidade

O botão **📣 Pautas da comunidade** filtra as matérias em que moradores reclamam, cobram ou pedem providências,
ou que mostram um problema concreto de bairro (buraco, alagamento, esgoto, iluminação, ônibus, creche, posto de
saúde, obra parada…). Com o filtro ligado a lista vem agrupada por bairro (com a contagem de cada um); tocar no nome do bairro abre só ele.
Combina com região, bairro e assunto: dá para ver o que cada comunidade está pedindo.
As regras e palavras ficam em `src/pautas.json` (`src/pautas.js` faz a pontuação). Notícias eleitorais, de política
nacional, esporte e entretenimento ficam de fora de propósito.

### Cursos e eventos

O botão **🎓 Cursos e eventos** lista matérias sobre cursos, treinamentos, oficinas, palestras, seminários e eventos
com inscrição, data ou entrada gratuita. Dentro da área há dois seletores: **Formato** (cursos, workshops e oficinas,
palestras, congressos e seminários, festivais e feiras, mutirões e ações gratuitas, corridas e esportivos) e **Tema**
(marketing, negócios, tecnologia, saúde, educação, trânsito, cidadania, cultura, esporte, meio ambiente, emprego,
gastronomia, família, religião). A lista vem agrupada por tema. Regras em `src/agenda.json` (`src/agenda.js`).

## Rodando localmente

```bash
npm start            # servidor em http://localhost:3000, coleta ao iniciar e a cada 20 min
npm run coletar      # uma coleta avulsa (gera web/api/*.json)
npm test
```

Variáveis úteis: `PORT`, `INTERVALO_MIN` (0 desliga a coleta periódica), `DB_PATH`, `RETENCAO_DIAS` (45), `IMAGENS_POR_COLETA` (60),
`GOOGLE_INTERVALO_MS` (1500, intervalo entre pedidos ao Google Notícias), `TELEGRAM_BOT_TOKEN`,
`EXPORT_DIAS` (10), `GNEWS_BAIRROS=false` (desliga as buscas por bairro), `TOKEN_COLETA` (protege `GET /api/coletar`),
`FONTES_PATH` / `BAIRROS_PATH` (arquivos de configuração alternativos).

## Publicando

### Opção 1 — GitHub Pages, de graça e sem servidor (recomendada)

O workflow `.github/workflows/coleta.yml` roda a coleta **a cada 30 minutos** no GitHub Actions, grava os JSON
no repositório e publica a pasta `web/` no GitHub Pages.

1. No repositório: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Settings → Actions → General → Workflow permissions: Read and write permissions**.
3. Rode o workflow uma vez em **Actions → "Coletar notícias e publicar no GitHub Pages" → Run workflow**.
4. O app fica em `https://<usuario>.github.io/Noticiasjornaisbairros/`. No celular, "Adicionar à tela de início" instala como app.

> O agendamento do próprio GitHub atrasa e pula execuções (na prática, 2 a 3 por dia). Para garantir a coleta a cada
> 30 minutos, use um agendador externo gratuito (ex.: cron-job.org) chamando
> `POST https://api.github.com/repos/<usuario>/Noticiasjornaisbairros/actions/workflows/coleta.yml/dispatches`
> com o corpo `{"ref":"main"}` e os cabeçalhos `Authorization: Bearer <token com permissão Actions: Read and write>`,
> `Accept: application/vnd.github+json` e `User-Agent: cron-job`.

#### Aviso de fonte com problema

Depois de cada coleta, `src/alertas.js` abre uma **issue** no repositório (etiqueta `fonte-com-problema`) para cada
fonte que falhou em 6 coletas seguidas (~3 h) ou voltou vazia em 12 seguidas (~6 h), com o erro e o que costuma
resolver. O GitHub manda e-mail ao dono do repositório. A issue fecha sozinha quando a fonte volta a funcionar.
O estado das fontes (falhas seguidas) e o rodízio de buscas por bairro passam de uma coleta para a outra pelo `status.json`.

#### Canais no Telegram (opcional)

O coletor pode mandar as notícias novas para canais do Telegram, cada um com seu filtro (bairro, região, assunto ou
só pautas), e também o Resumo do dia uma vez por dia. O mesmo fato em vários veículos vira uma mensagem só.

1. No Telegram, fale com o **@BotFather**, mande `/newbot` e siga os passos. Ele devolve o **token** do bot.
2. Crie o canal (ex.: "Trânsito Floripa") e adicione o bot como **administrador** com permissão de publicar.
3. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**, nome `TELEGRAM_BOT_TOKEN`, valor = o token.
4. Em `src/telegram.json`, preencha `chat` com o @ do canal, o filtro desejado e troque `ativo` para `true`.
   Pode haver vários canais na lista.

Na primeira coleta o canal só é "ligado" (nada do acumulado é despejado); a partir daí cada coleta manda até
`max_por_coleta` notícias novas.

### Opção 2 — servidor próprio / Docker

```bash
docker build -t floripa-bairros .
docker run -d -p 3000:3000 -v floripa-dados:/app/data floripa-bairros
```

Funciona também em Render, Railway, Fly.io etc. (comando `npm start`, porta `PORT`).
Nesse modo o botão "atualizar" do app dispara uma coleta na hora.

## Atualizações no celular

- **🎨 Gerar carrossel**: abre o WhatsApp do ORBIS (+55 48 99610-2910) com o pedido de carrossel no padrão
  Maicon Combat, já com o título e o link da matéria; é só apertar enviar. O número fica em `CARROSSEL_WHATSAPP`,
  no início de `web/app.js`. O pedido começa com "@Orbis".
- **📋 Copiar link para Carrossel**: copia o mesmo pedido (com "@Orbis", título e link) para colar em qualquer conversa
  ou grupo. Na aba Carrossel em Lote há também "📋 Copiar Carrossel em Lote", que copia todas numa mensagem só.
- **🎨 Carrossel em Lote**: o botão "➕ Carrossel em Lote" de cada notícia a tira da lista principal e a guarda na
  aba "🎨 Carrossel em Lote". Lá, "📤 Enviar Carrossel em Lote ao ORBIS" manda todas numa única mensagem numerada (até 8 por mensagem; acima
  disso o envio é dividido em partes). Enviadas, as matérias vão para Arquivadas, com Desfazer. Também dá para
  enviar uma por uma pelo botão amarelo de cada notícia.
- **Copiar link / Compartilhar**: botões em cada notícia. "Copiar link" coloca o endereço da matéria na área de
  transferência; "Compartilhar" abre o menu do celular (WhatsApp, Instagram, etc.).
- **Ler depois**: arraste a notícia para a direita (ou toque em "Ler depois"). Ela sai da lista principal e vai para
  "Ler depois"; lá, arrastar para a direita devolve à lista principal e para a esquerda arquiva.
- **Arquivar**: arraste a notícia para a esquerda (ou toque em "Arquivar"). Ela some da lista e vai para "Arquivadas",
  onde pode ser restaurada arrastando para a direita. A lista fica salva só no aparelho.
- **Notícias**: puxe a lista para baixo (ou toque no ícone de atualizar). O rodapé mostra a hora da última coleta.
- **O app em si**: atualiza sozinho. Ao abrir (ou voltar para) o app, ele busca o código novo e recarrega uma vez;
  a faixa "Nova versão do app disponível" só aparece de relance. O número da versão fica no rodapé (`app v1.21`). Ao mudar o app, altere `APP_VERSAO` em
  `web/app.js` e `VERSAO` em `web/sw.js` para o mesmo valor.

## Senha de acesso (proteção simples)

O app pode pedir uma senha antes de mostrar a interface. É uma proteção **só na tela**: afasta curiosos, mas os
arquivos de dados continuam acessíveis pelo endereço direto e o código é público. Para proteção de verdade, use o
modo servidor com login ou um serviço como o Cloudflare Access.

- A senha fica em `web/api/acesso.json` como SHA-256 com sal (não em texto puro).
- Para trocar: abra `senha.html` no próprio site (ex.: `https://<usuario>.github.io/Noticiasjornaisbairros/senha.html`),
  gere o conteúdo e cole no arquivo pelo GitHub. Ou rode `node src/senha.js "nova senha"`.
- Senha vazia (`"ativo": false`) desliga a tela.
- O acesso fica lembrado no aparelho; "sair" no rodapé esquece.

## Personalizando

- **Fontes**: edite `src/fontes.json`. Para um portal com feed, adicione `{ "id", "nome", "tipo": "rss", "url", "escopo" }`.
  Para um portal sem feed, use `"tipo": "gnews"` com `"consulta": "site:portal.com.br"`.
  `escopo` = `local` (portal só de Floripa: tudo entra), `sc` (estadual: precisa citar Florianópolis/Capital/bairro) ou `br`.
  `regiao_fixa` / `bairro_fixo` marcam portais de bairro (ex.: Jornal do Campeche ⇒ Sul).
- **Bairros e termos**: edite `src/bairros.json` (`aliases`, `fracos`, `ignorar`, `negativos`, `exige_bairro`).
  Rode `npm test` depois — há casos de teste com armadilhas reais (Pantanal, Praia Brava de Itajaí, Daniela Mercury…).
- **Status das fontes**: ícone de RSS no topo do app, ou `web/api/status.json`. Fontes com 8 falhas seguidas ficam
  pausadas e são tentadas de novo a cada 6 coletas.

## Fontes incluídas

ND Mais, NSC Total (Diário Catarinense, Hora, CBN Floripa), g1 SC, SCC10, RIC Mais, OCP News, TVBV/Band SC, Correio SC,
Tudo Aqui SC (Jovem Pan), Portal Catarinas, Gazeta do Povo SC, Portal da Ilha, Imagem da Ilha, Floripa Notícias,
Notícias Floripa, FloripAmanhã, Floripa Centro, Jornal Conexão, Portal Grande Florianópolis, De Olho na Ilha, UFSC,
Prefeitura de Florianópolis, Câmara de Vereadores, Portal Norte da Ilha, Sul de Floripa, Jornal do Campeche, DuCampeche,
Rádio Guarujá, Agora Floripa, jornais nacionais (Folha, Estadão, O Globo, CNN, UOL) via Google Notícias, e as buscas
por região e por bairro no Google Notícias.

> As URLs de feed foram montadas a partir do padrão de cada portal (a maioria usa WordPress, `/feed/`). Se alguma não
> responder, ela aparece em vermelho no painel de fontes e pode ser trocada por uma busca `gnews` do mesmo site.
