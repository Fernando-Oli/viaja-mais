---
id: S07-M-feed
titulo: Feed com paginação por cursor
trilha: T1
responsavel: fernando
revisor: micael
semana: S14
requisitos: [RF09.8, RF09.11]
secoes_doc: [14, 22, 24]
branch: feat/S07-M-feed
tipo: [migration, rls, route-handler, tela]
depende_de: []
status: concluido
---
# Feed com paginação por cursor

> **Fernando** · semana **S14** · atividade do Micael, assumida pelo Fernando em 01/12.
> O Micael revisa, porque o domínio é dele.

## 1. Contexto

Hoje o `/feed` mostra uma prévia com dados de exemplo (`components/prototipo/feed-exemplo.tsx`).
As publicações reais só aparecem na grade de cada perfil. Esta atividade troca a prévia pelo feed de verdade:

- **RF09.8.** As publicações de quem a pessoa segue com vínculo aceito, mais as dela,
  da mais recente para a mais antiga.
- **RF09.11.** Quando essas acabam, ou se a pessoa ainda não segue ninguém, aparecem
  as **sugestões**: publicações de perfis públicos que ela ainda não segue.

A ordem é a do Instagram: primeiro quem você segue, depois "Sugestões para você".
Não há intercalação. Com duas listas separadas, cada uma tem um cursor só, e
nenhuma publicação repete nem pula.

A paginação é por cursor `(created_at, id)`, não por offset. Com offset, uma
publicação nova durante a rolagem empurra a lista e repete um item na página
seguinte. O cursor é o mesmo da grade do perfil (`lerCursor` e `codificarCursor`
em `lib/social/post.ts`).

Curtir e comentar ficam fora desta atividade: são a S08-M-curtir-comentar.

## 2. Arquivos afetados

- `supabase/migrations/20261201105817_social_feed.sql` (novo) — índice e as duas
  funções do feed (conteúdo abaixo)
- `lib/social/feed.ts` (novo) — `paginaDoFeed()`: chama a função da seção, lê as
  linhas e monta `PostVisto[]` com `montarPostsVistos`
- `app/api/social/feed/route.ts` (novo) — `GET /api/social/feed?secao=&cursor=`
- `components/social/feed.tsx` (novo) — a lista, "Carregar mais", a passagem para
  as sugestões, e os estados vazio, de carregando e de erro
- `components/social/post-no-feed.tsx` (novo) — o cartão de uma publicação no feed
- `app/(rede-social)/feed/page.tsx` — troca a prévia pelo feed real
- `components/prototipo/feed-exemplo.tsx` — sai (fica sem uso)
- `types/database.ts` — regenerado (`npm run db:types`)
- `tests/api/banco-falso.ts` — as duas funções no banco falso
- `tests/api/social-feed-route.test.ts` (novo) — integração da rota
- `tests/rls/18-feed.test.ts` (novo) — as funções contra o banco real, com contas diferentes
- `e2e/feed.spec.ts` (novo) — o fluxo no navegador, com capturas

### Migration, pronta

```sql
-- S07-M-feed: o feed da rede social (RF09.8) e as sugestões (RF09.11).
--
-- Duas funções que devolvem só (id, created_at) da página pedida, em ordem
-- (created_at desc, id desc), a partir de um cursor (antes_em, antes_id). A
-- rota lê as linhas completas depois, por id, com as colunas de sempre
-- (COLUNAS_POST_VISTO): a função não precisa saber do formato da resposta, e o
-- grant por coluna de `posts` (sem trip_id) continua valendo.
--
-- SECURITY INVOKER de propósito: rodam com o papel de quem chama, então a
-- policy de SELECT de `posts` (pode_ver_rede) e a de `follows` (só os próprios
-- vínculos) continuam valendo dentro delas. A regra do feed está escrita no
-- WHERE e a RLS é a segunda linha: se o WHERE errar, a policy ainda esconde o
-- perfil privado que a sessão não segue.

-- As sugestões percorrem `posts` inteira pela data; o feed de quem se segue
-- usa o índice por autor que já existe (posts_autor_recentes_idx).
create index if not exists posts_recentes_idx
  on public.posts (created_at desc, id desc);

-- RF09.8: as publicações da própria sessão e de quem ela segue com vínculo aceito.
create or replace function public.social_feed_seguindo(
  antes_em timestamptz default null,
  antes_id uuid default null,
  limite integer default 13
)
returns table (id uuid, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.created_at
    from public.posts p
   where p.author_id in (
           select (select auth.uid())
           union all
           select f.followee_id
             from public.follows f
            where f.follower_id = (select auth.uid())
              and f.status = 'accepted'
         )
     and (antes_em is null or (p.created_at, p.id) < (antes_em, antes_id))
   order by p.created_at desc, p.id desc
   limit least(greatest(coalesce(limite, 13), 1), 50);
$$;

comment on function public.social_feed_seguindo(timestamptz, uuid, integer) is
  'Feed (RF09.8): ids das publicações da sessão e de quem ela segue com vínculo aceito, por (created_at desc, id desc), depois do cursor. No máximo 50.';

-- RF09.11: publicações de perfis públicos que a sessão não segue, sem as dela.
create or replace function public.social_feed_sugestoes(
  antes_em timestamptz default null,
  antes_id uuid default null,
  limite integer default 13
)
returns table (id uuid, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.created_at
    from public.posts p
    join public.profiles pr on pr.id = p.author_id and pr.is_public
   where p.author_id <> (select auth.uid())
     and not exists (
           select 1
             from public.follows f
            where f.follower_id = (select auth.uid())
              and f.followee_id = p.author_id
              and f.status = 'accepted'
         )
     and (antes_em is null or (p.created_at, p.id) < (antes_em, antes_id))
   order by p.created_at desc, p.id desc
   limit least(greatest(coalesce(limite, 13), 1), 50);
$$;

comment on function public.social_feed_sugestoes(timestamptz, uuid, integer) is
  'Sugestões do feed (RF09.11): ids das publicações de perfis públicos que a sessão não segue, sem as dela, por (created_at desc, id desc), depois do cursor. No máximo 50.';

-- EXECUTE sai de public E de anon: o ALTER DEFAULT PRIVILEGES da base concede
-- a anon nominalmente (ver pode_ver_rede, 20261007105848).
revoke all on function public.social_feed_seguindo(timestamptz, uuid, integer) from public, anon;
revoke all on function public.social_feed_sugestoes(timestamptz, uuid, integer) from public, anon;
grant execute on function public.social_feed_seguindo(timestamptz, uuid, integer) to authenticated, service_role;
grant execute on function public.social_feed_sugestoes(timestamptz, uuid, integer) to authenticated, service_role;
```

### Contrato da rota

`GET /api/social/feed?secao=seguindo|sugestoes&cursor=<opaco>`. Quando `secao` não vem, vale `seguindo`.

| Caso | Resposta |
|---|---|
| Sessão válida | **200** `{ posts: PostVisto[], proximo: string \| null }`, 12 por página |
| Sem sessão | **401** |
| `secao` fora da lista, ou cursor que não é nosso | **400**, sem ir ao banco |
| Erro do banco | **500** genérico; o detalhe fica no log |

`PostVisto` é o mesmo objeto do detalhe e da grade, montado só em `montarPostsVistos`.
Ele nunca traz `trip_id`, `author_id`, caminho do Storage nem e-mail. A resposta sai
com `Cache-Control: private, no-store`, porque as fotos vão como links assinados.

Não existe caso de **403**: a rota não recebe recurso de outra pessoa, porque o
feed é sempre o da sessão. O equivalente do 403 é o teste de isolamento: a
publicação de perfil privado que a sessão não segue não aparece em nenhuma das
duas seções.

## 3. Passos

1. Migration acima. Depois, `npm run db:reset` e `npm run db:types`.
2. `lib/social/feed.ts`, que faz quatro coisas:
   - chama `rpc("social_feed_seguindo" | "social_feed_sugestoes")` com `limite = 13`;
   - lê as 12 primeiras linhas por `in("id", ids)` com `COLUNAS_POST_VISTO`;
   - reordena pela ordem da função e monta com `montarPostsVistos`;
   - devolve `proximo` quando veio a 13ª linha.
3. Rota `GET /api/social/feed` no molde da grade do perfil (`responder`, `lerCursor`, zod no `secao`).
4. `PostNoFeed`: autora com foto e link ao perfil, carrossel (ou `CapaViagem` no
   post de viagem sem foto), título e destino da viagem, legenda em até 3 linhas,
   data e link "Ver publicação" para `/feed/<id>`.
5. `Feed`:
   - começa por `seguindo` e mostra "Carregar mais" enquanto houver `proximo`;
   - quando `seguindo` acaba, mostra "Você já viu tudo de quem segue" e passa para
     "Sugestões para você", também com "Carregar mais";
   - sem nenhuma publicação de quem segue, diz isso, oferece "Pesquisar pessoas" e
     já mostra as sugestões;
   - erro de rede: `toast()` e "Tentar de novo";
   - 401: "Sua sessão expirou".
6. A página `/feed` usa `Feed` e perde o selo de prévia; `feed-exemplo.tsx` sai.
7. Testes: integração, RLS, E2E com capturas.

O documento (seções 14, 22 e 24) entra na leva final de conciliação, junto com
curtir e comentar, para os números mudarem uma vez só.

## 4. O que testar

Obrigatórios pelo tipo (`migration`, `rls`, `route-handler`, `tela`):

- [x] **Aplicação limpa:** `npm run db:reset` aplica todas as migrations do zero, com esta incluída, e o seed roda.
- [x] **RLS com contas diferentes**, em `tests/rls/18-feed.test.ts`. Contas: A (privada), B e C (públicas).
  - [x] **Seguindo (B):** sem seguir ninguém, B vê só as próprias publicações.
  - [x] Depois de seguir C, B vê as de C, da mais recente para a mais antiga.
  - [x] Com pedido **pendente** para A, as de A não aparecem.
  - [x] Depois do aceite, as de A aparecem.
  - [x] Depois de deixar de seguir, as de A somem de novo.
  - [x] **Sugestões (B):** aparecem as de C enquanto B não a segue, e nunca as de B.
  - [x] Nunca aparecem as de A (privada), nem com vínculo aceito.
  - [x] Quando B passa a seguir C, as de C saem das sugestões.
  - [x] **Cursor:** a página seguinte começa depois do cursor, sem repetir. Com
    `created_at` empatado, o desempate é pelo `id`.
  - [x] **Limite:** acima de 50 vira 50; abaixo de 1 vira 1.
  - [x] **anon:** chamar qualquer uma das funções dá `42501`.
  - [x] **Explorar a função direto:** mesmo chamando-a pela Data API com o JWT de B,
    as linhas de A não voltam.
- [x] **Integração da rota**, em `tests/api/social-feed-route.test.ts`, com o banco falso:
  - [x] **200 em `seguindo`:** publicações da sessão e de quem ela segue. As chaves
    exatas do `PostVisto`; nenhuma chave proibida; nenhum caminho cru do Storage.
  - [x] **200 em `sugestoes`:** só perfis públicos não seguidos, sem os da sessão.
  - [x] **Paginação:** 26 publicações em 3 páginas de no máximo 12, sem repetir nem
    pular, inclusive com `created_at` empatado.
  - [x] **Página vazia:** `{ posts: [], proximo: null }`, sem consulta a `posts` nem ao Storage.
  - [x] **401** sem sessão.
  - [x] **400:** `secao=outra`; cursor adulterado. Nos dois casos, nenhuma função chamada.
  - [x] **Isolamento**, o equivalente do 403: com a policy de SELECT de `posts`
    "desligada" no banco falso, a publicação da Eva (privada, não seguida) continua fora.
    A regra está na função, não só na RLS.
  - [x] **500** genérico quando a função falha, sem o detalhe do banco.
- [x] **E2E**, em `e2e/feed.spec.ts`, no computador e no celular, com capturas em
  `docs/pfc/evidencias/S07-M-feed-chromium.png` e `-mobile.png`.

**Roteiro de teste manual**

1. Entrar como `teste.d@viajamais.local` (Davi, público), que não segue ninguém,
   e abrir `/feed`. Esperado: "Você ainda não segue ninguém com publicações",
   botão "Pesquisar pessoas" e, abaixo, "Sugestões para você" com as publicações
   da Carla e da Ana (públicas). Nenhuma do Bruno (privado).
2. Abrir o perfil da Carla e clicar em "Seguir". Voltar ao `/feed`. Esperado: a
   publicação da Carla aparece em cima, na lista de quem segue, e sai das sugestões.
3. Em outra janela, entrar como Bruno e criar uma publicação. Com o Davi, recarregar
   o `/feed`. Esperado: a do Bruno não aparece em lugar nenhum.
4. Com o Davi, pedir para seguir o Bruno; com o Bruno, aceitar. Recarregar o feed
   do Davi. Esperado: a publicação do Bruno aparece na lista de quem segue.
5. Clicar em "Ver publicação" num cartão. Esperado: abre `/feed/<id>` com o
   detalhe, igual ao que abre pela grade do perfil.
6. Repetir o passo 1 com largura de 390 px. Esperado: os cartões ocupam a largura
   toda, sem rolagem horizontal, e "Carregar mais" fica alcançável.

## 5. O que validar

- [x] `GET /api/social/feed` sem sessão responde 401 e não chama nenhuma função do banco.
- [x] Com a sessão do Davi, que não segue o Bruno (privado), nenhuma das duas seções
  devolve publicação do Bruno, nem chamando a função direto pela Data API com o
  JWT do Davi.
- [x] As sugestões nunca trazem publicação da própria sessão nem de quem ela já segue
  com vínculo aceito.
- [x] Paginar até o fim entrega cada publicação exatamente uma vez, na ordem
  `(created_at desc, id desc)`, em páginas de no máximo 12.
- [x] `secao` e `cursor` passam por validação antes de qualquer consulta: um valor
  inválido dá 400 sem tocar no banco.
- [x] A resposta tem só as chaves do `PostVisto`: sem `trip_id`, `author_id`, e-mail,
  caminho do Storage, `budget` ou `notes`. Sai com `Cache-Control: private, no-store`.
- [x] As duas funções são `security invoker`, com `search_path = ''`. Têm EXECUTE só
  para `authenticated` e `service_role`, e limite de no máximo 50 linhas.
- [x] A tela funciona no computador e no celular (390 px). Carregando, vazio e erro
  são tratados. O feedback é por `toast()`, sem `alert()` nem `confirm()`.
- [x] O detalhe `/feed/<id>`, a grade do perfil e o E2E de posts continuam verdes.

## 6. Evidência

- [x] Saída dos testes: integração, RLS e E2E.
- [x] Capturas do feed no computador e no celular.
- [x] Cobertura de `lib/social/feed.ts`, de pelo menos 70%.

## Andamento

- **Migration:** `npm run db:reset` aplicou todas as migrations do zero, com esta
  incluída, e o seed rodou. `types/database.ts` foi regenerado.
- **RLS:** os 12 casos de `tests/rls/18-feed.test.ts` passaram. A suíte de RLS inteira
  passou: 487 casos em 22 arquivos.
- **Integração:** os 18 casos de `tests/api/social-feed-route.test.ts` passaram.
  Em `lib/social/feed.ts`, a cobertura é de 100% das linhas e 88,9% dos desvios.
  Os dois desvios sem teste são os `?? []` de resposta nula do banco.
- **Suíte completa:** 1.701 testes passaram; lint com 0 erros; typecheck limpo.
  A rastreabilidade ficou em 140 no catálogo, 86 no código e 90 com teste, sem inconsistência.
- **E2E:** `e2e/feed.spec.ts` passou nos 4 casos, no computador e no celular.
  As capturas estão em `docs/pfc/evidencias/S07-M-feed-*.png` e
  `S07-M-feed-sugestoes-*.png`.
- **Specs que abrem o `/feed`:** posts, rede-social, solicitacoes, csp e
  acessibilidade. Passaram 103 casos e 2 foram pulados.
  - Houve uma falha intermitente em `solicitacoes.spec.ts`: o contador do perfil do
    Bruno mostrou "— seguidores". Ela passou ao repetir, na mesma ordem e junto com
    o `feed.spec.ts`, e não passa pelo feed.
- **Produção:** depois do merge, a migration `20261201105817_social_feed.sql` precisa
  ser aplicada à mão no SQL Editor, como as outras. Sem ela, `/api/social/feed`
  responde 500.
- **Integração:** entrou na `main` em 01/12/2026, pelo PR #96.
