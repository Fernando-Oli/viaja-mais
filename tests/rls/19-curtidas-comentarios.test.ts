import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest"
import { type SupabaseClient } from "@supabase/supabase-js"
import { Client } from "pg"
import { SENHA_TESTE } from "../fixtures/usuarios"
import { CONEXAO, logar, novoCliente } from "./apoio"

/**
 * Curtidas e comentários (S08-M-curtir-comentar, migration 20261201113859):
 * `post_likes`, `post_comments` e `social_interacoes_dos_posts`, pela Data API
 * com o JWT de cada pessoa.
 *
 * Mesmo princípio de 04-social e 18-feed: cada pessoa loga de verdade pelo
 * GoTrue com a chave anon; a conexão direta só monta o estado e tudo sai no fim.
 *
 * Papéis: a Priv (autora, perfil privado), a Segue (seguidora aceita da Priv),
 * a Fora (não segue a Priv), a Pub (autora de perfil público) e a SemNome (sem
 * username).
 *
 * O que se prova:
 *   - quem não vê a publicação não curte, não comenta, não lê e não conta;
 *   - ninguém curte nem comenta em nome de outra pessoa; created_at e id não
 *     são de quem grava; não há UPDATE;
 *   - cada um apaga a própria curtida; o comentário, quem o escreveu ou a
 *     autora da publicação (RNE-024), e mais ninguém;
 *   - o texto vazio, só de espaços ou acima de 500 não entra; sem username não
 *     se comenta;
 *   - apagar a publicação leva curtidas e comentários; anon não faz nada.
 *
 * @RF10.1 @RF10.2 @RF10.3 @RF10.4 @RNF02.4
 */

const VIOLA_RLS_OU_GRANT = "42501"
const VIOLA_CHECK = "23514"
const VIOLA_UNIQUE = "23505"
const marca = `i${Date.now().toString(36)}`

type Ator = { id: string; cliente: SupabaseClient }

let db: Client
let priv: Ator
let segue: Ator
let fora: Ator
let pub: Ator
let semNome: Ator
const contas: string[] = []

let doPriv: string
let doPub: string

async function criarAtor(rotulo: string, opcoes: { publico?: boolean; username?: boolean } = {}): Promise<Ator> {
  const email = `interacoes.${marca}.${rotulo}@viajamais.local`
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
    [email, SENHA_TESTE, `Interações ${rotulo}`],
  )
  const id = rows[0].id
  contas.push(id)
  await db.query(
    `insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1::uuid, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true),
             'email', $3::text, now(), now(), now())`,
    [id, email, id],
  )
  await db.query("update public.profiles set username = $2, is_public = $3 where id = $1", [
    id,
    opcoes.username === false ? null : `${marca}_${rotulo}`,
    opcoes.publico !== false,
  ])
  const { cliente } = await logar(email)
  return { id, cliente }
}

async function postar(autor: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.posts (author_id, photos) values ($1::uuid, array[$1::text || '/' || gen_random_uuid() || '.webp'])
     returning id`,
    [autor],
  )
  return rows[0].id
}

async function curtidas(post: string) {
  const { rows } = await db.query<{ user_id: string }>("select user_id from public.post_likes where post_id = $1", [post])
  return rows.map((r) => r.user_id).sort()
}

async function comentarios(post: string) {
  const { rows } = await db.query<{ id: string; author_id: string }>(
    "select id, author_id from public.post_comments where post_id = $1",
    [post],
  )
  return rows
}

async function comentarDireto(post: string, autor: string, texto = "comentário de teste") {
  const { rows } = await db.query<{ id: string }>(
    "insert into public.post_comments (post_id, author_id, body) values ($1, $2, $3) returning id",
    [post, autor, texto],
  )
  return rows[0].id
}

beforeAll(async () => {
  db = new Client({ connectionString: CONEXAO })
  await db.connect()
  priv = await criarAtor("priv", { publico: false })
  segue = await criarAtor("segue")
  fora = await criarAtor("fora")
  pub = await criarAtor("pub")
  semNome = await criarAtor("semnome", { username: false })
  await db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [segue.id, priv.id])
  await db.query("update public.follows set status = 'accepted' where follower_id = $1 and followee_id = $2", [segue.id, priv.id])
  doPriv = await postar(priv.id)
  doPub = await postar(pub.id)
})

afterEach(async () => {
  await db.query("delete from public.post_likes where post_id = any($1::uuid[])", [[doPriv, doPub]])
  await db.query("delete from public.post_comments where post_id = any($1::uuid[])", [[doPriv, doPub]])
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

describe("quem não vê a publicação não interage com ela", () => {
  it("a Fora não curte nem comenta a publicação da Priv (42501)", async () => {
    const curtida = await fora.cliente.from("post_likes").insert({ post_id: doPriv, user_id: fora.id })
    expect(curtida.error?.code).toBe(VIOLA_RLS_OU_GRANT)
    const comentario = await fora.cliente.from("post_comments").insert({ post_id: doPriv, author_id: fora.id, body: "oi" })
    expect(comentario.error?.code).toBe(VIOLA_RLS_OU_GRANT)
    expect(await curtidas(doPriv)).toEqual([])
    expect(await comentarios(doPriv)).toEqual([])
  })

  it("a Fora não lê as curtidas nem os comentários da publicação da Priv, nem pela contagem", async () => {
    await db.query("insert into public.post_likes (post_id, user_id) values ($1, $2)", [doPriv, segue.id])
    await comentarDireto(doPriv, segue.id)

    expect((await fora.cliente.from("post_likes").select("post_id, user_id").eq("post_id", doPriv)).data).toEqual([])
    expect((await fora.cliente.from("post_comments").select("id, body").eq("post_id", doPriv)).data).toEqual([])
    const contagem = await fora.cliente.rpc("social_interacoes_dos_posts", { ids: [doPriv] })
    expect(contagem.error).toBeNull()
    expect(contagem.data).toEqual([])
  })

  it("a Segue (seguidora aceita) curte, comenta, lê e conta", async () => {
    expect((await segue.cliente.from("post_likes").insert({ post_id: doPriv, user_id: segue.id })).error).toBeNull()
    expect(
      (await segue.cliente.from("post_comments").insert({ post_id: doPriv, author_id: segue.id, body: "Que lugar!" })).error,
    ).toBeNull()
    expect((await segue.cliente.from("post_comments").select("body").eq("post_id", doPriv)).data).toEqual([
      { body: "Que lugar!" },
    ])
    expect((await segue.cliente.rpc("social_interacoes_dos_posts", { ids: [doPriv, doPub] })).data).toEqual(
      expect.arrayContaining([
        { post_id: doPriv, curtidas: 1, curti: true, comentarios: 1 },
        { post_id: doPub, curtidas: 0, curti: false, comentarios: 0 },
      ]),
    )
    // A autora conta a curtida da Segue, mas não "curtiu".
    expect((await priv.cliente.rpc("social_interacoes_dos_posts", { ids: [doPriv] })).data).toEqual([
      { post_id: doPriv, curtidas: 1, curti: false, comentarios: 1 },
    ])
  })
})

describe("ninguém escreve em nome de outra pessoa", () => {
  it("curtida com user_id alheio e comentário com author_id alheio dão 42501", async () => {
    expect((await fora.cliente.from("post_likes").insert({ post_id: doPub, user_id: segue.id })).error?.code).toBe(
      VIOLA_RLS_OU_GRANT,
    )
    expect(
      (await fora.cliente.from("post_comments").insert({ post_id: doPub, author_id: segue.id, body: "fingindo" })).error?.code,
    ).toBe(VIOLA_RLS_OU_GRANT)
  })

  it("created_at e id não são de quem grava; não há UPDATE em nenhuma das duas", async () => {
    expect(
      (await fora.cliente.from("post_likes").insert({ post_id: doPub, user_id: fora.id, created_at: "2020-01-01T00:00:00Z" }))
        .error?.code,
    ).toBe(VIOLA_RLS_OU_GRANT)
    expect(
      (
        await fora.cliente
          .from("post_comments")
          .insert({ id: crypto.randomUUID(), post_id: doPub, author_id: fora.id, body: "com id escolhido" })
      ).error?.code,
    ).toBe(VIOLA_RLS_OU_GRANT)

    const meu = await comentarDireto(doPub, fora.id, "original")
    const edicao = await fora.cliente.from("post_comments").update({ body: "editado" }).eq("id", meu)
    expect(edicao.error?.code).toBe(VIOLA_RLS_OU_GRANT)
    await db.query("insert into public.post_likes (post_id, user_id) values ($1, $2)", [doPub, fora.id])
    const mover = await fora.cliente.from("post_likes").update({ post_id: doPriv }).eq("post_id", doPub)
    expect(mover.error?.code).toBe(VIOLA_RLS_OU_GRANT)
  })

  it("curtir duas vezes dá 23505", async () => {
    expect((await fora.cliente.from("post_likes").insert({ post_id: doPub, user_id: fora.id })).error).toBeNull()
    expect((await fora.cliente.from("post_likes").insert({ post_id: doPub, user_id: fora.id })).error?.code).toBe(VIOLA_UNIQUE)
  })
})

describe("quem apaga", () => {
  it("cada um apaga só a própria curtida", async () => {
    await db.query("insert into public.post_likes (post_id, user_id) values ($1, $2), ($1, $3)", [doPub, segue.id, fora.id])
    const alheia = await fora.cliente.from("post_likes").delete().eq("post_id", doPub).eq("user_id", segue.id).select("user_id")
    expect(alheia.data).toEqual([])
    const propria = await fora.cliente.from("post_likes").delete().eq("post_id", doPub).eq("user_id", fora.id).select("user_id")
    expect(propria.data).toEqual([{ user_id: fora.id }])
    expect(await curtidas(doPub)).toEqual([segue.id])
  })

  it("o comentário: quem escreveu e a autora da publicação apagam; uma terceira pessoa não (RNE-024)", async () => {
    const daSegue = await comentarDireto(doPub, segue.id, "da Segue")
    const daFora = await comentarDireto(doPub, fora.id, "da Fora")

    // A Fora vê a publicação (pública) e o comentário da Segue, mas não o apaga.
    const terceira = await fora.cliente.from("post_comments").delete().eq("id", daSegue).select("id")
    expect(terceira.error).toBeNull()
    expect(terceira.data).toEqual([])

    const propria = await fora.cliente.from("post_comments").delete().eq("id", daFora).select("id")
    expect(propria.data).toEqual([{ id: daFora }])

    const autora = await pub.cliente.from("post_comments").delete().eq("id", daSegue).select("id")
    expect(autora.data).toEqual([{ id: daSegue }])
    expect(await comentarios(doPub)).toEqual([])
  })
})

describe("o texto e o username", () => {
  it.each([
    ["vazio", ""],
    ["só espaços e quebras", "  \n\t "],
    ["com 501 caracteres", "a".repeat(501)],
  ])("comentário %s dá 23514", async (_caso, texto) => {
    const { error } = await fora.cliente.from("post_comments").insert({ post_id: doPub, author_id: fora.id, body: texto })
    expect(error?.code).toBe(VIOLA_CHECK)
  })

  it("500 caracteres entram", async () => {
    const { error } = await fora.cliente.from("post_comments").insert({ post_id: doPub, author_id: fora.id, body: "é".repeat(500) })
    expect(error).toBeNull()
  })

  it("sem username não se comenta, mas se curte", async () => {
    const comentario = await semNome.cliente.from("post_comments").insert({ post_id: doPub, author_id: semNome.id, body: "oi" })
    expect(comentario.error?.code).toBe(VIOLA_RLS_OU_GRANT)
    expect((await semNome.cliente.from("post_likes").insert({ post_id: doPub, user_id: semNome.id })).error).toBeNull()
  })
})

describe("cascata e visitante", () => {
  it("apagar a publicação leva as curtidas e os comentários", async () => {
    const efemero = await postar(pub.id)
    await db.query("insert into public.post_likes (post_id, user_id) values ($1, $2)", [efemero, fora.id])
    await comentarDireto(efemero, fora.id)
    expect((await pub.cliente.from("posts").delete().eq("id", efemero).select("id")).data).toEqual([{ id: efemero }])
    expect(await curtidas(efemero)).toEqual([])
    expect(await comentarios(efemero)).toEqual([])
  })

  it("anon não lê, não grava e não conta", async () => {
    const visitante = novoCliente()
    expect((await visitante.from("post_likes").select("post_id")).error?.code).toBe(VIOLA_RLS_OU_GRANT)
    expect((await visitante.from("post_comments").select("id")).error?.code).toBe(VIOLA_RLS_OU_GRANT)
    expect((await visitante.from("post_comments").insert({ post_id: doPub, author_id: fora.id, body: "x" })).error?.code).toBe(
      VIOLA_RLS_OU_GRANT,
    )
    expect((await visitante.rpc("social_interacoes_dos_posts", { ids: [doPub] })).error?.code).toBe(VIOLA_RLS_OU_GRANT)
  })

  it("a contagem é security invoker, com search_path vazio, e não executa para anon", async () => {
    const { rows } = await db.query<{ definer: boolean; config: string[]; anon: boolean; auth: boolean }>(
      `select p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'social_interacoes_dos_posts'`,
    )
    expect(rows).toEqual([{ definer: false, config: ['search_path=""'], anon: false, auth: true }])
  })
})
