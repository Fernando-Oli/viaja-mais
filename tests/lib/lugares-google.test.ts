import { describe, it, expect } from "vitest"
import {
  CAMPOS_DO_LUGAR,
  consultaDeRestaurantes,
  faixaDePreco,
  lugaresDoGoogle,
  type PlaceDoGoogle,
} from "@/lib/lugares/google"

/**
 * Funções puras da lista de restaurantes do Google (S14-F-consulta-google).
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

const completo: PlaceDoGoogle = {
  id: "ChIJ-cervejaria",
  displayName: "Cervejaria Ramiro",
  formattedAddress: "Av. Almirante Reis 1, 1150-007 Lisboa, Portugal",
  rating: 4.6,
  userRatingCount: 41230,
  priceLevel: "MODERATE",
  googleMapsURI: "https://maps.google.com/?cid=123",
  businessStatus: "OPERATIONAL",
}

describe("consultaDeRestaurantes", () => {
  it("a frase do tipo de cozinha vira a consulta", () => {
    expect(consultaDeRestaurantes({ destino: " Lisboa ", tipo: "frutos-do-mar" })).toEqual({
      consulta: "restaurantes de frutos do mar em Lisboa",
      erro: null,
    })
  })

  it("mantém acentos do destino", () => {
    expect(consultaDeRestaurantes({ destino: "São Luís", tipo: "tipica" }).consulta).toBe("restaurantes de comida típica em São Luís")
  })

  it("destino vazio e tipo desconhecido não viram consulta", () => {
    expect(consultaDeRestaurantes({ destino: "   ", tipo: "melhores" })).toEqual({ consulta: null, erro: "Informe o destino." })
    expect(consultaDeRestaurantes({ destino: "Lisboa", tipo: "sushi" })).toEqual({
      consulta: null,
      erro: "Escolha um tipo de restaurante da lista.",
    })
  })
})

describe("faixaDePreco", () => {
  it.each([
    ["FREE", "Grátis", "grátis"],
    ["INEXPENSIVE", "$", "barato"],
    ["MODERATE", "$$", "moderado"],
    ["EXPENSIVE", "$$$", "caro"],
    ["VERY_EXPENSIVE", "$$$$", "muito caro"],
    // A documentação do Maps JavaScript também mostra estes formatos.
    ["Moderate", "$$", "moderado"],
    ["Very Expensive", "$$$$", "muito caro"],
  ])("%s vira %s", (nivel, simbolo, descricao) => {
    expect(faixaDePreco(nivel)).toEqual({ simbolo, descricao })
  })

  it("ausente ou desconhecido não mostra faixa", () => {
    expect(faixaDePreco(null)).toBeNull()
    expect(faixaDePreco(undefined)).toBeNull()
    expect(faixaDePreco("")).toBeNull()
    expect(faixaDePreco("PRICE_LEVEL_UNSPECIFIED")).toBeNull()
  })
})

describe("lugaresDoGoogle", () => {
  it("converte o lugar completo", () => {
    expect(lugaresDoGoogle([completo])).toEqual([
      {
        id: "ChIJ-cervejaria",
        nome: "Cervejaria Ramiro",
        endereco: "Av. Almirante Reis 1, 1150-007 Lisboa, Portugal",
        nota: "4,6",
        avaliacoes: "41.230 avaliações",
        preco: { simbolo: "$$", descricao: "moderado" },
        fechadoTemporariamente: false,
        url: "https://maps.google.com/?cid=123",
      },
    ])
  })

  it("lugar sem nota, sem avaliações, sem preço e sem endereço continua na lista", () => {
    const [lugar] = lugaresDoGoogle([{ id: "x", displayName: "Tasca", rating: null, userRatingCount: 0, formattedAddress: "  " }])
    expect(lugar).toMatchObject({ nota: null, avaliacoes: null, preco: null, endereco: null })
  })

  it("uma avaliação fica no singular; nota fora de 1 a 5 não aparece", () => {
    const [um] = lugaresDoGoogle([{ ...completo, userRatingCount: 1, rating: 5 }])
    expect(um.avaliacoes).toBe("1 avaliação")
    expect(um.nota).toBe("5,0")
    expect(lugaresDoGoogle([{ ...completo, rating: 0 }])[0].nota).toBeNull()
    expect(lugaresDoGoogle([{ ...completo, rating: Number.NaN }])[0].nota).toBeNull()
    expect(lugaresDoGoogle([{ ...completo, userRatingCount: 2.5 }])[0].avaliacoes).toBeNull()
  })

  it("lugar fechado de vez sai; fechado temporariamente fica, marcado", () => {
    const lista = lugaresDoGoogle([
      { ...completo, id: "a", businessStatus: "CLOSED_PERMANENTLY" },
      { ...completo, id: "b", businessStatus: "CLOSED_TEMPORARILY" },
    ])
    expect(lista.map((l) => [l.id, l.fechadoTemporariamente])).toEqual([["b", true]])
  })

  it("lugar sem id ou sem nome sai", () => {
    expect(lugaresDoGoogle([{ ...completo, id: null }, { ...completo, displayName: " " }])).toEqual([])
  })

  it("link que não é https é trocado pelo endereço do Maps com o id do lugar", () => {
    for (const uri of ["javascript:alert(1)", "http://maps.google.com/?cid=1", "não é url", null]) {
      const [lugar] = lugaresDoGoogle([{ ...completo, displayName: "Café & Cia", googleMapsURI: uri }])
      expect(lugar.url).toBe("https://www.google.com/maps/search/?api=1&query=Caf%C3%A9+%26+Cia&query_place_id=ChIJ-cervejaria")
    }
  })
})

it("pede só os oito campos combinados no plano: sem foto, sem avaliação, sem '*'", () => {
  expect([...CAMPOS_DO_LUGAR].sort()).toEqual(
    ["businessStatus", "displayName", "formattedAddress", "googleMapsURI", "id", "priceLevel", "rating", "userRatingCount"].sort(),
  )
})
