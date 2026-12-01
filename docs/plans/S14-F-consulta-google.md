---
id: S14-F-consulta-google
titulo: Restaurantes do Google e preços de voos e hotéis dentro da Avori
trilha: T1
responsavel: fernando
revisor: audrey
semana: S14
requisitos: [RF08.8, RF07.9]
secoes_doc: [14]
branch: feat/S14-F-consulta-google
tipo: [tela, regra-de-negocio, route-handler, seguranca]
depende_de: [S14-F-links-reservas]
status: em-revisao
---
# Restaurantes do Google e preços de voos e hotéis dentro da Avori

> **Fernando** · semana **S14** · a Audrey revisa.

## 1. Contexto

O painel de Reservas (S14-F-links-reservas) só leva a pessoa para fora: monta o link
da busca no Google Flights, no Booking, no Google Maps e em outros sites. Para ver
preço ou a nota de um restaurante, ela tem de sair da Avori.

Decisão do Fernando em 01/12/2026: trazer esses dados para dentro do painel.

- **Restaurantes (RF08.8)** pela **Places API (New)** do Google, com a chave do Maps
  que o app já usa e que já tem a API liberada. É API oficial do Google.
- **Preços de voos e hotéis (RF07.9)** pela **SerpApi**, que devolve em JSON o que o
  Google Flights e o Google Hotels mostram. É **provisório**: o Google não tem API
  de voos nem de hotéis para desenvolvedor, e a SerpApi obtém os dados raspando a
  página do Google. Os termos do Google não autorizam isso e o serviço pode quebrar
  quando a página muda. Os links continuam no painel, então, se a consulta cair, a
  pessoa ainda chega ao preço.

Nos dois casos a Avori **mostra e não guarda**. Nada vai para o banco. A política do
Google proíbe guardar nome, endereço e avaliação de lugar fora dos serviços dele.

## 2. Arquivos afetados

**Leva 1 — restaurantes pela Places API (RF08.8)**

- `lib/lugares/google.ts` (novo): funções puras. Monta a consulta a partir do destino
  e do tipo de cozinha e converte o `Place` do Google no formato da tela.
- `lib/lugares/places-navegador.ts` (novo): carrega a biblioteca `places` do Maps
  JavaScript uma vez só e chama `Place.searchByText`. Roda só no navegador.
- `components/reservas/restaurantes-google.tsx` (novo): a lista de restaurantes, com
  os estados de carregando, erro e vazio, e a atribuição "Google Maps".
- `components/reservas/planejar-reservas.tsx`: a aba Restaurantes ganha a lista.
- `tests/lib/lugares-google.test.ts` e `tests/lib/places-navegador.test.ts` (novos)
- `tests/components/restaurantes-google.test.tsx` (novo)
- `e2e/consulta-google.spec.ts` (novo): a aba Restaurantes com o Maps JavaScript
  substituído por um dublê.
- `docs/pfc/03-publico/14-requisitos-funcionais.md`: RF08.8 e as contagens.

**Leva 2 — preços de voos e hotéis pela SerpApi (RF07.9)**

- `lib/env.ts`: `SERPAPI_API_KEY`, opcional, só no servidor.
- `.env.example`: a variável, vazia.
- `lib/schemas/precos.ts` (novo): o corpo do pedido, validado pelo zod.
- `lib/reservas/precos.ts` (novo): funções puras. Montam os parâmetros da SerpApi e
  leem a resposta, descartando o item que não tem o formato esperado.
- `lib/reservas/serpapi.ts` (novo): a chamada à SerpApi, com prazo de 15 s, e a
  tradução dos erros dela para 502, 503 e 504.
- `lib/seguranca/limite.ts`: a regra `precos`, de 20 consultas por usuário por hora.
- `app/api/reservas/precos/route.ts` (novo): `POST`. A ordem é sessão, zod, limite,
  chave e só então a SerpApi.
- `components/reservas/precos-google.tsx` (novo): a lista de voos e a de hotéis.
- `components/reservas/planejar-reservas.tsx`: as abas Voos e Hotéis ganham a lista.
- `tests/lib/reservas-precos.test.ts`, `tests/api/reservas-precos-route.test.ts` (novos)
- `e2e/consulta-google.spec.ts`: voos e hotéis, com a rota respondida pelo teste.
- `docs/pfc/03-publico/14-requisitos-funcionais.md`: RF07.9, as contagens e o texto
  do RF07.8, que hoje diz que a consulta de preço fica para depois da entrega.

Sem migration. Sem mudança na CSP: `places.googleapis.com` já está em `connect-src`,
`img-src` já aceita `https:`, e a chamada à SerpApi sai do servidor, onde a CSP não
vale.

`.env.example` (trecho novo):

```bash
# Preços de voos e hotéis no painel de Reservas (RF07.9), pela SerpApi.
# Só no servidor: nunca com NEXT_PUBLIC_. Sem ela, o painel mostra só os links.
# Plano grátis: 250 buscas por mês (serpapi.com). Busca repetida em 1 h não conta.
SERPAPI_API_KEY=
```

## 3. Passos

**Leva 1**

1. `consultaDeRestaurantes({ destino, tipo })` reaproveita `TIPOS_DE_COZINHA` de
   `lib/reservas/links.ts`. A frase do tipo, por exemplo "restaurantes de frutos do
   mar em Lisboa", vira o `textQuery`.
2. `Place.searchByText` recebe `language: "pt-BR"`, `region: "br"`,
   `maxResultCount: 8` e só estes campos: `id`, `displayName`, `formattedAddress`,
   `rating`, `userRatingCount`, `priceLevel`, `googleMapsURI` e `businessStatus`.
   - Isso cobra o SKU Text Search Enterprise: mil buscas grátis por mês e cerca de
     US$ 35 por mil depois disso.
   - Ficam de fora as fotos, que são cobradas uma a uma, e as avaliações, que sobem
     a busca para o SKU Atmosphere.
3. A busca só sai no clique em "Ver restaurantes no Google", nunca enquanto a pessoa
   digita. O resultado fica em memória durante a visita: a mesma busca não é paga
   duas vezes.
4. O lugar fechado de vez (`CLOSED_PERMANENTLY`) sai da lista. O nome leva ao
   `googleMapsURI` em nova aba.
5. A atribuição "Google Maps" fica no pé da lista, como pede a política do Google:
   - texto exato, sem tradução e sem quebra de linha;
   - `translate="no"`;
   - Roboto 400, na cor `#5E5E5E`.

**Leva 2**

6. A SerpApi só aceita sigla IATA (ou o código de cidade do Google), não nome de
   cidade. Por isso o botão "Ver preços" só aparece quando as duas pontas têm sigla,
   a mesma regra dos links da Azul e da LATAM.
7. **Voos.** São enviados `engine=google_flights`, as siglas, `outbound_date`,
   `return_date` (só na ida e volta), `type` (1 para ida e volta, 2 para só ida),
   `adults`, `currency=BRL`, `hl=pt-br` e `gl=br`.
   - A tela mostra até 6 opções: companhia, horários, duração, paradas e preço.
   - O preço é o total para os passageiros informados; na ida e volta, já inclui a
     volta.
8. **Hotéis.** São enviados `engine=google_hotels`, `q` (o destino),
   `check_in_date`, `check_out_date`, `adults`, `currency=BRL`, `hl=pt-br` e `gl=br`.
   - A tela mostra até 6 hotéis: nome, nota, diária e total da estadia.
9. A chave entra só pelo `envServidor()`, e a URL da SerpApi nunca vai para o log,
   porque leva a chave. O erro da SerpApi vira:
   - **503**, sem chave, com chave recusada ou com a cota esgotada;
   - **502**, com resposta em formato inesperado;
   - **504**, depois de 15 s.
10. Testes, capturas, RF07.9 na seção 14.

## 4. O que testar

Obrigatórios pelo tipo (`tela`, `regra-de-negocio`, `route-handler`, `seguranca`):

- [x] **Unidade em `tests/lib/lugares-google.test.ts`:**
  - destino vazio e tipo desconhecido;
  - acentos;
  - `priceLevel` em cada valor, e ausente;
  - lugar sem nota, sem avaliações ou sem endereço;
  - lugar fechado de vez fora da lista;
  - `googleMapsURI` que não é `https://` descartado.
- [x] **Unidade em `tests/lib/places-navegador.test.ts`:**
  - a biblioteca carrega uma vez só, mesmo com duas buscas ao mesmo tempo;
  - os campos pedidos são exatamente os oito do passo 2;
  - a mesma busca não chama o Google de novo, e a busca que falhou não fica guardada;
  - a falha ao carregar o script vira erro, não espera infinita.
- [x] **Componente em `tests/components/restaurantes-google.test.tsx`:**
  - carregando, lista, vazio e erro com "Tentar de novo";
  - trocar o tipo esconde a lista da busca anterior, e a resposta atrasada da busca
    anterior não aparece na nova;
  - a atribuição "Google Maps" com `translate="no"`.
- [x] **Unidade em `tests/lib/reservas-precos.test.ts` e `tests/lib/reservas-serpapi.test.ts`:**
  - os parâmetros de ida e volta e os de só ida;
  - item da resposta com campo faltando ou com tipo errado descartado sem derrubar
    os outros;
  - logo e imagem só com `https://`;
  - resposta sem `best_flights` e sem `properties`;
  - cobertura ≥70% nos arquivos novos de `lib/`.
- [x] **Integração em `tests/api/reservas-precos-route.test.ts`:**
  - **200** com voos e com hotéis;
  - **401** sem sessão, sem chamar a SerpApi;
  - **400** com payload inválido (campo a mais, sigla com 4 letras, data que não
    existe, volta antes da ida), sem gastar tentativa;
  - **429** no limite, sem chamar a SerpApi;
  - **503** sem chave;
  - **502** com a resposta quebrada;
  - **504** no prazo.
  - Não há caminho 403, porque a consulta não é de recurso de ninguém (o mesmo caso
    de `/api/roteiros/gerar`).
- [x] **Segurança:**
  - a chave nunca aparece no corpo da resposta nem no log, nem quando a SerpApi
    devolve erro;
  - o corpo do pedido não chega à SerpApi sem passar pelo zod;
  - o `.strict()` recusa o campo `api_key` no corpo.
- [x] **E2E em `e2e/consulta-google.spec.ts`**, no computador e no celular, com
  captura em `docs/pfc/evidencias/S14-F-consulta-google-*.png`. Sem tráfego real
  para o Google nem para a SerpApi:
  - o Maps JavaScript é trocado por um dublê;
  - `/api/reservas/precos` é respondida pelo teste.
- [x] `e2e/links-reservas.spec.ts` e `e2e/acessibilidade.spec.ts` continuam verdes.

**Roteiro de teste manual**

1. Entrar como `teste.a@viajamais.local` e abrir Reservas, aba Restaurantes, com
   destino "Lisboa" e tipo "Frutos do mar". Clicar em "Ver restaurantes no Google".
   - Esperado: até 8 restaurantes com nota, número de avaliações, faixa de preço e
     endereço, e "Google Maps" no pé.
   - Esperado: o nome abre o lugar no Google Maps, em nova aba.
2. Trocar o tipo para "Vegetariano".
   - Esperado: a lista anterior some e o botão volta.
3. Voltar para "Frutos do mar".
   - Esperado: a lista volta na hora, sem clique. Na aba Rede, sem pedido novo a
     `places.googleapis.com`.
4. Aba Voos: GRU para LIS, ida e volta, 2 passageiros. Clicar em "Ver preços".
   - Esperado: até 6 voos com companhia, horários, duração, paradas e preço em R$.
   - Esperado: os links das empresas continuam embaixo.
5. Aba Voos com destino "Cidade Inexistente".
   - Esperado: sem botão "Ver preços"; só o link do Google Flights e a dica.
6. Aba Hotéis: Lisboa, 7 noites, 2 hóspedes. Clicar em "Ver preços".
   - Esperado: até 6 hotéis com nota, diária e total.
7. Sem `SERPAPI_API_KEY` no `.env.local`, repetir o passo 4.
   - Esperado: a mensagem diz que a consulta de preço não está disponível, e os
     links continuam.
8. Repetir com largura de 390 px.
   - Esperado: sem rolagem horizontal.

## 5. O que validar

- [x] Nenhuma escrita no banco. Nada do Google nem da SerpApi é gravado.
- [x] A busca no Google só sai no clique. Digitar destino, trocar tipo ou trocar data
  não gera chamada paga.
- [x] `Place.searchByText` pede só os oito campos do passo 2: sem fotos, sem
  avaliações e sem `*`.
- [x] A lista de restaurantes mostra "Google Maps" conforme a política de atribuição,
  e cada restaurante leva ao `googleMapsURI` em nova aba com
  `rel="noopener noreferrer"`.
- [x] `SERPAPI_API_KEY` só existe em `lib/env.ts` (servidor), sem `NEXT_PUBLIC_`. Um
  `grep` no `.next/static` depois do build não acha a variável.
- [x] `POST /api/reservas/precos`:
  - sem sessão responde 401;
  - com corpo inválido responde 400 sem gastar tentativa;
  - na 21ª consulta da hora responde 429;
  - nenhum desses três chama a SerpApi.
- [x] O corpo vai para a SerpApi campo a campo, do resultado do zod, montado por
  `URLSearchParams`.
- [x] Erro da SerpApi nunca vira 500 nem expõe a mensagem dela ou a URL com a chave.
- [x] O painel diz de onde vem o preço ("Google Flights", "Google Hotels") e que ele
  pode mudar no site da empresa. A Avori não diz que vende nem que reserva.
- [x] Sem a chave da SerpApi, ou com ela recusada, o painel funciona só com os links.
- [x] `npm run pfc:rastreabilidade:check` e `npm run pfc:check` sem bloqueio novo.

## 6. Evidência

- [x] Saída dos testes
- [x] Capturas das três abas com a lista, no computador e no celular
- [x] Cobertura dos arquivos novos de `lib/`
- [ ] Conferência com as chaves reais, feita pelo Fernando: uma busca de
  restaurantes, uma de voos e uma de hotéis

## O que o Fernando configura

1. **Google Cloud:** conferir que a chave do Maps tem a **Places API (New)** na
   lista de APIs permitidas. A Places API antiga não serve para `Place.searchByText`.
   Vale pôr uma cota diária na Places API (New), por exemplo 100 pedidos por dia.
2. **SerpApi:** criar a conta e copiar a chave. Colocar `SERPAPI_API_KEY` no
   `.env.local` e na Vercel, nos ambientes Production e Preview.

## Andamento

**Leva 1 — restaurantes pela Places API (01/12/2026)**

- **Unidade e componente:** 33 casos em `lugares-google`, `places-navegador` e
  `restaurantes-google`. `lib/lugares/google.ts` e `lib/lugares/places-navegador.ts`
  ficaram com 100% de linhas, desvios e funções. A suíte inteira do Vitest passou:
  1.832 testes, com cobertura total de 96,5% de linhas.
- **E2E** contra `npm run start` com o Supabase local, nos perfis de computador e de
  celular, com o Maps JavaScript trocado por um dublê:
  - `consulta-google`: 4 casos;
  - `links-reservas` e `acessibilidade` continuam verdes.
  - O axe roda sobre a lista, incluindo o contraste da atribuição.
  - Capturas em `docs/pfc/evidencias/S14-F-consulta-google-restaurantes-*.png`. As
    capturas de restaurantes do `links-reservas` mudaram junto, porque o painel agora
    tem a lista.
- **Comportamento ajustado no caminho:** voltar ao tipo anterior mostra a lista que já
  veio, sem clique e sem nova busca. O estado do componente guarda a resposta pela
  consulta.
- **Verificações:** `tsc` limpo; lint sem erro; `pfc:rastreabilidade:check` com 143 no
  catálogo, 94 no código e 98 com teste, sem inconsistência; `pfc:check` sem bloqueio.
  - O parágrafo de abertura da seção 14 foi dividido em dois, para não passar de 600
    caracteres.
- **Falta, com a chave real:** uma busca de verdade. O E2E não fala com o Google.

**Leva 2 — preços pela SerpApi (01/12/2026)**

- **Unidade, integração e componente:**
  - 79 casos em `reservas-precos`, `reservas-serpapi`, `reservas-precos-route` e
    `precos-google`.
  - Cobertura: `app/api/reservas/precos/route.ts` e `lib/schemas/precos.ts` com
    100%; `lib/reservas/serpapi.ts` com 100% de linhas e 95,2% de desvios;
    `lib/reservas/precos.ts` com 97,9% de linhas e 98,1% de desvios.
  - Suíte inteira do Vitest: 1.893 testes, com cobertura total de 96,6% de linhas.
- **A chave não vaza:**
  - os testes provam que ela não aparece no corpo da resposta nem no log, inclusive
    quando a SerpApi devolve a chave na mensagem de erro e quando a rede falha com a
    URL na mensagem;
  - um build com `SERPAPI_API_KEY` preenchida com um valor falso não tem o valor em
    nenhum arquivo de `.next`. No bundle do navegador só aparece o nome da variável,
    dentro do schema de `lib/env.ts`, como já acontecia com `GEMINI_API_KEY`.
- **E2E** contra `npm run start` com o Supabase local, no computador e no celular:
  - `consulta-google` com 8 casos: os 4 de restaurantes, o de voos e hotéis com a
    rota respondida pelo teste, e o 503 da rota de verdade sem chave;
  - `links-reservas` e `acessibilidade` também passaram.
  - Na primeira rodada, 4 casos estouraram o tempo no login ou ao abrir a página. Na
    segunda rodada só dos que falharam, os 4 passaram. Foi lentidão do ambiente
    local, não do código.
  - Capturas em `docs/pfc/evidencias/S14-F-consulta-google-{voos,hoteis}-*.png`.
- **Ajustes no caminho:**
  - o subtítulo do painel passou a dizer que a Avori mostra os preços do Google e
    que a compra é no site da empresa;
  - `formatarNota` e `formatarAvaliacoes` saíram de `lib/lugares/google.ts` para
    servir também aos hotéis.
- **Seção 14:** RF07.9 entrou no catálogo, e o texto do RF07.8 não diz mais que a
  consulta de preço fica para depois da entrega. São 101 requisitos, com 67
  implementados. `pfc:rastreabilidade:check` deu 144, 95 e 99, sem inconsistência;
  `pfc:check` sem bloqueio.
- **CI do PR #102:** `places-navegador` comparava a chave do script com o valor do
  `vitest.setup` (`chave-maps-de-teste`). No CI, a variável já chega como
  `placeholder-maps-key`, e o setup só preenche quando ela está vazia. O teste
  passou a comparar com `env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. A suíte inteira
  rodou de novo com as variáveis do CI: 1.893 testes passaram.
- **Falta, com a chave real:** conferir uma busca de voos e uma de hotéis. A
  conferência da chave pelo assistente foi barrada pela permissão do ambiente, porque
  lê o `.env.local`; fica com o Fernando.
