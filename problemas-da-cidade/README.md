# Problemas da Cidade

App para fotografar buracos, mato, lixo, alagamentos, esgoto, calçadas, iluminação etc. e ver tudo num mapa com coordenadas.
Abre no navegador e pode ser instalado no celular ("Adicionar à tela de início").

- **Foto → mapa**: a posição vem do GPS da própria foto (galeria), do GPS do aparelho (câmera) ou do ponto marcado no mapa.
  O endereço e o bairro são preenchidos pelo OpenStreetMap/Nominatim e podem ser corrigidos.
- **🚚 Ronda automática**: com o celular preso no veículo, tira uma foto a cada 20 m com a posição (funciona sem internet). Depois,
  a IA separa as que mostram problema (as demais são apagadas) ou você revê uma a uma. Nada vai ao mapa sem confirmação.
  A tela precisa ficar aberta. Cada foto consome uma análise: 1 km dá cerca de 50 fotos, então ajuste `IA_LIMITE_DIA`.
- **Prioridade de 0 a 100, com o motivo** (gravidade, risco de acidente, tempo em aberto, repetição no local) e **rota do dia** com as 8 mais urgentes.
- **Antes e depois**: a foto do conserto marca a ocorrência como resolvida.
- **Mapa, lista e resumo**, com filtros por tipo, situação e bairro. Avisa quando já há um registro igual a até 40 m.
- **Privacidade**: os metadados da foto original são eliminados e há um botão para borrar rostos e placas.
- **Exporta** CSV, GeoJSON e uma cópia completa com fotos, que pode ser aberta em outro aparelho.

| | GitHub Pages (sem servidor) | Servidor (`npm install && npm start`) |
|---|---|---|
| Onde ficam os registros | só no aparelho de quem fotografou | mapa único, compartilhado |
| Análise da foto por IA | não | sim, se configurada |
| Quem aprova e muda a situação | o dono do aparelho | a equipe, com o código |

No servidor, o que o público envia fica oculto até a equipe aprovar. A equipe entra em ☰ → "Entrar como equipe".
Variáveis: `TOKEN_EQUIPE` (código da equipe; sem ela, um código é criado em `data/codigo-equipe.txt`), `MAPA_PASTA` (banco e fotos;
**precisa ser um disco permanente**), `ANTHROPIC_API_KEY` e `MODELO_IA` (as duas ligam a IA; as fotos analisadas são enviadas à Anthropic),
`IA_LIMITE_DIA` (300 análises por dia) e `CONFIAR_PROXY=true` (só atrás de um proxy, como no Render ou Railway).
A câmera e o GPS exigem HTTPS (ou `localhost`). Para outra cidade, mude `CENTRO` em `web/mapa.js` e a lista em `web/bairros.json`. Ao mudar arquivos do mapa, aumente `VERSAO` em `web/sw.js`.
Os mapas usam o servidor público do OpenStreetMap, que serve para uso leve; com muito acesso, troque `TILES` por um provedor próprio.

## Rodando

```bash
npm install
npm start     # http://localhost:3000
npm test
```

## Publicando

- **GitHub Pages, sem servidor**: Settings → Pages → Source: GitHub Actions. O workflow publica a pasta `web/`.
- **Servidor**: `docker build -t problemas-da-cidade .` e `docker run -d -p 3000:3000 -v problemas-dados:/app/data problemas-da-cidade`.
