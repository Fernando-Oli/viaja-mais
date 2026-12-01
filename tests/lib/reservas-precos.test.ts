import { describe, it, expect } from "vitest"
import { consultaDePrecoSchema, hojeEmSaoPaulo } from "@/lib/schemas/precos"
import {
  MAXIMO_DE_OPCOES,
  formatarDuracao,
  formatarReais,
  lerHoteis,
  lerVoos,
  parametrosDeHoteis,
  parametrosDeVoos,
} from "@/lib/reservas/precos"
import { RESPOSTA_HOTEIS, RESPOSTA_VOOS } from "../fixtures/serpapi"

/**
 * Preços de voos e hotéis pela SerpApi (S14-F-consulta-google): o contrato de
 * entrada, os parâmetros da busca e a leitura desconfiada da resposta.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

const VOO = { tipo: "voos", origem: "GRU", destino: "LIS", ida: "2027-03-10", volta: "2027-03-20", adultos: 2 }
const HOTEL = { tipo: "hoteis", destino: "Lisboa", entrada: "2027-03-10", saida: "2027-03-17", adultos: 2 }

const erros = (corpo: unknown) => {
  const r = consultaDePrecoSchema.safeParse(corpo)
  return r.success ? null : r.error.flatten()
}

describe("consultaDePrecoSchema", () => {
  it("aceita voo de ida e volta, voo só de ida e hotel", () => {
    expect(erros(VOO)).toBeNull()
    expect(erros({ ...VOO, volta: undefined })).toBeNull()
    expect(erros(HOTEL)).toBeNull()
  })

  it("recusa campo a mais, inclusive api_key no corpo", () => {
    expect(erros({ ...VOO, api_key: "roubada" })?.formErrors.join()).toMatch(/api_key/)
    expect(erros({ ...HOTEL, engine: "google" })).not.toBeNull()
    expect(erros({ ...VOO, tipo: "carros" })).not.toBeNull()
  })

  it("sigla só com três letras maiúsculas; nome de cidade não serve para a SerpApi", () => {
    for (const origem of ["GRUX", "gru", "São Paulo", "GR"]) {
      expect(erros({ ...VOO, origem })?.fieldErrors.origem).toEqual(["use a sigla do aeroporto, com três letras"])
    }
  })

  it("datas: formato, calendário, ordem e passado", () => {
    expect(erros({ ...VOO, ida: "10/03/2027" })?.fieldErrors.ida).toBeDefined()
    expect(erros({ ...VOO, ida: "2027-02-30" })?.fieldErrors.ida).toBeDefined()
    expect(erros({ ...VOO, volta: "2027-03-01" })?.fieldErrors.volta).toEqual(["a volta não pode ser antes da ida"])
    expect(erros({ ...VOO, ida: "2020-01-01", volta: "2020-01-05" })?.fieldErrors.ida).toEqual(["a ida já passou"])
    expect(erros({ ...VOO, destino: "GRU" })?.fieldErrors.destino).toEqual(["a origem e o destino são o mesmo aeroporto"])

    expect(erros({ ...HOTEL, saida: HOTEL.entrada })?.fieldErrors.saida).toEqual(["a saída precisa ser depois da entrada"])
    expect(erros({ ...HOTEL, saida: "2027-04-10" })?.fieldErrors.saida).toEqual(["a estadia pode ter até 30 noites"])
    expect(erros({ ...HOTEL, saida: "2027-04-09" })).toBeNull()
    expect(erros({ ...HOTEL, entrada: "2020-01-01", saida: "2020-01-03" })?.fieldErrors.entrada).toEqual(["a entrada já passou"])
    expect(erros({ ...HOTEL, saida: "2027-13-01" })?.fieldErrors.saida).toBeDefined()
  })

  it("pessoas de 1 a 9, como número inteiro", () => {
    for (const adultos of [0, 10, 1.5, "2"]) expect(erros({ ...VOO, adultos })?.fieldErrors.adultos).toBeDefined()
    expect(erros({ ...HOTEL, destino: "   " })?.fieldErrors.destino).toEqual(["informe o destino"])
    expect(erros({ ...HOTEL, destino: "x".repeat(101) })?.fieldErrors.destino).toBeDefined()
  })

  it("'hoje' é o de São Paulo, não o do UTC", () => {
    // 23h de 01/12 em São Paulo já é 02/12 no UTC.
    expect(hojeEmSaoPaulo(new Date("2026-12-02T02:00:00Z"))).toBe("2026-12-01")
    expect(hojeEmSaoPaulo(new Date("2026-12-02T03:00:00Z"))).toBe("2026-12-02")
  })
})

describe("parâmetros da SerpApi", () => {
  it("voo de ida e volta é type 1, com return_date", () => {
    expect(parametrosDeVoos(VOO as never)).toEqual({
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
    })
  })

  it("voo só de ida é type 2, sem return_date", () => {
    const p = parametrosDeVoos({ ...VOO, volta: undefined } as never)
    expect(p.type).toBe("2")
    expect(p).not.toHaveProperty("return_date")
  })

  it("hotel leva o destino em q, sem nada além do combinado", () => {
    expect(parametrosDeHoteis(HOTEL as never)).toEqual({
      engine: "google_hotels",
      q: "Lisboa",
      check_in_date: "2027-03-10",
      check_out_date: "2027-03-17",
      adults: "2",
      currency: "BRL",
      hl: "pt-br",
      gl: "br",
    })
  })
})

describe("formatação", () => {
  it("reais sem centavos e duração em horas e minutos", () => {
    expect(formatarReais(4321)).toBe("R$ 4.321")
    expect(formatarReais(3589.6)).toBe("R$ 3.590")
    expect(formatarDuracao(580)).toBe("9 h 40 min")
    expect(formatarDuracao(540)).toBe("9 h")
    expect(formatarDuracao(45)).toBe("45 min")
  })
})

describe("lerVoos", () => {
  it("lê as opções boas e descarta as quebradas, na ordem do Google", () => {
    const { opcoes, nivel, faixaTipica } = lerVoos(RESPOSTA_VOOS)
    expect(opcoes.map((o) => o.companhia)).toEqual(["TAP Air Portugal", "Iberia", "LATAM"])

    expect(opcoes[0]).toMatchObject({
      logo: "https://www.gstatic.com/flights/airline_logos/70px/TP.png",
      origem: "GRU",
      destino: "LIS",
      saida: "22:10",
      chegada: "11:50",
      diasDepois: 1,
      duracao: "9 h 40 min",
      paradas: 0,
      escalas: [],
      preco: "R$ 4.321",
      valor: 4321,
    })
    // Com escala: a companhia aparece uma vez, a escala é listada e o logo
    // que não é https fica de fora.
    expect(opcoes[1]).toMatchObject({ logo: null, paradas: 1, escalas: ["MAD"], duracao: "13 h 10 min", diasDepois: 1, preco: "R$ 3.590" })
    expect(opcoes[2]).toMatchObject({ diasDepois: 0, saida: "09:00", chegada: "23:45" })

    expect(nivel).toBe("abaixo do normal")
    expect(faixaTipica).toEqual(["R$ 3.900", "R$ 5.600"])
  })

  it(`no máximo ${MAXIMO_DE_OPCOES} opções`, () => {
    const bom = RESPOSTA_VOOS.best_flights[0]
    expect(lerVoos({ best_flights: Array(9).fill(bom) }).opcoes).toHaveLength(MAXIMO_DE_OPCOES)
  })

  it("resposta vazia, sem resultado ou de outro formato vira lista vazia", () => {
    for (const json of [null, "texto", {}, { error: "Google Flights hasn't returned any results for this query." }, { best_flights: "x" }]) {
      expect(lerVoos(json)).toEqual({ opcoes: [], nivel: null, faixaTipica: null })
    }
  })

  it("nível desconhecido ou faixa quebrada não aparecem", () => {
    const base = { best_flights: RESPOSTA_VOOS.best_flights }
    expect(lerVoos({ ...base, price_insights: { price_level: "weird", typical_price_range: [1, 2] } }).nivel).toBeNull()
    expect(lerVoos({ ...base, price_insights: { price_level: "high", typical_price_range: ["1"] } })).toMatchObject({ nivel: null, faixaTipica: null })
    expect(lerVoos({ ...base, price_insights: { price_level: "typical" } })).toMatchObject({ nivel: "normal", faixaTipica: null })
  })
})

describe("lerHoteis", () => {
  it("lê os hotéis com preço e descarta os sem preço ou sem nome", () => {
    const hoteis = lerHoteis(RESPOSTA_HOTEIS, "Lisboa")
    expect(hoteis).toEqual([
      {
        id: "prop-1",
        nome: "Hotel Avenida Palace",
        nota: "4,6",
        avaliacoes: "3.021 avaliações",
        estrelas: 5,
        diaria: "R$ 1.250",
        total: "R$ 8.750",
        imagem: "https://lh3.googleusercontent.com/hotel-1",
        url: "https://www.hotelavenidapalace.pt/",
      },
      {
        id: "1-Apartamento na Alfama",
        nome: "Apartamento na Alfama",
        nota: "4,2",
        avaliacoes: "1 avaliação",
        estrelas: null,
        diaria: "R$ 410",
        total: null,
        // data: e http não entram em src nem em href.
        imagem: null,
        url: "https://www.google.com/search?q=Apartamento+na+Alfama+Lisboa&hl=pt-BR",
      },
    ])
  })

  it("estrelas fora de 1 a 5 não aparecem; no máximo 6 hotéis", () => {
    const bom = RESPOSTA_HOTEIS.properties[0]
    expect(lerHoteis({ properties: [{ ...bom, extracted_hotel_class: 7 }] }, "Lisboa")[0].estrelas).toBeNull()
    expect(lerHoteis({ properties: Array(9).fill(bom) }, "Lisboa")).toHaveLength(MAXIMO_DE_OPCOES)
  })

  it("resposta vazia ou de outro formato vira lista vazia", () => {
    for (const json of [null, {}, { error: "Google Hotels hasn't returned any results for this query." }, { properties: {} }]) {
      expect(lerHoteis(json, "Lisboa")).toEqual([])
    }
  })
})
