import { describe, it, expect, vi, beforeEach } from "vitest"
import { ANA, BIA, EVA, banco, conferirResposta, fotoDe, semearPerfis, semearPost } from "./banco-falso"
import { esquecerLinksEmitidos } from "@/lib/social/avatar"

/**
 * POST e DELETE /api/social/posts/[postId]/curtida (S08-M-curtir-comentar):
 * curtir e remover a própria curtida, idempotentes, com o total contado depois
 * da escrita; e as contagens que passam a vir em todo `PostVisto`.
 *
 * Perfis do banco falso: ana (a sessão), bia pública, eva privada que a Ana
 * não segue. O 404 vale para a publicação que não existe e para a da Eva, com
 * o mesmo corpo.
 *
 * @RF10.1 curtir uma publicação · @RF10.2 remover a própria curtida
 */

vi.mock("@/lib/supabase/server", async () => {
  const { banco } = await import("./banco-falso")
  return { createClient: async () => banco.clienteDaSessao() }
})
vi.mock("@/lib/supabase/admin", async () => {
  const { banco } = await import("./banco-falso")
  return { criarClienteAdmin: () => banco.clienteDeServico() }
})

import { POST, DELETE } from "@/app/api/social/posts/[postId]/curtida/route"
import { GET as DETALHE } from "@/app/api/social/posts/[postId]/route"
import { GET as FEED } from "@/app/api/social/feed/route"

const contexto = (postId: string) => ({ params: Promise.resolve({ postId }) })
const url = (postId: string) => `http://localhost/api/social/posts/${postId}/curtida`

async function chamar(metodo: typeof POST, postId: string) {
  const r = await conferirResposta(await metodo(new Request(url(postId), { method: "POST" }), contexto(postId)))
  expect(r.cache).toBe("private, no-store")
  expect(r.proibidas).toEqual([])
  return r
}
const curtir = (postId: string) => chamar(POST, postId)
const descurtir = (postId: string) => chamar(DELETE, postId)

const curtidasDe = (postId: unknown) => banco.tabelas.post_likes.filter((l) => l.post_id === postId)

beforeEach(() => {
  banco.reiniciar()
  semearPerfis()
  esquecerLinksEmitidos()
  banco.sessao = ANA
  return () => vi.restoreAllMocks()
})

describe("POST /api/social/posts/[postId]/curtida (@RF10.1)", () => {
  it("200: curte em nome da sessão e devolve o total contado", async () => {
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.tabelas.post_likes.push({ post_id: post.id, user_id: EVA, created_at: banco.momento() })

    const { status, corpo } = await curtir(String(post.id))
    expect(status).toBe(200)
    expect(corpo).toEqual({ curtidas: 2, curti: true })
    expect(curtidasDe(post.id).map((l) => l.user_id).sort()).toEqual([ANA, EVA].sort())
    expect(banco.consultas.find((c) => c.tabela === "post_likes" && c.operacao === "insert")?.valores).toEqual({
      post_id: post.id,
      user_id: ANA,
    })
  })

  it("200: curtir de novo não duplica nem dá erro", async () => {
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    await curtir(String(post.id))
    const { status, corpo } = await curtir(String(post.id))
    expect(status).toBe(200)
    expect(corpo).toEqual({ curtidas: 1, curti: true })
    expect(curtidasDe(post.id)).toHaveLength(1)
  })

  it("200: a autora curte a própria publicação", async () => {
    const post = semearPost({ author_id: ANA, photos: [fotoDe(ANA)] })
    expect((await curtir(String(post.id))).corpo).toEqual({ curtidas: 1, curti: true })
  })

  it("404 igual para a publicação que não existe e para a de perfil privado não seguido, sem gravar", async () => {
    const daEva = semearPost({ author_id: EVA, photos: [fotoDe(EVA)] })
    const inexistente = await curtir("99999999-9999-4999-8999-999999999999")
    const invisivel = await curtir(String(daEva.id))
    expect(inexistente.status).toBe(404)
    expect(invisivel.status).toBe(404)
    expect(invisivel.corpo).toEqual(inexistente.corpo)
    expect(banco.tabelas.post_likes).toEqual([])
  })

  it("com o vínculo aceito, curte a publicação do perfil privado", async () => {
    const daEva = semearPost({ author_id: EVA, photos: [fotoDe(EVA)] })
    banco.segue.add(`${ANA}->${EVA}`)
    expect((await curtir(String(daEva.id))).status).toBe(200)
  })

  it("400 com id fora do formato, sem ir ao banco", async () => {
    const { status } = await curtir("nao-e-uuid")
    expect(status).toBe(400)
    expect(banco.consultas).toEqual([])
  })

  it("401 sem sessão", async () => {
    banco.sessao = null
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    expect((await curtir(String(post.id))).status).toBe(401)
    expect((await descurtir(String(post.id))).status).toBe(401)
    expect(banco.consultas).toEqual([])
  })

  it("500 genérico quando a gravação falha, sem o detalhe do banco", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.falhas.push({ tabela: "post_likes", operacao: "insert", erro: { code: "XX000", message: "detalhe cru" } })
    const { status, corpo } = await curtir(String(post.id))
    expect(status).toBe(500)
    expect(JSON.stringify(corpo)).not.toContain("detalhe cru")
  })

  it("403 quando o banco recusa a gravação (42501), sem o detalhe", async () => {
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.falhas.push({ tabela: "post_likes", operacao: "insert", erro: { code: "42501", message: "permission denied" } })
    const { status, corpo } = await curtir(String(post.id))
    expect(status).toBe(403)
    expect(JSON.stringify(corpo)).not.toContain("permission denied")
  })

  it("500 genérico quando a contagem falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.falhas.push({ tabela: "rpc:social_interacoes_dos_posts", operacao: "rpc", erro: { code: "XX000" } })
    expect((await curtir(String(post.id))).status).toBe(500)
  })
})

describe("DELETE /api/social/posts/[postId]/curtida (@RF10.2)", () => {
  it("200: remove só a curtida da sessão", async () => {
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.tabelas.post_likes.push(
      { post_id: post.id, user_id: ANA, created_at: banco.momento() },
      { post_id: post.id, user_id: BIA, created_at: banco.momento() },
    )
    const { status, corpo } = await descurtir(String(post.id))
    expect(status).toBe(200)
    expect(corpo).toEqual({ curtidas: 1, curti: false })
    expect(curtidasDe(post.id).map((l) => l.user_id)).toEqual([BIA])
  })

  it("200 sem curtida: nada muda e não é erro", async () => {
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    expect((await descurtir(String(post.id))).corpo).toEqual({ curtidas: 0, curti: false })
  })

  it("404 na publicação invisível; 400 com id fora do formato", async () => {
    const daEva = semearPost({ author_id: EVA, photos: [fotoDe(EVA)] })
    expect((await descurtir(String(daEva.id))).status).toBe(404)
    expect((await descurtir("123")).status).toBe(400)
  })

  it("500 genérico quando a remoção falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.falhas.push({ tabela: "post_likes", operacao: "delete", erro: { code: "XX000" } })
    expect((await descurtir(String(post.id))).status).toBe(500)
  })
})

describe("as contagens no PostVisto", () => {
  it("o detalhe traz curtidas, se a sessão curtiu e comentários", async () => {
    const post = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    banco.tabelas.post_likes.push({ post_id: post.id, user_id: ANA, created_at: banco.momento() })
    banco.tabelas.post_comments.push(
      { id: "c1", post_id: post.id, author_id: BIA, body: "Oi", created_at: banco.momento() },
      { id: "c2", post_id: post.id, author_id: ANA, body: "Olá", created_at: banco.momento() },
    )
    const r = await conferirResposta(
      await DETALHE(new Request(`http://localhost/api/social/posts/${post.id}`), contexto(String(post.id))),
    )
    expect(r.corpo.post.interacoes).toEqual({ curtidas: 1, curti: true, comentarios: 2 })
  })

  it("o feed conta a página inteira numa chamada só", async () => {
    banco.segue.add(`${ANA}->${BIA}`)
    const posts = [0, 1, 2].map(() => semearPost({ author_id: BIA, photos: [fotoDe(BIA)] }))
    banco.tabelas.post_likes.push({ post_id: posts[1].id, user_id: BIA, created_at: banco.momento() })

    const r = await conferirResposta(await FEED(new Request("http://localhost/api/social/feed")))
    expect(r.corpo.posts.map((p: { interacoes: unknown }) => p.interacoes)).toEqual([
      { curtidas: 0, curti: false, comentarios: 0 },
      { curtidas: 1, curti: false, comentarios: 0 },
      { curtidas: 0, curti: false, comentarios: 0 },
    ])
    const contagens = banco.rpcs.filter((c) => c.nome === "social_interacoes_dos_posts")
    expect(contagens).toHaveLength(1)
    expect((contagens[0].args as { ids: string[] }).ids.sort()).toEqual(posts.map((p) => String(p.id)).sort())
  })
})
