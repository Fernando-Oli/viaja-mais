---
id: S09-M-e2e-social
titulo: E2E do fluxo social
trilha: T1
responsavel: micael
revisor: fernando
semana: S09
requisitos: []
secoes_doc: [24]
branch: feat/S09-M-e2e-social
tipo: [tela]
depende_de: []
status: concluido
---
# E2E do fluxo social

> **Micael** · semana **S09** (21 a 27/10) · marco da semana: _Rede social ponta a ponta_

## 1. Contexto

_A preencher por quem assumir a atividade._

## 2. Arquivos afetados

_A preencher antes de comecar: caminhos concretos, incluindo migration se houver dado novo._

## 3. Passos

_A preencher._

## 4. O que testar

Obrigatórios pelo tipo (`tela`):

- [ ] E2E do fluxo com screenshot arquivado em `docs/pfc/evidências/`

**Roteiro de teste manual** — passo a passo reproduzível, com o resultado esperado
de cada passo. Quem revisa precisa conseguir repetir sem perguntar nada.

1. _A preencher._

## 5. O que validar

Critérios objetivos e binarios. Escritos **antes** da implementação, de propósito:
critério combinado depois que já existe código para defender deixa de ser critério.

- [ ] Funciona em mobile e desktop
- [ ] Feedback por `toast()`; sem `alert()` nem `confirm()`
- [ ] Estado de erro e de carregamento tratados

## 6. Evidência

- [ ] Saida dos testes
- [ ] Screenshot ou gravação do fluxo (se houver tela)
- [ ] Delta de cobertura (se mexeu em `lib/`)

## Encerramento

O plano não chegou a ser preenchido. O fluxo social ficou coberto de ponta a ponta pelos specs que cada atividade escreveu: `e2e/rede-social.spec.ts`, `seguir.spec.ts`, `solicitacoes.spec.ts`, `pesquisa.spec.ts`, `listas.spec.ts`, `posts.spec.ts`, `marcacoes.spec.ts`, `feed.spec.ts` e `curtir-comentar.spec.ts`, que rodam na esteira em computador e celular. Plano encerrado em 01/12/2026, na conferência do quadro, sem trabalho novo.
