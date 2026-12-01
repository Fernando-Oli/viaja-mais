---
id: S14-F-doc-rede-social
titulo: Documento com o feed, as curtidas e os comentários
trilha: T1
responsavel: fernando
revisor: micael
semana: S14
requisitos: [RF09.8, RF09.11, RF10.1, RF10.2, RF10.3, RF10.4, RNF07.1, RNF07.2]
secoes_doc: ["00", 5, 6, 7, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 25]
branch: docs/S14-F-doc-rede-social
tipo: [documentacao]
depende_de: [S07-M-feed, S08-M-curtir-comentar]
status: concluido
---
# Documento com o feed, as curtidas e os comentários

> **Fernando** · semana **S14** · leva de documento que fecha a S07-M-feed e a
> S08-M-curtir-comentar. O Micael revisa.

## 1. Contexto

As duas atividades implementaram o RF09.8, o RF09.11 e o RF10.1 a RF10.4, que o
documento dá como prévia ou não implementados. Os números que o documento datou
em 25/11 também mudaram:

| Medida | Em 25/11 | Em 01/12 |
|---|---|---|
| Rotas de servidor | 41 | 45 |
| Operações HTTP | 69 | 75 |
| Migrations | 22 | 24 |
| Tabelas | 18 | 20 |
| Testes do Vitest | 1.675 | 1.759 |
| Testes de isolamento | 475 | 503 |
| Testes ponta a ponta | 286 | 304 |
| Cobertura de linhas de `lib/` e `app/api/` | 98,35% | 98,45% |

Esta leva atualiza tudo numa vez só, para os números do documento baterem entre
as seções.

O que continua com a data de 22/11 fica como está: as seções 24.1 a 24.4 são o
retrato da esteira no commit `b524d98`, com os dados extraídos do GitHub naquele dia.

## 2. Arquivos afetados

- `docs/pfc/00-historico-versao.md`: linha 4.0.
- `docs/pfc/02-planejamento/5-situacao-atual.md`, `6-objetivos.md` e `7-cronograma.md`: números, o que falta e as linhas S07, S08, S09 e S14.
- `docs/pfc/03-publico/13-regras-negocio.md`: a RNE-033 passa a valer para curtidas e comentários.
- `docs/pfc/03-publico/14-requisitos-funcionais.md`: os status, o detalhamento e a contagem.
- `docs/pfc/03-publico/15-requisitos-nao-funcionais.md`:
  - RNF07.2 passa a implementado e RNF07.1 a parcial;
  - a contagem e a cobertura.
- `docs/pfc/04-design/16-design-solucao.md`: o feed deixa de ser prévia.
- `docs/pfc/04-design/17-gestao-modelagem.md`: UC33 "Ver o feed" e UC34 "Curtir e comentar publicação".
- `docs/pfc/04-design/18-dados-modelagem.md`: `post_likes` e `post_comments`.
- `docs/pfc/05-arquitetura/20-arquitetura-geral.md`, `21-tecnologias.md`, `22-implementacao.md` e `23-organizacao-codigo.md`: rotas, telas e testes.
- `docs/pfc/06-qualidade/24-qualidade-testes.md`: 24.5.
- `docs/pfc/06-qualidade/25-seguranca.md`: controle de acesso, R05 e um risco novo, R25, de comentário sem limite de frequência.
- `docs/pfc/diagramas/16-1`, `17-4` e `18-2` (`.puml` e `.png`).
- `lib/social/feed.ts` e `tests/api/social-feed-route.test.ts`: a marcação `@RNF07.2`.

## 3. Passos

1. Marcar o RNF07.2 no código e no teste do feed.
2. Atualizar as seções e os três diagramas, e renderizá-los com `npm run pfc:diagramas`.
3. `npm run pfc:rastreabilidade:check` e `npm run pfc:check`.
4. Montar o PDF com `PFC_VERSAO=4.0 npm run pfc:build` e conferir:
   - sumário, figuras e páginas quase vazias;
   - que nenhuma seção ainda chame o feed de prévia.

## 4. O que testar

Obrigatórios pelo tipo (`documentacao`):

- [x] `npm run pfc:rastreabilidade:check` sem inconsistência. Nenhum requisito
  "Implementado" fica sem teste, inclusive os seis novos e o RNF07.2.
- [x] `npm run pfc:check` verde.
- [x] O PDF monta. O sumário aponta para as páginas certas, as figuras novas têm
  legenda e fonte, e não aparece página quase vazia nova.

## 5. O que validar

- [x] **Contagens:**
  - RF: 63 implementados, 30 parciais e 4 não iniciados, somando 97;
  - RNF: 10 implementados, 16 atendidos, 14 parciais e 3 não iniciados, somando 43;
  - "Implementado" com teste: 73, sendo 63 RF e 10 RNF.
- [x] Os números de rotas, operações, migrations, tabelas, testes e cobertura são os
  da tabela do contexto, iguais em todas as seções que os citam.
- [x] `grep` por "prévia" no documento só encontra a compra de voos e hotéis e o
  histórico de versões.
- [x] A Figura 17.4 tem UC33 e UC34, e a tabela de casos de uso liga cada um aos RF.
- [x] A Figura 18.2 tem `post_likes` e `post_comments`, com as chaves.
- [x] A seção 25 lista as duas tabelas no controle de acesso, com o teste
  `19-curtidas-comentarios`, e registra o R25 como parcial, dizendo o que falta.
- [x] `docs/pfc/rastreabilidade.md` fica fora do diff. A matriz é regenerada na `main`.

## 6. Evidência

- [x] Saída do `pfc:rastreabilidade:check` e do `pfc:check`.
- [x] O PDF em `docs/pfc/build/`, fora do repositório.

## Andamento

- **Script:** 71 trocas em 16 arquivos, aplicadas por um script tudo ou nada.
- **Diagramas:** 16.1, 17.4 e 18.2 renderizados de novo pelo PlantUML em Docker.
- **Rastreabilidade:** `pfc:rastreabilidade:check` passou com 140 requisitos no
  catálogo, 91 no código e 95 com teste, sem inconsistência. O RNF07.2 foi marcado
  em `lib/social/feed.ts` e no teste da rota. `pfc:check` passou com 29 de 29 seções
  e nenhum bloqueio.
- **Contagens por grupo na 24.5**, tiradas da matriz gerada e descartada em seguida:

  | Grupo | Catálogo | Código | Teste |
  |---|---|---|---|
  | RF09 | 17 | 17 | 17 |
  | RF10 | 4 | 4 | 4 |
  | RNF | 43 | 15 | 18 |

- **Medidas:**
  - 45 rotas e 75 operações, contadas nos `route.ts`, pelo mesmo critério que dá 69 na `main`;
  - 20 tabelas, contadas no banco local;
  - 304 testes ponta a ponta (`playwright --list`);
  - cobertura de 98,45% das linhas, 96,32% das instruções, 91,44% dos desvios e
    97,42% das funções (`npm run test:cov`).
- **PDF:**
  - 115 páginas e 126 entradas no sumário, todas apontando para a página certa;
  - 20 figuras com legenda e fonte.
- **Páginas curtas:**
  - as que fecham as Partes 02 e 03, por causa da quebra de página antes de cada Parte;
  - as que precedem as Figuras 16.1 e 17.1, que não cabem no resto da página;
  - a última.
- **"prévia" ligada ao feed:** só sobra como histórico, no balanço da seção 6, na
  22.1 e na linha 3.15 do histórico de versões.
- **Integração:** entrou na `main` em 01/12/2026, pelo PR #98.
