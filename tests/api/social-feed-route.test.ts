import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  ANA,
  BIA,
  CAIO,
  CHAVES_POST_VISTO,
  EVA,
  VIAGEM,
  banco,
  conferirResposta,
  fotoDe,
  semearPerfis,
  semearPost,
  urlDe,
} from "./banco-falso"
import { esquecerLinksEmitidos } from "@/lib/social/avatar"
import { codificarCursor } from "@/lib/social/post"

/**
 * GET /api/social/feed (S07-M-feed): as publicações de quem a sessão segue,
 * mais as dela (`secao=seguindo`), e as de perfis públicos que ela não segue
 * (`secao=sugestoes`), 12 por página, `created_at desc, id desc`, cursor opaco.
 *
 * Perfis do banco falso: ana (a sessão), bia e caio públicos, eva privada. A
 * Ana segue a Bia quando o teste diz; a Eva ela nunca segue.
 *
 * O feed é sempre o da sessão, e por isso não há 403: o equivalente é o
 * isolamento — a publicação da Eva não aparece em seção nenhuma, nem com a
 * policy de SELECT de `posts` desligada.
 *
 * @RF09.8 feed de quem segue · @RF09.11 sugestões do feed · @RNF07.2 feed paginado por cursor
 */

vi.mock("@/lib/supabase/server", async () => {
  const { banco } = await import("./banco-falso")
  return { createClient: async () => banco.clienteDaSessao() }
})
vi.mock("@/lib/supabase/admin", async () => {
  const { banco } = await import("./banco-falso")
  return { criarClienteAdmin: () => banco.clienteDeServico() }
})

import { GET } from "@/app/api/social/feed/route"

async function feed(consulta = "") {
  const r = await conferirResposta(await GET(new Request(`http://localhost/api/social/feed${consulta}`)))
  expect(r.cache).toBe("private, no-store")
  expect(r.proibidas).toEqual([])
  expect(r.crus).toEqual([])
  return r
}

const ids = (corpo: { posts: { id: string }[] }) => corpo.posts.map((p) => p.id)

/** A ordem do banco: `created_at desc, id desc`. */
const ordenados = (linhas: { id?: unknown; created_at?: unknown }[]) =>
  [...linhas]
    .sort((a, b) =>
      a.created_at === b.created_at ? (String(a.id) < String(b.id) ? 1 : -1) : String(a.created_at) < String(b.created_at) ? 1 : -1,
    )
    .map((p) => p.id)

beforeEach(() => {
  banco.reiniciar()
  semearPerfis()
  esquecerLinksEmitidos()
  banco.sessao = ANA
  return () => vi.restoreAllMocks()
})

describe("GET /api/social/feed — seguindo (@RF09.8)", () => {
  it("200: as da sessão e as de quem ela segue, da mais recente à mais antiga, no formato PostVisto", async () => {
    banco.segue.add(`${ANA}->${BIA}`)
    const daAna = semearPost({ author_id: ANA, caption: "Minha", photos: [fotoDe(ANA)] })
    const daBia = semearPost({ author_id: BIA, caption: "Serra", photos: [fotoDe(BIA, 1), fotoDe(BIA, 2)] })
    semearPost({ author_id: CAIO, caption: "Pública, mas não sigo", photos: [fotoDe(CAIO)] })
    semearPost({ author_id: EVA, caption: "Privada", photos: [fotoDe(EVA)] })

    const { status, corpo } = await feed()
    expect(status).toBe(200)
    expect(Object.keys(corpo).sort()).toEqual(["posts", "proximo"])
    expect(ids(corpo)).toEqual([daBia.id, daAna.id])
    for (const post of corpo.posts) expect(Object.keys(post).sort()).toEqual(CHAVES_POST_VISTO)
    expect(corpo.posts[0]).toMatchObject({
      autor: { username: "bia", full_name: "Bia Lima" },
      caption: "Serra",
      fotos: [urlDe(fotoDe(BIA, 1)), urlDe(fotoDe(BIA, 2))],
      proprio: false,
      viagem: null,
    })
    expect(corpo.posts[1]).toMatchObject({ autor: { username: "ana" }, proprio: true })
    expect(corpo.proximo).toBeNull()
    expect(banco.rpcs.filter((r) => r.nome.startsWith("social_feed"))).toEqual([
      { nome: "social_feed_seguindo", args: { limite: 13 } },
    ])
  })

  it("200: sem `secao`, é a de quem segue; o post de viagem vem com a cópia, sem trip_id", async () => {
    banco.segue.add(`${ANA}->${BIA}`)
    const viagem = semearPost({
      author_id: BIA,
      trip_id: VIAGEM,
      title: "Chapada",
      destination: "Alto Paraíso",
      start_date: "2026-12-01",
      end_date: "2026-12-03",
      photos: [],
    })
    const { corpo } = await feed("?secao=seguindo")
    expect(ids(corpo)).toEqual([viagem.id])
    expect(corpo.posts[0].fotos).toEqual([])
    expect(corpo.posts[0].viagem).toMatchObject({ title: "Chapada", destination: "Alto Paraíso" })
  })

  it("200: pagina de 12 em 12, sem repetir nem pular, inclusive com created_at empatado", async () => {
    banco.segue.add(`${ANA}->${BIA}`)
    for (let i = 0; i < 26; i++) semearPost({ author_id: i % 2 ? BIA : ANA, photos: [fotoDe(i % 2 ? BIA : ANA)] })
    const mesmo = banco.tabelas.posts[3].created_at
    for (const p of banco.tabelas.posts.slice(3, 8)) p.created_at = mesmo

    const vistos: string[] = []
    let cursor: string | null = null
    let paginas = 0
    do {
      const { status, corpo } = await feed(cursor ? `?cursor=${encodeURIComponent(cursor)}` : "")
      expect(status).toBe(200)
      expect(corpo.posts.length).toBeLessThanOrEqual(12)
      vistos.push(...ids(corpo))
      cursor = corpo.proximo
      paginas++
    } while (cursor)
    expect(paginas).toBe(3)
    expect(vistos).toEqual(ordenados(banco.tabelas.posts))
  })

  it("200: página vazia sem ler `posts` nem assinar foto", async () => {
    const { status, corpo } = await feed()
    expect(status).toBe(200)
    expect(corpo).toEqual({ posts: [], proximo: null })
    expect(banco.consultas.filter((c) => c.tabela === "posts")).toEqual([])
    expect(banco.storage.assinaturas).toEqual([])
  })

  it("um post excluído entre a função e a leitura fica de fora, sem quebrar a página", async () => {
    banco.segue.add(`${ANA}->${BIA}`)
    const fica = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    const sai = semearPost({ author_id: BIA, photos: [fotoDe(BIA, 2)] })
    banco.antesDe = (tabela, operacao) => {
      if (tabela === "posts" && operacao === "select") {
        banco.tabelas.posts = banco.tabelas.posts.filter((p) => p.id !== sai.id)
        banco.antesDe = null
      }
    }
    const { status, corpo } = await feed()
    expect(status).toBe(200)
    expect(ids(corpo)).toEqual([fica.id])
  })
})

describe("GET /api/social/feed — sugestões (@RF09.11)", () => {
  it("200: só perfis públicos que a sessão não segue, sem as dela", async () => {
    banco.segue.add(`${ANA}->${BIA}`)
    semearPost({ author_id: ANA, photos: [fotoDe(ANA)] })
    semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    const doCaio = semearPost({ author_id: CAIO, caption: "Praia", photos: [fotoDe(CAIO)] })
    semearPost({ author_id: EVA, photos: [fotoDe(EVA)] })

    const { status, corpo } = await feed("?secao=sugestoes")
    expect(status).toBe(200)
    expect(ids(corpo)).toEqual([doCaio.id])
    expect(corpo.posts[0]).toMatchObject({ autor: { username: "caio" }, caption: "Praia", proprio: false })
    expect(banco.rpcs.filter((r) => r.nome.startsWith("social_feed")).map((r) => r.nome)).toEqual(["social_feed_sugestoes"])
  })

  it("200: quem a sessão passa a seguir sai das sugestões e entra na seção de quem segue", async () => {
    const daBia = semearPost({ author_id: BIA, photos: [fotoDe(BIA)] })
    expect(ids((await feed("?secao=sugestoes")).corpo)).toEqual([daBia.id])
    expect(ids((await feed()).corpo)).toEqual([])

    banco.segue.add(`${ANA}->${BIA}`)
    expect(ids((await feed("?secao=sugestoes")).corpo)).toEqual([])
    expect(ids((await feed()).corpo)).toEqual([daBia.id])
  })

  it("200: o cursor das sugestões continua da última mostrada", async () => {
    for (let i = 0; i < 14; i++) semearPost({ author_id: i % 2 ? BIA : CAIO, photos: [fotoDe(i % 2 ? BIA : CAIO)] })
    const primeira = await feed("?secao=sugestoes")
    expect(primeira.corpo.posts).toHaveLength(12)
    const segunda = await feed(`?secao=sugestoes&cursor=${encodeURIComponent(primeira.corpo.proximo)}`)
    expect(segunda.corpo.posts).toHaveLength(2)
    expect(segunda.corpo.proximo).toBeNull()
    expect([...ids(primeira.corpo), ...ids(segunda.corpo)]).toEqual(ordenados(banco.tabelas.posts))
  })
})

describe("GET /api/social/feed — isolamento, sessão e entrada", () => {
  it("a publicação de perfil privado que a sessão não segue não aparece em seção nenhuma, nem sem a policy", async () => {
    semearPost({ author_id: EVA, caption: "Privada", photos: [fotoDe(EVA)] })
    banco.selectDePostsSemPolicy = true
    expect((await feed()).corpo.posts).toEqual([])
    expect((await feed("?secao=sugestoes")).corpo.posts).toEqual([])
  })

  it("com o vínculo aceito, a publicação do perfil privado entra na seção de quem segue", async () => {
    const daEva = semearPost({ author_id: EVA, photos: [fotoDe(EVA)] })
    banco.segue.add(`${ANA}->${EVA}`)
    expect(ids((await feed()).corpo)).toEqual([daEva.id])
    expect((await feed("?secao=sugestoes")).corpo.posts).toEqual([])
  })

  it("401 sem sessão, sem chamar a função do feed", async () => {
    banco.sessao = null
    const { status } = await feed()
    expect(status).toBe(401)
    expect(banco.rpcs).toEqual([])
  })

  it.each([
    ["secao fora da lista", "?secao=todos"],
    ["cursor que não é base64url", "?cursor=nao%20e%20cursor"],
    ["cursor com data impossível", `?cursor=${codificarCursor({ created_at: "2026-02-30T10:00:00.000000+00:00", id: ANA })}`],
    ["cursor sem id", `?cursor=${Buffer.from(JSON.stringify(["2026-11-19T10:00:00.123456+00:00"])).toString("base64url")}`],
  ])("400 com %s, sem ir ao banco", async (_caso, consulta) => {
    const { status, corpo } = await feed(consulta)
    expect(status).toBe(400)
    expect(corpo.error).toBe("Dados inválidos")
    expect(banco.rpcs).toEqual([])
    expect(banco.consultas).toEqual([])
  })

  it("500 genérico quando a função falha, sem o detalhe do banco", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    banco.falhas.push({ tabela: "rpc:social_feed_seguindo", operacao: "rpc", erro: { code: "XX000", message: "detalhe cru" } })
    const { status, corpo } = await feed()
    expect(status).toBe(500)
    expect(JSON.stringify(corpo)).not.toContain("detalhe cru")
  })

  it("500 genérico quando a leitura das publicações falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    semearPost({ author_id: ANA, photos: [fotoDe(ANA)] })
    banco.falhas.push({ tabela: "posts", operacao: "select", erro: { code: "XX000", message: "detalhe cru" } })
    const { status, corpo } = await feed()
    expect(status).toBe(500)
    expect(JSON.stringify(corpo)).not.toContain("detalhe cru")
  })

  it("403 quando o banco nega o privilégio (42501), sem o detalhe", async () => {
    banco.falhas.push({ tabela: "rpc:social_feed_sugestoes", operacao: "rpc", erro: { code: "42501", message: "permission denied" } })
    const { status, corpo } = await feed("?secao=sugestoes")
    expect(status).toBe(403)
    expect(JSON.stringify(corpo)).not.toContain("permission denied")
  })
})
