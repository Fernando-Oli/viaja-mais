import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest"
import { type SupabaseClient } from "@supabase/supabase-js"
import { Client } from "pg"
import { SENHA_TESTE } from "../fixtures/usuarios"
import { CONEXAO, logar, novoCliente } from "./apoio"

/**
 * O feed (S07-M-feed, migration 20261201105817): `social_feed_seguindo`
 * (RF09.8) e `social_feed_sugestoes` (RF09.11), chamadas pela Data API com o
 * JWT de cada pessoa, como a rota as chama.
 *
 * Mesmo princípio de 04-social e 12-trip-posts: cada pessoa loga de verdade
 * pelo GoTrue com a chave anon; a conexão direta só monta o estado (contas,
 * vínculos e posts com data escolhida) e tudo o que ela cria sai no fim.
 *
 * Papéis: a Priv (perfil privado), a Bete e a Cora (públicas). A Bete é quem
 * olha o feed. As sugestões veem toda publicação pública do banco local (as do
 * seed também), então os testes delas conferem só os posts criados aqui.
 *
 * O que se prova:
 *   - seguindo: as próprias e as de quem a Bete segue com vínculo aceito; o
 *     pedido pendente não abre; deixar de seguir fecha de novo;
 *   - sugestões: só perfis públicos que a Bete não segue, nunca as dela, nunca
 *     as da Priv, nem com vínculo aceito;
 *   - cursor `(created_at, id)`: sem repetir nem pular, com empate na data;
 *   - limite entre 1 e 50;
 *   - anon não executa nenhuma das duas.
 *
 * @RF09.8 @RF09.11 @RNF02.4
 */

const VIOLA_RLS_OU_GRANT = "42501"
const marca = `f${Date.now().toString(36)}`

type Ator = { id: string; cliente: SupabaseClient }

let db: Client
let priv: Ator
let bete: Ator
let cora: Ator
const contas: string[] = []

/** Conta descartável e logável, como as do seed.sql; o perfil nasce pelo trigger. */
async function criarAtor(rotulo: string, publico: boolean): Promise<Ator> {
  const email = `feed.${marca}.${rotulo}@viajamais.local`
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (
       instance_id, id, aud, role, email, encrypted_password,
       email_confirmed_at, created_at, updated_at,
       raw_app_meta_data, raw_user_meta_data,
       confirmation_token, recovery_token, email_change_token_new, email_change
     ) values (
       '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
       $1, extensions.crypt($2, extensions.gen_salt('bf')),
       now(), now(), now(),
       '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', $3::text),
       '', '', '', ''
     ) returning id`,
    [email, SENHA_TESTE, `Feed ${rotulo}`],
  )
  const id = rows[0].id
  contas.push(id)
  await db.query(
    `insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1::uuid, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true),
             'email', $3::text, now(), now(), now())`,
    [id, email, id],
  )
  await db.query("update public.profiles set username = $2, is_public = $3 where id = $1", [id, `${marca}_${rotulo}`, publico])
  const { cliente } = await logar(email)
  return { id, cliente }
}

/** Post de foto gravado direto, com a data escolhida (para ordenar e empatar). */
async function postar(autor: string, quando: string, id?: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.posts (id, author_id, photos, caption, created_at, updated_at)
     values (coalesce($4::uuid, gen_random_uuid()), $1::uuid, array[$1::text || '/' || gen_random_uuid() || '.webp'], $2, $3::timestamptz, $3::timestamptz)
     returning id`,
    [autor, `post de teste ${marca}`, quando, id ?? null],
  )
  return rows[0].id
}

async function seguir(seguidor: string, seguido: string, status: "accepted" | "pending") {
  await db.query(
    `insert into public.follows (follower_id, followee_id) values ($1, $2)
     on conflict (follower_id, followee_id) do nothing`,
    [seguidor, seguido],
  )
  await db.query("update public.follows set status = $3 where follower_id = $1 and followee_id = $2", [seguidor, seguido, status])
}

async function feed(ator: Ator, funcao: "social_feed_seguindo" | "social_feed_sugestoes", args: Record<string, unknown> = {}) {
  const { data, error } = await ator.cliente.rpc(funcao, args)
  expect(error).toBeNull()
  return (data ?? []) as { id: string; created_at: string }[]
}

const ids = (linhas: { id: string }[]) => linhas.map((l) => l.id)
const nossos = (linhas: { id: string }[], deles: string[]) => ids(linhas).filter((id) => deles.includes(id))

let dePriv: string[]
let deBete: string[]
let deCora: string[]

beforeAll(async () => {
  db = new Client({ connectionString: CONEXAO })
  await db.connect()
  priv = await criarAtor("priv", false)
  bete = await criarAtor("bete", true)
  cora = await criarAtor("cora", true)
  dePriv = [await postar(priv.id, "2026-11-20T10:00:00Z"), await postar(priv.id, "2026-11-22T10:00:00Z")]
  deBete = [await postar(bete.id, "2026-11-21T10:00:00Z")]
  deCora = [await postar(cora.id, "2026-11-23T10:00:00Z"), await postar(cora.id, "2026-11-19T10:00:00Z")]
})

afterEach(async () => {
  await db.query("delete from public.follows where follower_id = any($1::uuid[])", [contas])
})

afterAll(async () => {
  try {
    if (contas.length) {
      await db.query("delete from public.posts where author_id = any($1::uuid[])", [contas])
      await db.query("delete from auth.users where id = any($1::uuid[])", [contas])
      await db.query("delete from public.fotos_a_remover where split_part(caminho, '/', 1) = any($1::text[])", [contas])
    }
  } finally {
    await db.end()
  }
})

describe("social_feed_seguindo (@RF09.8)", () => {
  it("sem seguir ninguém, só as próprias", async () => {
    expect(ids(await feed(bete, "social_feed_seguindo"))).toEqual(deBete)
  })

  it("seguindo a Cora, as dela entram, da mais recente à mais antiga, misturadas com as próprias", async () => {
    await seguir(bete.id, cora.id, "accepted")
    expect(ids(await feed(bete, "social_feed_seguindo"))).toEqual([deCora[0], deBete[0], deCora[1]])
  })

  it("pedido pendente para a Priv não abre; o aceite abre; deixar de seguir fecha de novo", async () => {
    await seguir(bete.id, priv.id, "pending")
    expect(nossos(await feed(bete, "social_feed_seguindo"), dePriv)).toEqual([])

    await seguir(bete.id, priv.id, "accepted")
    expect(nossos(await feed(bete, "social_feed_seguindo"), dePriv)).toEqual([dePriv[1], dePriv[0]])

    await db.query("delete from public.follows where follower_id = $1 and followee_id = $2", [bete.id, priv.id])
    expect(nossos(await feed(bete, "social_feed_seguindo"), dePriv)).toEqual([])
  })

  it("o seguidor vê; quem é seguido não ganha as publicações de quem o segue", async () => {
    await seguir(bete.id, cora.id, "accepted")
    expect(nossos(await feed(cora, "social_feed_seguindo"), deBete)).toEqual([])
  })
})

describe("social_feed_sugestoes (@RF09.11)", () => {
  it("as públicas de quem a Bete não segue; nunca as dela; nunca as da Priv", async () => {
    const linhas = await feed(bete, "social_feed_sugestoes", { limite: 50 })
    expect(nossos(linhas, deCora)).toEqual(deCora)
    expect(nossos(linhas, deBete)).toEqual([])
    expect(nossos(linhas, dePriv)).toEqual([])
  })

  it("quem a Bete passa a seguir sai das sugestões; a Priv não entra nem com vínculo aceito", async () => {
    await seguir(bete.id, cora.id, "accepted")
    await seguir(bete.id, priv.id, "accepted")
    const linhas = await feed(bete, "social_feed_sugestoes", { limite: 50 })
    expect(nossos(linhas, [...deCora, ...dePriv, ...deBete])).toEqual([])
  })

  it("estão em ordem (created_at desc, id desc)", async () => {
    const linhas = await feed(bete, "social_feed_sugestoes", { limite: 50 })
    const chaves = linhas.map((l) => [Date.parse(l.created_at), l.id] as const)
    const ordenadas = [...chaves].sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? 1 : -1) : b[0] - a[0]))
    expect(chaves).toEqual(ordenadas)
  })
})

describe("cursor, limite e visitante", () => {
  it("o cursor continua depois do último, sem repetir nem pular, com empate na data desempatado pelo id", async () => {
    const empate = "2026-11-25T12:00:00Z"
    // Ids em ordem crescente conhecida: o desempate é `id desc`.
    const empatados = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()].sort()
    for (const id of empatados) await postar(bete.id, empate, id)
    try {
      const todos = ids(await feed(bete, "social_feed_seguindo", { limite: 50 }))
      expect(todos.slice(0, 3)).toEqual([...empatados].reverse())

      const vistos: string[] = []
      let pagina = await feed(bete, "social_feed_seguindo", { limite: 2 })
      while (pagina.length > 0) {
        vistos.push(...ids(pagina))
        const ultimo = pagina[pagina.length - 1]
        pagina = await feed(bete, "social_feed_seguindo", { antes_em: ultimo.created_at, antes_id: ultimo.id, limite: 2 })
      }
      expect(vistos).toEqual(todos)
    } finally {
      await db.query("delete from public.posts where id = any($1::uuid[])", [empatados])
    }
  })

  it("o limite fica entre 1 e 50", async () => {
    await db.query(
      `insert into public.posts (author_id, photos, created_at)
       select $1::uuid, array[$1::text || '/' || gen_random_uuid() || '.webp'], now() - (n || ' minutes')::interval
         from generate_series(1, 52) as n`,
      [cora.id],
    )
    try {
      expect(await feed(bete, "social_feed_sugestoes", { limite: 500 })).toHaveLength(50)
      expect(await feed(bete, "social_feed_sugestoes", { limite: 0 })).toHaveLength(1)
      expect(await feed(bete, "social_feed_sugestoes", { limite: -7 })).toHaveLength(1)
    } finally {
      await db.query("delete from public.posts where author_id = $1 and caption is null", [cora.id])
    }
  })

  it.each(["social_feed_seguindo", "social_feed_sugestoes"])("anon não executa %s", async (funcao) => {
    const { data, error } = await novoCliente().rpc(funcao)
    expect(data).toBeNull()
    expect(error?.code).toBe(VIOLA_RLS_OU_GRANT)
  })

  it("as duas são security invoker, com search_path vazio e EXECUTE só para authenticated e service_role", async () => {
    const { rows } = await db.query<{ nome: string; definer: boolean; config: string[]; anon: boolean; auth: boolean }>(
      `select p.proname as nome, p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('social_feed_seguindo', 'social_feed_sugestoes')
        order by p.proname`,
    )
    expect(rows).toEqual([
      { nome: "social_feed_seguindo", definer: false, config: ['search_path=""'], anon: false, auth: true },
      { nome: "social_feed_sugestoes", definer: false, config: ['search_path=""'], anon: false, auth: true },
    ])
  })
})
