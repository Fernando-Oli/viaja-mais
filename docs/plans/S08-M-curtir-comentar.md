---
id: S08-M-curtir-comentar
titulo: Curtir e comentar
trilha: T1
responsavel: fernando
revisor: micael
semana: S14
requisitos: [RF10.1, RF10.2, RF10.3, RF10.4]
secoes_doc: [13, 14, 22, 24, 25]
branch: feat/S08-M-curtir-comentar
tipo: [migration, rls, route-handler, tela]
depende_de: [S07-M-feed]
status: concluido
---
# Curtir e comentar

> **Fernando** · semana **S14** · atividade do Micael, assumida pelo Fernando em 01/12.
> O Micael revisa, porque o domínio é dele. A branch sai da `feat/S07-M-feed`,
> porque o botão de curtir vai no cartão do feed.

## 1. Contexto

Hoje não existe curtida nem comentário: os botões só existiam na prévia do feed,
que a S07-M-feed removeu. Esta atividade cobre quatro requisitos:

- **RF10.1:** curtir uma publicação.
- **RF10.2:** remover a própria curtida.
- **RF10.3:** comentar uma publicação.
- **RF10.4:** excluir o próprio comentário.

Vale a RNE-024: o autor da publicação também remove comentários feitos nela.

**Quem pode o quê.** Quem vê a publicação vê as curtidas e os comentários dela, e
só quem a vê curte ou comenta. "Ver" é a regra que já existe: `pode_ver_rede` do
autor, ou seja, o próprio autor, perfil público ou seguidor aceito. Curtida e
comentário não têm edição.

**Onde aparece.**
- **Cartão do feed:** coração com o total de curtidas, que alterna, e o balão com
  o total de comentários, que leva ao detalhe.
- **Detalhe (`/feed/<id>`):** o mesmo coração e a seção "Comentários", com o
  campo para escrever, a lista do mais recente para o mais antigo, "Carregar mais"
  e "Excluir" para quem pode excluir.

**Sem limite de frequência.** Curtir e comentar não avisam ninguém nem consomem
cota (RNE-044). Fica como risco residual, anotado na seção 25.

## 2. Arquivos afetados

- `supabase/migrations/20261201113859_social_curtidas_comentarios.sql` (novo):
  tabelas, policies, grants e a função de contagem (conteúdo abaixo)
- `lib/social/interacoes.ts` (novo): contagens, curtir, descurtir, listar,
  comentar e excluir comentário
- `lib/schemas/comentario.ts` (novo): `comentarioSchema`, com texto de 1 a 500
  caracteres depois de limpo
- `lib/social/post.ts`: `PostVisto` ganha `interacoes: { curtidas, curti, comentarios }`,
  montado em lote numa chamada só por página
- `app/api/social/posts/[postId]/curtida/route.ts` (novo): POST e DELETE
- `app/api/social/posts/[postId]/comentarios/route.ts` (novo): GET e POST
- `app/api/social/posts/[postId]/comentarios/[comentarioId]/route.ts` (novo): DELETE
- `components/social/curtir.tsx` (novo): o coração, com atualização otimista
- `components/social/comentarios.tsx` (novo): a seção de comentários do detalhe
- `components/social/post-no-feed.tsx`: coração e balão no cartão
- `components/social/post-detalhe.tsx` e `post-detalhe-modelo.ts`: coração,
  total e seção de comentários
- `types/database.ts`: regenerado
- `tests/api/banco-falso.ts`: as duas tabelas e a função
- `tests/api/social-curtidas-route.test.ts` e `tests/api/social-comentarios-route.test.ts` (novos)
- `tests/rls/19-curtidas-comentarios.test.ts` (novo)
- `tests/components/post-detalhe.test.tsx`: o dublê de `fetch` responde à lista de comentários
- `e2e/curtir-comentar.spec.ts` (novo)

### Migration, pronta

```sql
-- S08-M-curtir-comentar: curtidas (RF10.1, RF10.2) e comentários (RF10.3,
-- RF10.4) nas publicações da rede social.
--
-- Quem vê a publicação vê as curtidas e os comentários dela, e só quem a vê
-- curte ou comenta: as policies perguntam por `posts` com o papel de quem
-- consulta, então a policy de SELECT de `posts` (pode_ver_rede) vale dentro
-- delas. Cada um remove só a própria curtida e o próprio comentário; o autor
-- da publicação também remove os comentários feitos nela (RNE-024).
--
-- Nada é editável: curtida liga e desliga, comentário se escreve e se exclui.
-- Sem UPDATE em nenhuma das duas.


-- ---------------------------------------------------------------------------
-- 1. post_likes
-- ---------------------------------------------------------------------------
create table public.post_likes (
  post_id    uuid not null
    constraint post_likes_post_id_fkey references public.posts(id) on delete cascade,
  user_id    uuid not null
    constraint post_likes_user_id_fkey references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_likes_pkey primary key (post_id, user_id)
);

comment on table public.post_likes is
  'Curtida de uma publicação (RF10.1, RF10.2): uma por pessoa por publicação; sai com a publicação e com a conta.';

-- A PK cobre "as curtidas da publicação" (post_id primeiro). A FK de user_id
-- precisa do próprio índice: sem ele, apagar uma conta varre a tabela inteira.
create index post_likes_user_id_idx on public.post_likes (user_id);


-- ---------------------------------------------------------------------------
-- 2. post_comments
-- ---------------------------------------------------------------------------
-- O texto vazio, ou só de espaços e quebras de linha, não entra: o mesmo
-- btrim da legenda (20261118092400). O teto de 500 é o da rota.
create table public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null
    constraint post_comments_post_id_fkey references public.posts(id) on delete cascade,
  author_id  uuid not null
    constraint post_comments_author_id_fkey references public.profiles(id) on delete cascade,
  body       text not null
    constraint post_comments_body_check check (btrim(body, E' \t\r\n') <> '' and char_length(body) <= 500),
  created_at timestamptz not null default now()
);

comment on table public.post_comments is
  'Comentário numa publicação (RF10.3, RF10.4): até 500 caracteres; excluído pelo autor do comentário ou da publicação (RNE-024).';

-- A lista do detalhe: os comentários da publicação, do mais recente ao mais
-- antigo, pelo cursor (created_at, id). Cobre também a FK de post_id.
create index post_comments_post_recentes_idx on public.post_comments (post_id, created_at desc, id desc);
create index post_comments_author_id_idx on public.post_comments (author_id);


-- ---------------------------------------------------------------------------
-- 3. RLS
-- ---------------------------------------------------------------------------
alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;

-- "A publicação existe para quem consulta" = a policy de SELECT de posts.
create policy post_likes_select on public.post_likes
  for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_likes.post_id));

create policy post_likes_insert on public.post_likes
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.posts p where p.id = post_likes.post_id)
  );

create policy post_likes_delete on public.post_likes
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy post_comments_select on public.post_comments
  for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_comments.post_id));

-- Comentar exige username: o comentário mostra @username com link ao perfil,
-- como a publicação (posts_insert).
create policy post_comments_insert on public.post_comments
  for insert to authenticated
  with check (
    (select auth.uid()) = author_id
    and exists (select 1 from public.posts p where p.id = post_comments.post_id)
    and exists (
      select 1 from public.profiles pr
       where pr.id = (select auth.uid())
         and pr.username is not null
    )
  );

create policy post_comments_delete on public.post_comments
  for delete to authenticated
  using (
    (select auth.uid()) = author_id
    or exists (
      select 1 from public.posts p
       where p.id = post_comments.post_id
         and p.author_id = (select auth.uid())
    )
  );


-- ---------------------------------------------------------------------------
-- 4. Privilégios
-- ---------------------------------------------------------------------------
-- A base concede ALL a anon e a authenticated. Visitante sem sessão não tem o
-- que fazer aqui. Para o autenticado: ler, apagar, e inserir só as colunas que
-- são dele decidir — created_at e id vêm do banco.
revoke all on public.post_likes from anon, authenticated;
revoke all on public.post_comments from anon, authenticated;
grant select, delete on public.post_likes to authenticated;
grant insert (post_id, user_id) on public.post_likes to authenticated;
grant select, delete on public.post_comments to authenticated;
grant insert (post_id, author_id, body) on public.post_comments to authenticated;


-- ---------------------------------------------------------------------------
-- 5. Contagens de uma página de publicações
-- ---------------------------------------------------------------------------
-- Uma chamada por página (feed, detalhe): para cada publicação visível, o
-- total de curtidas, se a sessão curtiu e o total de comentários. SECURITY
-- INVOKER: só conta o que a sessão pode ver, e publicação invisível nem volta.
-- No máximo 50 ids por chamada.
create or replace function public.social_interacoes_dos_posts(ids uuid[])
returns table (post_id uuid, curtidas integer, curti boolean, comentarios integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id,
         (select count(*)::integer from public.post_likes l where l.post_id = p.id),
         exists (
           select 1 from public.post_likes l
            where l.post_id = p.id
              and l.user_id = (select auth.uid())
         ),
         (select count(*)::integer from public.post_comments c where c.post_id = p.id)
    from public.posts p
   where p.id = any (ids[1:50]);
$$;

comment on function public.social_interacoes_dos_posts(uuid[]) is
  'Curtidas, se a sessão curtiu, e comentários de cada publicação visível entre os ids pedidos (no máximo 50).';

revoke all on function public.social_interacoes_dos_posts(uuid[]) from public, anon;
grant execute on function public.social_interacoes_dos_posts(uuid[]) to authenticated, service_role;
```

### Contrato das rotas

| Rota | Sucesso | Erros |
|---|---|---|
| `POST /api/social/posts/[postId]/curtida` | **200** `{ curtidas, curti: true }`; repetir não duplica | 401 · 400 id fora do formato · 404 publicação que não existe ou que a sessão não vê |
| `DELETE /api/social/posts/[postId]/curtida` | **200** `{ curtidas, curti: false }`; sem curtida também é 200 | 401 · 400 · 404 |
| `GET /api/social/posts/[postId]/comentarios?cursor=` | **200** `{ comentarios, proximo }`, 20 por página, do mais recente ao mais antigo | 401 · 400 id ou cursor · 404 |
| `POST /api/social/posts/[postId]/comentarios` `{ texto }` | **201** `{ comentario }` | 401 · 400 texto vazio, só de invisíveis, acima de 500 ou campo extra · 403 sem username · 404 |
| `DELETE /api/social/posts/[postId]/comentarios/[comentarioId]` | **200** `{ ok: true }` | 401 · 400 · **403** quando a sessão vê o comentário mas não é autora dele nem da publicação · 404 |

O comentário sai como `{ id, autor: { username, full_name, avatar_url }, texto, created_at, proprio, pode_excluir }`.
Não traz `author_id`, `post_id`, e-mail nem caminho do Storage.

O 404 vale para "não existe" e para "você não vê", como no detalhe: a resposta não revela
que a publicação existe. Toda resposta sai com `Cache-Control: private, no-store`.

## 3. Passos

1. Migration acima. Depois, `npm run db:reset` e `npm run db:types`.
2. `lib/schemas/comentario.ts` e `lib/social/interacoes.ts`. A autorização é
   explícita e a RLS é a segunda linha:
   - toda rota lê a publicação primeiro (`lerPost` + `pode_ver_rede`): sem acesso, 404;
   - excluir comentário confere a autoria do comentário ou da publicação: sem nenhuma das duas, 403;
   - a escrita filtra também por `user_id` e `author_id`.
3. `montarPostsVistos` chama `social_interacoes_dos_posts` uma vez para a página toda.
4. As três rotas, no molde de `app/api/social/posts/[postId]/route.ts`.
5. **Tela.**
   - `BotaoCurtir`: `aria-pressed`, total ao lado e atualização otimista que
     volta atrás no erro, avisando por `toast()`.
   - Balão de comentários no cartão do feed.
   - `Comentarios` no detalhe:
     - campo com contador de 500 e "Publicar";
     - lista com foto, nome e link ao perfil;
     - "Excluir" com `ConfirmModal`;
     - "Carregar mais" e os estados de carregando, vazio e erro.
6. Testes: RLS, integração, o componente do detalhe ajustado, E2E com capturas.

O documento (seções 13, 14, 22, 24 e 25) entra na leva final de conciliação.

## 4. O que testar

Obrigatórios pelo tipo (`migration`, `rls`, `route-handler`, `tela`):

- [x] **Aplicação limpa:** `npm run db:reset` aplica tudo do zero, e
  `tests/rls/00-estrutura` continua verde (toda tabela com RLS e com policy).
- [x] **RLS com contas diferentes**, em `tests/rls/19-curtidas-comentarios.test.ts`.
  Contas: Priv (autora, privada), Segue (seguidora aceita da Priv), Fora (não segue),
  Pub (autora pública) e SemNome (sem username).
  - [x] Na publicação da Priv, a Fora não curte, não comenta e não lê curtidas nem comentários.
    O INSERT dá `42501` e o SELECT volta vazio.
  - [x] A Segue curte, comenta e lê.
  - [x] Ninguém curte em nome de outra pessoa: INSERT com `user_id` alheio dá `42501`.
  - [x] Ninguém comenta em nome de outra pessoa: INSERT com `author_id` alheio dá `42501`.
  - [x] A Fora não apaga a curtida da Segue: o DELETE volta 0 linhas.
  - [x] **Exclusão de comentário:**
    - [x] o autor do comentário exclui o próprio;
    - [x] a autora da publicação exclui o comentário de outra pessoa;
    - [x] uma terceira pessoa que vê a publicação não exclui (0 linhas).
  - [x] UPDATE em qualquer das duas tabelas dá `42501`.
  - [x] Inserir `created_at` ou `id` dá `42501`.
  - [x] Curtir duas vezes dá `23505`.
  - [x] Comentário vazio, só de espaços ou com 501 caracteres dá `23514`.
  - [x] A SemNome não comenta (`42501`), mas curte.
  - [x] anon não lê nem escreve, e não executa `social_interacoes_dos_posts`.
  - [x] Apagar a publicação leva as curtidas e os comentários dela.
  - [x] **Contagem:** com o JWT da Fora, `social_interacoes_dos_posts` com o id da
    publicação da Priv não devolve linha. Com o da Segue, devolve os totais certos e
    `curti` verdadeiro só para quem curtiu.
- [x] **Integração das curtidas**, em `tests/api/social-curtidas-route.test.ts`:
  - [x] 200 ao curtir;
  - [x] repetir não duplica;
  - [x] descurtir dá 200, e sem curtida também;
  - [x] o total vem da contagem;
  - [x] 401;
  - [x] 400 com id fora do formato;
  - [x] 404 com publicação inexistente e com a da Eva (privada, não seguida),
    com corpo igual nos dois casos;
  - [x] 500 genérico quando o banco falha.
- [x] **Integração dos comentários**, em `tests/api/social-comentarios-route.test.ts`:
  - [x] GET 200 com as chaves exatas e o mais recente primeiro;
  - [x] paginação de 20 em 20 sem repetir, com empate na data;
  - [x] POST 201 com o texto limpo;
  - [x] 400 com texto vazio, só de invisíveis, com 501 caracteres, campo extra e JSON inválido;
  - [x] 403 sem username;
  - [x] DELETE 200 pelo autor do comentário e pela autora da publicação;
  - [x] **403** para uma terceira pessoa;
  - [x] 404 com comentário de outra publicação e com publicação invisível;
  - [x] 401 em todos os métodos;
  - [x] sem chave proibida nem caminho cru;
  - [x] `pode_excluir` certo para cada papel.
- [x] **Contagens no `PostVisto`:** o detalhe e o feed trazem `interacoes` em
  **uma** chamada a `social_interacoes_dos_posts` por página.
- [x] **Cobertura:** `lib/social/interacoes.ts` e `lib/schemas/comentario.ts` com pelo menos 70%.
- [x] **E2E**, em `e2e/curtir-comentar.spec.ts`, no computador e no celular, com
  capturas em `docs/pfc/evidencias/S08-M-curtir-comentar-*.png`.

**Roteiro de teste manual**

1. Entrar como `teste.d@viajamais.local` (Davi), seguir a Carla e abrir `/feed`.
   Esperado: o cartão da publicação da Carla mostra o coração com 0 e o balão com 0.
2. Clicar no coração. Esperado: ele fica preenchido e o total vai a 1. Recarregar
   a página: continua 1 e preenchido.
3. Clicar no balão. Esperado: abre o detalhe na seção "Comentários", com "Nenhum
   comentário ainda".
4. Escrever "Que vista!" e publicar. Esperado: o comentário aparece no topo da lista,
   com o nome do Davi, e o total de comentários vai a 1.
5. Tentar publicar um comentário só com espaços. Esperado: o botão fica desabilitado.
   Se o pedido for mandado direto, a rota responde 400.
6. Entrar como a Carla, autora, e abrir o mesmo detalhe. Esperado: o comentário do
   Davi tem "Excluir". Excluir e confirmar: ele some e o total volta a 0.
7. Como Davi, abrir uma publicação do Bruno (privado, não seguido) pelo endereço.
   Esperado: "Esta publicação não está disponível". `POST .../curtida` responde 404.
8. Repetir os passos 2 a 4 com largura de 390 px. Esperado: coração, balão e campo
   cabem sem rolagem horizontal.

## 5. O que validar

- [x] Toda tabela nova tem RLS habilitada e policy de SELECT, INSERT e DELETE, sem
  UPDATE. Os grants de INSERT são por coluna e anon não tem privilégio nenhum.
- [x] Uma conta que não vê a publicação (perfil privado, não seguido) não curte,
  não comenta, não lê e não conta nada dela. Isso vale pela rota (404) **e** direto
  pela Data API com o JWT dela (`42501` ou vazio).
- [x] Excluir comentário: só o autor do comentário ou a autora da publicação
  (RNE-024). Uma terceira pessoa recebe 403 da rota, e a policy apaga 0 linhas.
- [x] O corpo é validado por zod, com campos extraídos um a um. `.strict()` recusa
  campo extra, e nenhum `...body` vai ao banco.
- [x] Curtir e descurtir são idempotentes: repetir não duplica nem dá erro.
- [x] As respostas não trazem `author_id`, `user_id`, `post_id`, e-mail nem caminho
  do Storage. Saem com `Cache-Control: private, no-store`.
- [x] O feed e o detalhe mostram os totais sem uma consulta por publicação: uma
  chamada de contagem por página.
- [x] A tela funciona no computador e no celular. Curtir é otimista e volta atrás no
  erro, com `toast()`. Excluir passa por `ConfirmModal`, sem `alert()` nem `confirm()`.
- [x] O feed, o detalhe, a grade e os E2E de posts e do feed continuam verdes.

## 6. Evidência

- [x] Saída dos testes: integração, RLS, componente e E2E.
- [x] Capturas do cartão curtido e do detalhe com comentário, no computador e no celular.
- [x] Cobertura de `lib/social/interacoes.ts` e `lib/schemas/comentario.ts`.

## Andamento

- **Migration:** `npm run db:reset` aplicou tudo do zero. `types/database.ts` foi
  regenerado. `tests/rls/00-estrutura` continua verde: as duas tabelas têm RLS
  e policy.
- **RLS:** os 16 casos de `tests/rls/19-curtidas-comentarios.test.ts` passaram. A
  suíte de RLS inteira passou: 503 casos em 23 arquivos.
- **Integração:** 41 casos passaram, 16 em `social-curtidas-route.test.ts` e 25 em
  `social-comentarios-route.test.ts`.
- **Componentes:** 17 casos de `tests/components/interacoes.test.tsx` passaram, e o
  `post-detalhe.test.tsx` foi ajustado. O dublê da publicação responde em fila;
  os comentários e a curtida têm o próprio dublê.
- **Cobertura:** `lib/social/interacoes.ts` e `lib/schemas/comentario.ts` estão com
  100% das linhas; `lib/social/contagens.ts` também, com 75% dos desvios (o
  caminho do 42501).
- **Suíte completa:** 1.759 testes passaram; lint com 0 erros; typecheck limpo.
  A rastreabilidade ficou em 140, 90 e 94, sem inconsistência.
- **E2E:** `e2e/curtir-comentar.spec.ts` passou nos 5 casos, no computador e no
  celular. Junto com `feed`, `posts` e `acessibilidade`, foram 72 casos aprovados
  e 2 pulados.
- **Achado no E2E, corrigido antes do commit:** quem publicava um comentário e já
  digitava o seguinte perdia o texto novo quando o primeiro voltava. Agora o campo
  só é limpo se ainda tem o texto que foi enviado.
- **Decisão:** enquanto o pedido de curtir está no ar, outro clique no coração é
  ignorado, para os dois pedidos não se cruzarem. O E2E espera a resposta antes de
  clicar de novo.
- **Produção:** depois do merge, a migration `20261201113859_social_curtidas_comentarios.sql`
  precisa ser aplicada à mão no SQL Editor, depois da do feed. Sem ela, o feed e o
  detalhe respondem 500, porque `PostVisto` passa a contar as interações.
- **Integração:** entrou na `main` em 01/12/2026, pelo PR #97.
