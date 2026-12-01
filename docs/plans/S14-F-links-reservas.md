---
id: S14-F-links-reservas
titulo: Voos, hotéis e restaurantes por link para os sites das empresas
trilha: T1
responsavel: fernando
revisor: audrey
semana: S14
requisitos: [RF07.8, RF08.7]
secoes_doc: [14]
branch: feat/S14-F-links-reservas
tipo: [tela, regra-de-negocio]
depende_de: [S12-F-rebranding-avori]
status: em-revisao
---
# Voos, hotéis e restaurantes por link para os sites das empresas

> **Fernando** · semana **S14** (25/11 a 01/12) · marco da semana: _Entrega em 01/12_

## 1. Contexto

A tela Reservas tinha uma busca de voos e hotéis que levava a um checkout simulado,
com dados fixos e um cartão de mentira. Ela prometia "reserve sem sair da Avori", o
que não é verdade e não vai ser: a Avori não vende passagem nem hospedagem.

Esta atividade troca a promessa por algo que o produto cumpre. A pessoa informa o
trecho e as datas (ou chega com a viagem já preenchida) e a Avori monta o link da
busca já preenchida na Azul, na LATAM, no Google Flights, no Skyscanner, no Decolar,
no Booking e em outros. **O preço e a compra acontecem no site da empresa.** Para
restaurantes, o mesmo: busca do destino no Google Maps e no TripAdvisor, com filtro
de tipo de cozinha ou ocasião.

Decisão do Fernando em 01/12: sem preço real. Os endereços de busca são públicos, não
usam chave nem têm custo e não mandam nada ao nosso servidor. A API de preços da
Amadeus (Self-Service) foi desativada em 17/07/2026 e as outras exigem contrato ou
conta de faturamento; ficam como evolução (seção 26).

As rotas de prévia `/dashboard/reservar/voos` e `/hoteis` continuam no ar e continuam
marcadas como prévia, mas saem da navegação: a tela de Reservas e a aba Reservas da
viagem passam a levar ao painel novo.

## 2. Arquivos afetados

- `lib/reservas/links.ts` (novo) — funções puras que montam os links e validam a busca
- `components/reservas/planejar-reservas.tsx` (novo) — o painel, com abas Voos, Hotéis
  e Restaurantes
- `components/prototipo/compra/busca-reserva.tsx` — removido (era a busca simulada)
- `app/dashboard/bookings/page.tsx` — usa o painel e repassa o destino e as datas
  recebidos na URL
- `app/dashboard/trips/[id]/page.tsx` — o botão "Buscar voos e hotéis" leva ao painel
  com o destino e as datas da viagem
- `tests/lib/reservas-links.test.ts` (novo) — casos de borda das funções
- `e2e/links-reservas.spec.ts` (novo) — o painel nas três abas, no computador e no
  celular, com captura arquivada
- `e2e/compra-previa.spec.ts` — o voo passa a abrir a prévia pela URL, já que a busca
  simulada saiu
- `docs/pfc/03-publico/14-requisitos-funcionais.md` — RF07.8 e RF08.7 e as contagens

Sem migration, sem rota nova, sem variável de ambiente, sem mudança na CSP.

## 3. Passos

1. `lib/reservas/links.ts`: `linksDeVoo`, `linksDeHotel` e `linksDeRestaurante`. Cada
   uma recebe a busca e devolve a lista de `{ id, nome, url, detalhe }`; busca inválida
   devolve `{ links, erro, dica }`; busca inválida traz lista vazia e `erro` em português dizendo o que falta. Os aeroportos
   vêm de uma tabela pequena (`AEROPORTOS`); `codigoDoAeroporto` aceita "São Paulo
   (GRU)", "GRU" digitado em maiúsculas ou o nome da cidade.
2. Sem código de aeroporto só o Google Flights (que entende nome de cidade) aparece, com
   a dica de escolher o aeroporto na lista para ver os demais.
3. O painel substitui a busca simulada no topo de Reservas. Os links aparecem conforme a
   pessoa preenche, sem botão "buscar" e sem requisição nenhuma.
4. Todo link abre em nova aba com `rel="noopener noreferrer"` e nome acessível que diz
   para onde vai e que abre em nova aba.
5. Testes de unidade e ponta a ponta; captura de tela em computador e celular.
6. RF07.8 e RF08.7 na seção 14, com as contagens atualizadas.

## 4. O que testar

Obrigatórios pelo tipo (`tela`, `regra-de-negocio`):

- [x] Unidade em `tests/lib/reservas-links.test.ts`: ida e volta e só ida; código de
  aeroporto por parêntese, por sigla e por nome da cidade; cidade sem aeroporto na
  tabela (só Google Flights); acentos e caracteres especiais codificados; volta antes
  da ida; data que não existe (30/02); passageiros fora de 1 a 9; saída igual à entrada
  no hotel; destino vazio; tipo de cozinha desconhecido; cobertura ≥70% do arquivo
- [x] E2E em `e2e/links-reservas.spec.ts`, nos perfis de computador e celular, com
  captura em `docs/pfc/evidencias/S14-F-links-reservas-*.png`
- [x] `e2e/compra-previa.spec.ts` e `e2e/acessibilidade.spec.ts` continuam verdes

**Roteiro de teste manual**

1. Entrar como `teste.a@viajamais.local` e abrir Reservas → esperado: painel com abas
   Voos, Hotéis e Restaurantes, sem selo de prévia e sem "sem sair da Avori".
2. Voos: origem "São Paulo (GRU)", destino "Lisboa (LIS)", ida e volta, 2 passageiros →
   esperado: links do Google Flights, Skyscanner, Decolar, Azul e LATAM; cada um abre em
   nova aba na busca já preenchida; a aba da Avori fica onde estava.
3. Trocar a volta para antes da ida → esperado: os links somem e a mensagem diz que a
   volta não pode ser antes da ida.
4. Hotéis: destino "Lisboa", entrada, saída, 2 adultos, 1 quarto → esperado: Booking,
   Airbnb e Expedia com as datas.
5. Restaurantes: destino "Lisboa", tipo "Frutos do mar" → esperado: Google Maps,
   TripAdvisor e Google com a busca "restaurantes de frutos do mar em Lisboa".
6. Abrir uma viagem, aba Reservas, "Buscar voos e hotéis" → esperado: o painel com o
   destino e as datas da viagem preenchidos.
7. Repetir com largura de 390 px → esperado: sem rolagem horizontal; links legíveis.

## 5. O que validar

- [x] Nenhuma escrita no banco e nenhuma rota nova: a mudança é só de tela e de `lib/`
- [x] Todo link do painel tem `target="_blank"` e `rel` com `noopener` e `noreferrer`
- [x] Todo valor digitado entra no link por `encodeURIComponent`/`URLSearchParams`; sigla
  de aeroporto só com três letras A–Z e datas só no formato `AAAA-MM-DD` que existe
- [x] O painel não diz que a Avori vende, reserva ou cobra, e diz que preço e compra são
  no site da empresa
- [x] Nenhuma requisição ao exibir os links: sem chave, sem custo, sem mudança na CSP
- [x] Cada link tem nome acessível com o destino e o aviso de nova aba; o E2E de
  acessibilidade da tela de Reservas passa
- [x] A prévia `/dashboard/reservar/*` continua funcionando e marcada como prévia
- [x] `npm run pfc:rastreabilidade:check` e `npm run pfc:check` sem bloqueio novo

## 6. Evidência

- [x] Saída dos testes
- [x] Capturas do painel nas três abas, no computador e no celular
- [x] Cobertura de `lib/reservas/links.ts`
- [ ] Conferência manual dos endereços de busca de cada empresa (abrir cada link e ver
  se a busca chega preenchida)

## Andamento

- Unidade: 38 casos em `tests/lib/reservas-links.test.ts`, 100% de linhas e funções e
  98,7% de desvios em `lib/reservas/links.ts`. Suíte `tests/lib` inteira: 1004 passaram.
- E2E contra `npm run start` com o Supabase local: `links-reservas`, `compra-previa` e
  `acessibilidade`, 14 passaram nos perfis de computador e de celular. Capturas em
  `docs/pfc/evidencias/S14-F-links-reservas-*.png`. Os links não são clicados no teste.
- `tsc` sem erro; `pfc:rastreabilidade:check` e `pfc:check` sem bloqueio.
- **Conferência dos endereços nos sites reais (01/12/2026, Chromium do Playwright):**
  chegaram com a busca preenchida o **Google Flights** ("de São Paulo a Lisboa"), o
  **Airbnb** (datas e destino nos campos), o **Booking.com** (resultados de Lisboa) e o
  **Google Maps** (busca de restaurantes). **Skyscanner, Decolar, Azul, LATAM, Expedia,
  TripAdvisor e a pesquisa do Google** barraram o navegador automático (captcha, 403 ou
  429); não foi contornado. Os formatos de endereço desses sites ainda precisam ser
  abertos uma vez por uma pessoa, num navegador normal. Se um não preencher a busca, o
  link ainda cai no site da empresa, e a correção é só na função de `lib/reservas/links.ts`.
- Fora desta atividade, por decisão: preço real por API (seção 26) e a remoção das
  prévias `/dashboard/reservar/*`, que seguem no ar e marcadas como prévia.
