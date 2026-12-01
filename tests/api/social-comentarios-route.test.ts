import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  ANA,
  BIA,
  CAIO,
  DORA,
  EVA,
  banco,
  conferirResposta,
  fotoDe,
  semearPerfis,
  semearPost,
  urlAvatar,
} from "./banco-falso"
import { esquecerLinksEmitidos } from "@/lib/social/avatar"
import { codificarCursor } from "@/lib/social/post"

/**
 * Os comentários de uma publicação (S08-M-curtir-comentar):
 *
 * - GET .../comentarios: 20 por página, do mais recente ao mais antigo;
 * - POST .../comentarios `{ texto }`: 201, em nome da sessão, com username;
 * - DELETE .../comentarios/[id]: quem escreveu ou a autora da publicação
 *   (RNE-024); uma terceira pessoa recebe 403.
 *
 * Perfis do banco falso: ana, bia e caio públicos, dora sem username, eva
 * privada que a Ana não segue. A publicação de referência é da Bia.
 *
 * @RF10.3 comentar uma publicação · @RF10.4 excluir o próprio comentário
 */

vi.mock("@/lib/supabase/server", async () => {
  const { banco } = await import("./banco-falso")
  return { createClient: async () => banco.clienteDaSessao() }
})
vi.mock("@/lib/supabase/admin", async () => {
  const { banco } = await import("./banco-falso")
  return { criarClienteAdmin: () => banco.clienteDeServico() }
})

import { GET, POST } from "@/app/api/social/posts/[postId]/comentarios/route"
import { DELETE } from "@/app/api/social/posts/[postId]/comentarios/[comentarioId]/route"

const CHAVES_COMENTARIO = ["autor", "created_at", "id", "pode_excluir", "proprio", "texto"]
const base = (postId: string) => `http://localhost/api/social/posts/${postId}/comentarios`

async function conferir(resposta: Response) {
  const r = await conferirResposta(resposta)
  expect(r.cache).toBe("private, no-store")
  expect(r.proibidas).toEqual([])
  expect(r.crus).toEqual([])
  expect(JSON.stringify(r.corpo)).not.toMatch(/"(post_id|user_id|body)"/)
  return r
}

const listar = async (postId: string, cursor?: string) =>
  conferir(
    await GET(new Request(`${base(postId)}${cursor === undefined ? "" : `?cursor=${encodeURIComponent(cursor)}`}`), {
      params: Promise.resolve({ postId }),
    }),
  )

const comentar = async (postId: string, corpo: unknown) =>
  conferir(
    await POST(
      new Request(base(postId), {
        method: "POST",
        body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
        headers: { "content-type": "application/json" },
      }),
      { params: Promise.resolve({ postId }) },
    ),
  )

const excluir = async (postId: string, comentarioId: string) =>
  conferir(
    await DELETE(new Request(`${base(postId)}/${comentarioId}`, { method: "DELETE" }), {
      params: Promise.resolve({ postId, comentarioId }),
    }),
  )

function semearComentario(postId: unknown, autor: string, texto: string) {
  const linha = { id: crypto.randomUUID(), post_id: postId, author_id: autor, body: texto, created_at: banco.momento() }
  banco.tabelas.post_comments.push(linha)
  return linha
}

let daBia: string

beforeEach(() => {
  banco.reiniciar()
  semearPerfis()
  esquecerLinksEmitidos()
  banco.sessao = ANA
  daBia = String(semearPost({ author_id: BIA, photos: [fotoDe(BIA)] }).id)
  return () => vi.restoreAllMocks()
})

describe("GET .../comentarios (@RF10.3)", () => {
  it("200: do mais recente ao mais antigo, com as chaves exatas e a foto de perfil assinada", async () => {
    const antigo = semearComentario(daBia, BIA, "Primeiro!")
    const novo = semearComentario(daBia, ANA, "Que vista")

    const { status, corpo } = await listar(daBia)
    expect(status).toBe(200)
    expect(Object.keys(corpo).sort()).toEqual(["comentarios", "proximo"])
    for (const c of corpo.comentarios) expect(Object.keys(c).sort()).toEqual(CHAVES_COMENTARIO)
    expect(corpo).toEqual({
      comentarios: [
        {
          id: novo.id,
          autor: { username: "ana", full_name: "Ana Souza", avatar_url: null },
          texto: "Que vista",
          created_at: novo.created_at,
          proprio: true,
          pode_excluir: true,
        },
        {
          id: antigo.id,
          autor: { username: "bia", full_name: "Bia Lima", avatar_url: urlAvatar(`${BIA}/99999999-9999-4999-8999-999999999999.webp`) },
          texto: "Primeiro!",
          created_at: antigo.created_at,
          proprio: false,
          pode_excluir: false,
        },
      ],
      proximo: null,
    })
  })

  it("200: na própria publicação, a autora pode excluir todos", async () => {
    semearComentario(daBia, CAIO, "Oi")
    banco.sessao = BIA
    const { corpo } = await listar(daBia)
    expect(corpo.comentarios.map((c: { pode_excluir: boolean; proprio: boolean }) => [c.proprio, c.pode_excluir])).toEqual([
      [false, true],
    ])
  })

  it("200: pagina de 20 em 20, sem repetir nem pular, inclusive com empate na data", async () => {
    for (let i = 0; i < 45; i++) semearComentario(daBia, i % 2 ? BIA : CAIO, `comentário ${i}`)
    const mesmo = banco.tabelas.post_comments[10].created_at
    for (const c of banco.tabelas.post_comments.slice(10, 15)) c.created_at = mesmo

    const vistos: string[] = []
    let cursor: string | undefined
    let paginas = 0
    do {
      const { status, corpo } = await listar(daBia, cursor)
      expect(status).toBe(200)
      expect(corpo.comentarios.length).toBeLessThanOrEqual(20)
      vistos.push(...corpo.comentarios.map((c: { id: string }) => c.id))
      cursor = corpo.proximo ?? undefined
      paginas++
    } while (cursor)
    expect(paginas).toBe(3)
    const esperado = [...banco.tabelas.post_comments]
      .sort((a, b) => (a.created_at === b.created_at ? (String(a.id) < String(b.id) ? 1 : -1) : String(a.created_at) < String(b.created_at) ? 1 : -1))
      .map((c) => c.id)
    expect(vistos).toEqual(esperado)
  })

  it("404 igual para publicação inexistente e invisível; 400 com id ou cursor inválido; 401 sem sessão", async () => {
    const daEva = String(semearPost({ author_id: EVA, photos: [fotoDe(EVA)] }).id)
    semearComentario(daEva, EVA, "segredo")
    const invisivel = await listar(daEva)
    const inexistente = await listar("99999999-9999-4999-8999-999999999999")
    expect(invisivel.status).toBe(404)
    expect(invisivel.corpo).toEqual(inexistente.corpo)

    expect((await listar("abc")).status).toBe(400)
    expect((await listar(daBia, "nao-e-cursor!")).status).toBe(400)
    expect((await listar(daBia, codificarCursor({ created_at: "2026-13-01T00:00:00+00:00", id: ANA }))).status).toBe(400)

    banco.sessao = null
    expect((await listar(daBia)).status).toBe(401)
  })

  it("500 genérico quando a leitura falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    banco.falhas.push({ tabela: "post_comments", operacao: "select", erro: { code: "XX000", message: "detalhe cru" } })
    const { status, corpo } = await listar(daBia)
    expect(status).toBe(500)
    expect(JSON.stringify(corpo)).not.toContain("detalhe cru")
  })
})

describe("POST .../comentarios (@RF10.3)", () => {
  it("201: grava em nome da sessão, com o texto limpo, e devolve o comentário", async () => {
    const { status, corpo } = await comentar(daBia, { texto: "  ​Que vista!\n " })
    expect(status).toBe(201)
    expect(Object.keys(corpo.comentario).sort()).toEqual(CHAVES_COMENTARIO)
    expect(corpo.comentario).toMatchObject({ autor: { username: "ana" }, texto: "Que vista!", proprio: true, pode_excluir: true })
    expect(banco.tabelas.post_comments).toHaveLength(1)
    expect(banco.consultas.find((c) => c.tabela === "post_comments" && c.operacao === "insert")?.valores).toEqual({
      post_id: daBia,
      author_id: ANA,
      body: "Que vista!",
    })
  })

  it("201: 500 caracteres, contados por ponto de código, entram", async () => {
    const { status } = await comentar(daBia, { texto: "🌄".repeat(500) })
    expect(status).toBe(201)
  })

  it.each([
    ["vazio", { texto: "" }],
    ["só espaços e quebras", { texto: "  \n\t " }],
    ["só invisíveis", { texto: "​‍" }],
    ["501 caracteres", { texto: "a".repeat(501) }],
    ["sem o campo", {}],
    ["texto que não é texto", { texto: 42 }],
    ["campo a mais", { texto: "oi", author_id: BIA }],
    ["JSON inválido", "{texto:"],
  ])("400 com corpo %s, sem gravar", async (_caso, corpo) => {
    const { status } = await comentar(daBia, corpo)
    expect(status).toBe(400)
    expect(banco.tabelas.post_comments).toEqual([])
  })

  it("403 sem_username para quem ainda não escolheu um nome de usuário", async () => {
    banco.sessao = DORA
    const { status, corpo } = await comentar(daBia, { texto: "oi" })
    expect(status).toBe(403)
    expect(corpo.codigo).toBe("sem_username")
    expect(banco.tabelas.post_comments).toEqual([])
  })

  it("404 na publicação invisível; 400 com id inválido; 401 sem sessão", async () => {
    const daEva = String(semearPost({ author_id: EVA, photos: [fotoDe(EVA)] }).id)
    expect((await comentar(daEva, { texto: "oi" })).status).toBe(404)
    expect((await comentar("abc", { texto: "oi" })).status).toBe(400)
    banco.sessao = null
    expect((await comentar(daBia, { texto: "oi" })).status).toBe(401)
    expect(banco.tabelas.post_comments).toEqual([])
  })

  it("500 genérico quando a gravação falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    banco.falhas.push({ tabela: "post_comments", operacao: "insert", erro: { code: "XX000", message: "detalhe cru" } })
    const { status, corpo } = await comentar(daBia, { texto: "oi" })
    expect(status).toBe(500)
    expect(JSON.stringify(corpo)).not.toContain("detalhe cru")
  })

  it("500 genérico quando a leitura do perfil falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    banco.falhas.push({ tabela: "profiles", operacao: "select", erro: { code: "XX000" } })
    expect((await comentar(daBia, { texto: "oi" })).status).toBe(500)
  })
})

describe("DELETE .../comentarios/[comentarioId] (@RF10.4)", () => {
  it("200: quem escreveu exclui o próprio comentário", async () => {
    const meu = semearComentario(daBia, ANA, "apagar")
    const { status, corpo } = await excluir(daBia, meu.id)
    expect(status).toBe(200)
    expect(corpo).toEqual({ ok: true })
    expect(banco.tabelas.post_comments).toEqual([])
  })

  it("200: a autora da publicação exclui o comentário de outra pessoa (RNE-024)", async () => {
    const doCaio = semearComentario(daBia, CAIO, "spam")
    banco.sessao = BIA
    expect((await excluir(daBia, doCaio.id)).status).toBe(200)
    expect(banco.tabelas.post_comments).toEqual([])
  })

  it("403: uma terceira pessoa que vê a publicação não exclui, nem com a policy errada", async () => {
    const doCaio = semearComentario(daBia, CAIO, "fica")
    banco.exclusaoDeComentarioSemPolicy = true
    const { status } = await excluir(daBia, doCaio.id)
    expect(status).toBe(403)
    expect(banco.tabelas.post_comments).toHaveLength(1)
    expect(banco.consultas.filter((c) => c.operacao === "delete")).toEqual([])
  })

  it("404: comentário que não existe, de outra publicação, ou em publicação invisível", async () => {
    const outra = String(semearPost({ author_id: CAIO, photos: [fotoDe(CAIO)] }).id)
    const deOutra = semearComentario(outra, ANA, "em outra publicação")
    expect((await excluir(daBia, deOutra.id)).status).toBe(404)
    expect((await excluir(daBia, "99999999-9999-4999-8999-999999999999")).status).toBe(404)

    const daEva = String(semearPost({ author_id: EVA, photos: [fotoDe(EVA)] }).id)
    const naEva = semearComentario(daEva, ANA, "antes de ela fechar o perfil")
    expect((await excluir(daEva, naEva.id)).status).toBe(404)
    expect(banco.tabelas.post_comments).toHaveLength(2)
  })

  it("400 com algum id fora do formato; 401 sem sessão", async () => {
    const meu = semearComentario(daBia, ANA, "x")
    expect((await excluir(daBia, "nao-e-uuid")).status).toBe(400)
    expect((await excluir("nao-e-uuid", meu.id)).status).toBe(400)
    banco.sessao = null
    expect((await excluir(daBia, meu.id)).status).toBe(401)
    expect(banco.tabelas.post_comments).toHaveLength(1)
  })

  it("500 genérico quando a exclusão falha; 500 quando a leitura falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const meu = semearComentario(daBia, ANA, "x")
    banco.falhas.push({ tabela: "post_comments", operacao: "delete", erro: { code: "XX000", message: "detalhe cru" } })
    const r = await excluir(daBia, meu.id)
    expect(r.status).toBe(500)
    expect(JSON.stringify(r.corpo)).not.toContain("detalhe cru")

    banco.falhas.push({ tabela: "post_comments", operacao: "select", erro: { code: "XX000" } })
    expect((await excluir(daBia, meu.id)).status).toBe(500)
  })
})
