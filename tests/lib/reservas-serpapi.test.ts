import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { ErroHttp } from "@/lib/http"
import { consultarSerpApi } from "@/lib/reservas/serpapi"

/**
 * A chamada à SerpApi (S14-F-consulta-google): os erros dela viram 502, 503 ou
 * 504 com mensagem nossa, e a chave, que vai na URL, nunca chega ao log.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

const CHAVE = "chave-serpapi-secreta-123"
const fetchFalso = vi.fn()
const log = vi.spyOn(console, "error").mockImplementation(() => {})

beforeEach(() => {
  fetchFalso.mockReset()
  log.mockClear()
  vi.stubGlobal("fetch", fetchFalso)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const consultar = (sinal = new AbortController().signal) => consultarSerpApi({ engine: "google_flights", departure_id: "GRU" }, CHAVE, sinal)

async function status(promessa: Promise<unknown>): Promise<number> {
  const erro = await promessa.then(
    () => null,
    (e: unknown) => e,
  )
  expect(erro).toBeInstanceOf(ErroHttp)
  return (erro as ErroHttp).status
}

const nenhumLogComAChave = () => {
  for (const chamada of log.mock.calls) expect(JSON.stringify(chamada)).not.toContain(CHAVE)
}

describe("consultarSerpApi", () => {
  it("monta a URL com os parâmetros e a chave, e devolve o JSON", async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ best_flights: [] }), { status: 200 }))
    await expect(consultar()).resolves.toEqual({ best_flights: [] })

    const [url, opcoes] = fetchFalso.mock.calls[0]
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe("https://serpapi.com/search.json")
    expect(Object.fromEntries(u.searchParams)).toEqual({ engine: "google_flights", departure_id: "GRU", api_key: CHAVE })
    expect(opcoes).toMatchObject({ cache: "no-store" })
  })

  it.each([401, 403, 429])("HTTP %i da SerpApi vira 503 e o log diz a causa sem a chave", async (codigo) => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ error: `Invalid API key ${CHAVE}` }), { status: codigo }))
    expect(await status(consultar())).toBe(503)
    expect(log).toHaveBeenCalledTimes(1)
    nenhumLogComAChave()
  })

  it.each([400, 500, 503])("HTTP %i da SerpApi vira 502", async (codigo) => {
    fetchFalso.mockResolvedValue(new Response("{}", { status: codigo }))
    expect(await status(consultar())).toBe(502)
    nenhumLogComAChave()
  })

  it("resposta que não é JSON vira 502", async () => {
    fetchFalso.mockResolvedValue(new Response("<html>erro</html>", { status: 200 }))
    expect(await status(consultar())).toBe(502)
  })

  it("rede fora vira 502, e o log não leva a mensagem do erro (que pode ter a URL)", async () => {
    fetchFalso.mockRejectedValue(new TypeError(`fetch failed https://serpapi.com/search.json?api_key=${CHAVE}`))
    expect(await status(consultar())).toBe(502)
    nenhumLogComAChave()
  })

  it("prazo esgotado vira 504", async () => {
    const controle = new AbortController()
    fetchFalso.mockImplementation(async () => {
      controle.abort()
      throw new DOMException("The operation was aborted.", "TimeoutError")
    })
    expect(await status(consultar(controle.signal))).toBe(504)
  })

  it("prazo que acaba enquanto o corpo chega também vira 504", async () => {
    const controle = new AbortController()
    fetchFalso.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        controle.abort()
        throw new DOMException("The operation was aborted.", "AbortError")
      },
    })
    expect(await status(consultar(controle.signal))).toBe(504)
  })

  it("mensagens para a pessoa não repetem o texto da SerpApi", async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ error: "Your account has run out of searches." }), { status: 429 }))
    const erro = (await consultar().catch((e: unknown) => e)) as ErroHttp
    expect(erro.message).toBe("A consulta de preços não está disponível agora. Use os links para ver os preços no site de cada empresa.")
  })
})
