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
