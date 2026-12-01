import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { limiteExcedido, LIMITES } from "@/lib/seguranca/limite"
import { RESPOSTA_HOTEIS, RESPOSTA_VOOS } from "../fixtures/serpapi"

/**
 * `POST /api/reservas/precos` (S14-F-consulta-google), com a SerpApi trocada
 * por um `fetch` falso e as funções de leitura reais.
 *
 * Não há caminho 403: a consulta não é de recurso de ninguém, então não há
 * quem autorizar (o mesmo caso de `/api/roteiros/gerar`). O que ISTO prova:
 * 200 de voos e de hotéis, 401, 400 (sem gastar tentativa), 429 (sem chamar a
 * SerpApi), 503 sem chave, 502 e 504 — e que a chave não vaza no corpo da
 * resposta nem no log.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

const CHAVE = "chave-serpapi-da-rota-456"

const limite = vi.hoisted(() => ({ exigir: vi.fn() }))
vi.mock("@/lib/seguranca/limite", async (original) => ({
  ...(await original<typeof import("@/lib/seguranca/limite")>()),
  exigirLimite: limite.exigir,
}))

const h = vi.hoisted(() => ({ usuario: { id: "u1" } as { id: string } | null, chave: undefined as string | undefined }))
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  envServidor: () => ({ AI_PROVIDER: "fake", SERPAPI_API_KEY: h.chave }),
}))
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.usuario }, error: null }) },
  }),
}))

import { POST } from "@/app/api/reservas/precos/route"

const VOO = { tipo: "voos", origem: "GRU", destino: "LIS", ida: "2027-03-10", volta: "2027-03-20", adultos: 2 }
const HOTEL = { tipo: "hoteis", destino: "Lisboa", entrada: "2027-03-10", saida: "2027-03-17", adultos: 2 }

const fetchFalso = vi.fn()
const log = vi.spyOn(console, "error").mockImplementation(() => {})

function pedido(corpo: unknown) {
  return POST(
    new Request("http://localhost/api/reservas/precos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    }),
  )
}

const responderSerpApi = (corpo: unknown, status = 200) =>
  fetchFalso.mockResolvedValue(new Response(JSON.stringify(corpo), { status }))

beforeEach(() => {
  h.usuario = { id: "u1" }
  h.chave = CHAVE
  limite.exigir.mockReset()
  limite.exigir.mockResolvedValue(undefined)
  fetchFalso.mockReset()
  log.mockClear()
  vi.stubGlobal("fetch", fetchFalso)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("POST /api/reservas/precos", () => {
  it("200: voos lidos da SerpApi, sem cache e sem a chave no corpo", async () => {
    responderSerpApi(RESPOSTA_VOOS)
    const r = await pedido(VOO)
    expect(r.status).toBe(200)
    expect(r.headers.get("cache-control")).toBe("private, no-store")

    const texto = await r.text()
    expect(texto).not.toContain(CHAVE)
    const { voos } = JSON.parse(texto)
    expect(voos.opcoes.map((o: { companhia: string }) => o.companhia)).toEqual(["TAP Air Portugal", "Iberia", "LATAM"])
    expect(voos.nivel).toBe("abaixo do normal")

    // O corpo chegou à SerpApi campo a campo, do resultado do zod.
    const u = new URL(fetchFalso.mock.calls[0][0])
    expect(Object.fromEntries(u.searchParams)).toEqual({
      engine: "google_flights",
      departure_id: "GRU",
      arrival_id: "LIS",
      outbound_date: "2027-03-10",
      return_date: "2027-03-20",
      type: "1",
      adults: "2",
      currency: "BRL",
      hl: "pt-br",
      gl: "br",
      api_key: CHAVE,
    })
    expect(limite.exigir).toHaveBeenCalledWith(expect.anything(), LIMITES.precos)
  })

  it("200: hotéis lidos da SerpApi", async () => {
    responderSerpApi(RESPOSTA_HOTEIS)
    const r = await pedido(HOTEL)
    expect(r.status).toBe(200)
    const { hoteis } = await r.json()
    expect(hoteis.map((x: { nome: string }) => x.nome)).toEqual(["Hotel Avenida Palace", "Apartamento na Alfama"])
    expect(new URL(fetchFalso.mock.calls[0][0]).searchParams.get("engine")).toBe("google_hotels")
  })

  it("200 com lista vazia quando o Google não acha nada", async () => {
    responderSerpApi({ error: "Google Flights hasn't returned any results for this query." })
    const r = await pedido(VOO)
    expect(r.status).toBe(200)
    expect((await r.json()).voos.opcoes).toEqual([])
  })

  it("401 sem sessão, sem contar tentativa e sem chamar a SerpApi", async () => {
    h.usuario = null
    const r = await pedido(VOO)
    expect(r.status).toBe(401)
    expect(limite.exigir).not.toHaveBeenCalled()
    expect(fetchFalso).not.toHaveBeenCalled()
  })

  it.each([
    ["campo a mais (api_key no corpo)", { ...VOO, api_key: "outra" }],
    ["sigla com quatro letras", { ...VOO, origem: "GRUX" }],
    ["nome de cidade no lugar da sigla", { ...VOO, destino: "Lisboa" }],
    ["data que não existe", { ...VOO, ida: "2027-02-30" }],
    ["volta antes da ida", { ...VOO, volta: "2027-03-01" }],
    ["ida no passado", { ...VOO, ida: "2020-01-01", volta: undefined }],
    ["10 adultos", { ...VOO, adultos: 10 }],
    ["hotel com saída igual à entrada", { ...HOTEL, saida: HOTEL.entrada }],
    ["tipo desconhecido", { ...HOTEL, tipo: "carros" }],
    ["corpo que não é JSON", "{ quebrado"],
  ])("400 com %s, sem gastar tentativa e sem chamar a SerpApi", async (_caso, corpo) => {
    const r = await pedido(corpo)
    expect(r.status).toBe(400)
    expect((await r.json()).error).toBe("Dados inválidos")
    expect(limite.exigir).not.toHaveBeenCalled()
    expect(fetchFalso).not.toHaveBeenCalled()
  })

  it("429 no limite, sem chamar a SerpApi", async () => {
    limite.exigir.mockRejectedValue(limiteExcedido(1200))
    const r = await pedido(VOO)
    expect(r.status).toBe(429)
    expect(r.headers.get("retry-after")).toBe("1200")
    expect(fetchFalso).not.toHaveBeenCalled()
  })

  it("503 sem SERPAPI_API_KEY, sem chamar a SerpApi; o painel segue com os links", async () => {
    h.chave = undefined
    const r = await pedido(VOO)
    expect(r.status).toBe(503)
    expect((await r.json()).error).toMatch(/Use os links/)
    expect(fetchFalso).not.toHaveBeenCalled()
  })

  it("503 quando a SerpApi recusa a chave, sem a chave na resposta nem no log", async () => {
    responderSerpApi({ error: `Invalid API key. Your API key should be here: ${CHAVE}` }, 401)
    const r = await pedido(HOTEL)
    expect(r.status).toBe(503)
    expect(await r.text()).not.toContain(CHAVE)
    for (const chamada of log.mock.calls) expect(JSON.stringify(chamada)).not.toContain(CHAVE)
  })

  it("502 quando a SerpApi devolve algo que não é JSON", async () => {
    fetchFalso.mockResolvedValue(new Response("<html>", { status: 200 }))
    expect((await pedido(VOO)).status).toBe(502)
  })

  it("504 quando a SerpApi não responde no prazo", async () => {
    fetchFalso.mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"))
    expect((await pedido(VOO)).status).toBe(504)
  })
})
