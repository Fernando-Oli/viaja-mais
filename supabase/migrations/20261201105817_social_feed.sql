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
