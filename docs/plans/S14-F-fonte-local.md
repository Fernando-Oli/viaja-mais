---
id: S14-F-fonte-local
titulo: Fonte no repositório, sem download do Google no build
trilha: T0
responsavel: fernando
revisor: audrey
semana: S14
requisitos: []
secoes_doc: []
branch: fix/S14-F-fonte-local
tipo: [correcao-de-bug, infra]
depende_de: []
status: concluido
---
# Fonte no repositório, sem download do Google no build

> **Fernando** · semana **S14** · a Audrey revisa.

## 1. Contexto

O build às vezes falha antes de compilar qualquer página, com este erro:

```
[next]/internal/font/google/instrument_sans_ffb5404f.module.css:58:8
Error: Module not found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'
```

**Causa.** `app/layout.tsx` usa `next/font/google`, que baixa a Instrument Sans de
`fonts.gstatic.com` **durante o build**. Quando esse download falha, por rede ou
por limite do Google, o Turbopack não acha o arquivo e o build cai. O código não
tem nada a ver com isso.

**Efeito observado:**
- em 25/11, um shard do Playwright no CI;
- em 01/12, o preview da Vercel do #96, enquanto o mesmo código passava no preview
  do #97 e do #98.

**Correção.** A fonte passa a morar no repositório, em `app/fonts/`, e é carregada
por `next/font/local`. O build não sai para a rede atrás de fonte. O navegador já
recebia a fonte do nosso próprio domínio antes, então para quem usa o app nada muda.

A fonte é a do repositório oficial `google/fonts` (`ofl/instrumentsans`), sob a
licença SIL Open Font License 1.1. A licença permite redistribuir, e o `OFL.txt` vai
junto. O arquivo foi reduzido ao que usamos:
- largura normal;
- peso de 400 a 600;
- os glifos dos subconjuntos `latin` e `latin-ext`, os mesmos que o
  `next/font/google` pedia.

Resultado: um único WOFF2 de 42 KB.

A CSP não muda. `fonts.googleapis.com` e `fonts.gstatic.com` continuam liberados
porque o Google Maps carrega fonte própria.

## 2. Arquivos afetados

- `app/fonts/instrument-sans.woff2` (novo): a fonte variável, já reduzida
- `app/fonts/OFL.txt` (novo): a licença da fonte
- `app/layout.tsx`: troca `next/font/google` por `next/font/local`, com o mesmo `variable`
- `tests/lib/fonte-local.test.ts` (novo): teste de regressão

## 3. Passos

1. Gerar o WOFF2 a partir de `InstrumentSans[wdth,wght].ttf` com o fontTools:
   instanciar `wdth=100` e `wght` de 400 a 600, filtrar os glifos de `latin` e
   `latin-ext` e salvar como WOFF2.
2. `localFont({ src: "./fonts/instrument-sans.woff2", weight: "400 600", display: "swap", variable: "--font-instrument-sans" })`.
3. Teste de regressão; build; ponta a ponta de fumaça e de acessibilidade.

## 4. O que testar

Obrigatórios pelo tipo (`correcao-de-bug`):

- [x] **Regressão**, em `tests/lib/fonte-local.test.ts`. Antes da correção, ele
  falha; depois, passa. Confere três coisas:
  - nenhum arquivo de `app/`, `components/` ou `lib/` importa `next/font/google`;
  - o `src` de `localFont` aponta para um arquivo que existe, com assinatura WOFF2;
  - o `OFL.txt` está ao lado da fonte.
- [x] O build passa com a rede para `fonts.gstatic.com` fechada. Para provar, o
  build roda com um proxy inválido, que derruba qualquer saída HTTP.

**Roteiro de teste manual**

1. Abrir `/` e o `/dashboard` no navegador. Esperado: o texto continua na
   Instrument Sans, nos pesos normal, médio e seminegrito, e os acentos aparecem
   na mesma fonte.
2. Nas ferramentas do navegador, aba Rede, filtrar por "font". Esperado: um único
   `.woff2`, servido por `/_next/static/media/`, e nenhum pedido ao Google.

## 5. O que validar

- [x] Não sobra nenhum `next/font/google` no código. O build não depende de rede
  para fonte.
- [x] A variável `--font-instrument-sans` é a mesma, então `globals.css` e as
  telas não mudam.
- [x] Os E2E de fumaça, acessibilidade e CSP continuam verdes.
- [x] A licença OFL acompanha a fonte.

## 6. Evidência

- [x] Saída do teste de regressão, antes e depois.
- [x] Saída do build sem rede para fonte.

## Andamento

- **Regressão:** `tests/lib/fonte-local.test.ts` falhou com os 2 casos antes da
  troca: achou `app/layout.tsx` importando `next/font/google`. Depois da troca,
  os 2 passam.
- **Sem rede para fonte:** o build rodou com `HTTPS_PROXY=http://127.0.0.1:9`.
  - Com o layout antigo, falhou com "There was an issue establishing a connection
    while requesting https://fonts.googleapis.com/css2?family=Instrument+Sans", o
    mesmo erro do preview do #96.
  - Com a fonte local, compilou e gerou as 37 páginas.
- **CSS gerado:** um `@font-face` com `font-weight: 400 600` e `font-display: swap`,
  apontando para `/_next/static/media/instrument_sans-*.woff2`, e o fallback
  ajustado sobre a Arial.
- **Suíte:** 1.685 testes do Vitest passaram; lint com 0 erros; typecheck limpo.
- **E2E:** fumaça, acessibilidade e CSP, no computador e no celular. Passaram 26 casos.
- **Fonte:** `InstrumentSans[wdth,wght].ttf` do `google/fonts`, reduzida com o
  fontTools 4.64 para 489 glifos, com eixo de peso de 400 a 600. Ficou com 42 KB.
- **Integração:** entrou na `main` em 01/12/2026, pelo PR #99.
