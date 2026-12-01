// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { env } from "@/lib/env"
import { CAMPOS_DO_LUGAR, MAXIMO_DE_RESTAURANTES } from "@/lib/lugares/google"
import { PRAZO_DO_SCRIPT_MS, buscarLugaresNoGoogle, carregarPlaces, esquecerPlaces } from "@/lib/lugares/places-navegador"

/**
 * A chamada à Places API (New) no navegador (S14-F-consulta-google). O Maps
 * JavaScript é um dublê em `window.google`: nada sai para a rede.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

const lugar = {
  id: "ChIJ-a",
  displayName: "Cervejaria Ramiro",
  formattedAddress: "Lisboa",
  rating: 4.6,
  userRatingCount: 100,
  priceLevel: "MODERATE",
  googleMapsURI: "https://maps.google.com/?cid=1",
  businessStatus: "OPERATIONAL",
}

const searchByText = vi.fn()

function instalarGoogle(comImportLibrary = true) {
  const places = { Place: { searchByText } }
  window.google = {
    maps: comImportLibrary ? { importLibrary: vi.fn(async () => places) } : { places },
  } as unknown as typeof google
}

const scripts = () => Array.from(document.head.querySelectorAll<HTMLScriptElement>("script[src*='maps.googleapis.com']"))

beforeEach(() => {
  esquecerPlaces()
  searchByText.mockReset()
  searchByText.mockResolvedValue({ places: [lugar] })
  // @ts-expect-error -- o teste começa sem o Maps carregado
  delete window.google
  document.head.innerHTML = ""
})

afterEach(() => {
  vi.useRealTimers()
})

describe("buscarLugaresNoGoogle", () => {
  it("pede só os campos combinados, em português, com no máximo 8 resultados", async () => {
    instalarGoogle()
    const lugares = await buscarLugaresNoGoogle("restaurantes de frutos do mar em Lisboa")

    expect(searchByText).toHaveBeenCalledTimes(1)
    expect(searchByText).toHaveBeenCalledWith({
      textQuery: "restaurantes de frutos do mar em Lisboa",
      fields: [...CAMPOS_DO_LUGAR],
      language: "pt-BR",
      region: "br",
      maxResultCount: MAXIMO_DE_RESTAURANTES,
    })
    expect(lugares).toEqual([expect.objectContaining({ id: "ChIJ-a", nome: "Cervejaria Ramiro", nota: "4,6" })])
  })

  it("a mesma consulta é respondida da memória, sem nova chamada paga", async () => {
    instalarGoogle()
    await buscarLugaresNoGoogle("café da manhã em Lisboa")
    await buscarLugaresNoGoogle("café da manhã em Lisboa")
    expect(searchByText).toHaveBeenCalledTimes(1)

    await buscarLugaresNoGoogle("café da manhã em Porto")
    expect(searchByText).toHaveBeenCalledTimes(2)
  })

  it("falha não fica guardada: a próxima tentativa chama o Google de novo", async () => {
    instalarGoogle()
    searchByText.mockRejectedValueOnce(new Error("PERMISSION_DENIED"))
    await expect(buscarLugaresNoGoogle("x")).rejects.toThrow("PERMISSION_DENIED")
    await expect(buscarLugaresNoGoogle("x")).resolves.toHaveLength(1)
    expect(searchByText).toHaveBeenCalledTimes(2)
  })

  it("funciona também com o Maps carregado pelo script clássico, sem importLibrary", async () => {
    instalarGoogle(false)
    await expect(buscarLugaresNoGoogle("x")).resolves.toHaveLength(1)
  })
})

describe("carregarPlaces", () => {
  it("põe o script uma vez só, mesmo com duas buscas ao mesmo tempo", async () => {
    const primeira = carregarPlaces()
    const segunda = carregarPlaces()
    expect(scripts()).toHaveLength(1)

    const src = new URL(scripts()[0].src)
    // A chave é a do ambiente: o CI define `placeholder-maps-key` antes do
    // vitest.setup, que só preenche a variável quando ela está vazia.
    expect(env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY).not.toBe("")
    expect(src.searchParams.get("key")).toBe(env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY)
    expect(src.searchParams.get("libraries")).toBe("places")
    expect(src.searchParams.get("language")).toBe("pt-BR")

    instalarGoogle()
    scripts()[0].onload?.(new Event("load"))
    const [a, b] = await Promise.all([primeira, segunda])
    expect(a).toBe(b)
    expect(a.Place.searchByText).toBe(searchByText)
  })

  it("script que não carrega vira erro, e a próxima tentativa põe o script de novo", async () => {
    const tentativa = carregarPlaces()
    scripts()[0].onerror?.(new Event("error"))
    await expect(tentativa).rejects.toThrow("Não foi possível carregar o Google Maps")

    void carregarPlaces().catch(() => {})
    expect(scripts()).toHaveLength(2)
  })

  it("script que não responde vira erro no prazo, não espera infinita", async () => {
    vi.useFakeTimers()
    const tentativa = carregarPlaces()
    const verificacao = expect(tentativa).rejects.toThrow("O Google Maps não respondeu")
    await vi.advanceTimersByTimeAsync(PRAZO_DO_SCRIPT_MS)
    await verificacao
  })

  it("Maps carregado sem a biblioteca de lugares vira erro", async () => {
    window.google = { maps: {} } as unknown as typeof google
    await expect(carregarPlaces()).rejects.toThrow("sem a biblioteca de lugares")
  })
})
