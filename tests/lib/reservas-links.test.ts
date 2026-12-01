import { describe, it, expect } from "vitest"
import {
  AEROPORTOS,
  TIPOS_DE_COZINHA,
  codigoDoAeroporto,
  dataValida,
  linksDeHotel,
  linksDeRestaurante,
  linksDeVoo,
  rotuloDoAeroporto,
} from "@/lib/reservas/links"

/**
 * Links de voos, hotéis e restaurantes do painel de Reservas: o endereço de
 * busca de cada empresa, já preenchido. A Avori não consulta preço nem vende.
 *
 * @RF07.8 abrir a busca de voos e hotéis nos sites das empresas
 * @RF08.7 abrir recomendações de restaurantes do destino
 */

const voo = { origem: "São Paulo (GRU)", destino: "Lisboa (LIS)", ida: "2026-12-20", volta: "2026-12-27", adultos: 2 }
const hotel = { destino: "Lisboa", entrada: "2026-12-20", saida: "2026-12-27", adultos: 2, quartos: 1 }
const ids = (r: { links: { id: string }[] }) => r.links.map((l) => l.id)
const url = (r: { links: { id: string; url: string }[] }, id: string) => new URL(r.links.find((l) => l.id === id)!.url)

describe("codigoDoAeroporto", () => {
  it("lê a sigla entre parênteses, como a lista de sugestões devolve", () => {
    expect(codigoDoAeroporto("São Paulo (GRU)")).toBe("GRU")
    expect(codigoDoAeroporto("Qualquer lugar (lis) ")).toBe("LIS")
  })

  it("aceita a sigla sozinha em maiúsculas, ou em minúsculas se ela está na lista", () => {
    expect(codigoDoAeroporto("GRU")).toBe("GRU")
    expect(codigoDoAeroporto("xyz")).toBeNull()
    expect(codigoDoAeroporto("gru")).toBe("GRU")
    expect(codigoDoAeroporto("XYZ")).toBe("XYZ")
  })

  it("deduz pelo nome da cidade, sem diferença de acentos nem de maiúsculas, com o aeroporto principal", () => {
    expect(codigoDoAeroporto("Lisboa")).toBe("LIS")
    expect(codigoDoAeroporto("sao paulo")).toBe("GRU")
    expect(codigoDoAeroporto("  BRASILIA ")).toBe("BSB")
    expect(codigoDoAeroporto("Rio de Janeiro")).toBe("GIG")
  })

  it("não inventa sigla: nome de três letras que não é sigla, ou cidade fora da lista", () => {
    expect(codigoDoAeroporto("Rio")).toBeNull()
    expect(codigoDoAeroporto("Cidade Inexistente")).toBeNull()
    expect(codigoDoAeroporto("")).toBeNull()
  })

  it("todo aeroporto da lista tem sigla de três letras, única, e rótulo que volta à mesma sigla", () => {
    const codigos = AEROPORTOS.map((a) => a.codigo)
    expect(new Set(codigos).size).toBe(codigos.length)
    for (const a of AEROPORTOS) {
      expect(a.codigo).toMatch(/^[A-Z]{3}$/)
      expect(codigoDoAeroporto(rotuloDoAeroporto(a))).toBe(a.codigo)
    }
  })
})

describe("dataValida", () => {
  it("só aceita AAAA-MM-DD que existe no calendário", () => {
    expect(dataValida("2026-12-20")).toBe(true)
    expect(dataValida("2028-02-29")).toBe(true) // ano bissexto
    expect(dataValida("2026-02-29")).toBe(false)
    expect(dataValida("2026-02-30")).toBe(false)
    expect(dataValida("2026-13-01")).toBe(false)
    expect(dataValida("20/12/2026")).toBe(false)
    expect(dataValida("")).toBe(false)
  })
})

describe("linksDeVoo", () => {
  it("ida e volta: Google Flights, Skyscanner, Decolar, Azul e LATAM, todos com https", () => {
    const r = linksDeVoo(voo)
    expect(r.erro).toBeNull()
    expect(r.dica).toBeNull()
    expect(ids(r)).toEqual(["google-voos", "skyscanner", "decolar", "azul", "latam"])
    for (const l of r.links) expect(new URL(l.url).protocol).toBe("https:")
  })

  it("preenche o trecho, as datas e os passageiros em cada empresa", () => {
    const r = linksDeVoo(voo)

    const google = url(r, "google-voos")
    expect(google.hostname).toBe("www.google.com")
    expect(google.searchParams.get("q")).toBe("Flights from GRU to LIS on 2026-12-20 through 2026-12-27")

    const sky = url(r, "skyscanner")
    expect(sky.pathname).toBe("/transporte/passagens-aereas/gru/lis/261220/261227/")
    expect(sky.searchParams.get("adultsv2")).toBe("2")
    expect(sky.searchParams.get("rtn")).toBe("1")

    expect(url(r, "decolar").pathname).toBe("/shop/flights/results/roundtrip/GRU/LIS/2026-12-20/2026-12-27/2/0/0")

    const azul = url(r, "azul")
    expect(azul.hostname).toBe("www.voeazul.com.br")
    expect(azul.searchParams.get("c[0].ds")).toBe("GRU")
    expect(azul.searchParams.get("c[0].as")).toBe("LIS")
    expect(azul.searchParams.get("c[0].std")).toBe("12/20/2026")
    expect(azul.searchParams.get("c[1].ds")).toBe("LIS")
    expect(azul.searchParams.get("c[1].std")).toBe("12/27/2026")
    expect(azul.searchParams.get("p[0].c")).toBe("2")

    const latam = url(r, "latam")
    expect(latam.hostname).toBe("www.latamairlines.com")
    expect(latam.searchParams.get("origin")).toBe("GRU")
    expect(latam.searchParams.get("destination")).toBe("LIS")
    expect(latam.searchParams.get("outbound")).toBe("2026-12-20T12:00:00.000Z")
    expect(latam.searchParams.get("inbound")).toBe("2026-12-27T12:00:00.000Z")
    expect(latam.searchParams.get("trip")).toBe("RT")
    expect(latam.searchParams.get("adt")).toBe("2")
  })

  it("só ida: sem trecho de volta em nenhuma empresa", () => {
    for (const volta of [undefined, "", "  "]) {
      const r = linksDeVoo({ ...voo, volta })
      expect(r.erro).toBeNull()
      expect(url(r, "google-voos").searchParams.get("q")).toBe("Flights from GRU to LIS on 2026-12-20")
      expect(url(r, "skyscanner").pathname).toBe("/transporte/passagens-aereas/gru/lis/261220/")
      expect(url(r, "skyscanner").searchParams.get("rtn")).toBe("0")
      expect(url(r, "decolar").pathname).toBe("/shop/flights/results/oneway/GRU/LIS/2026-12-20/2/0/0")
      expect(url(r, "azul").searchParams.has("c[1].ds")).toBe(false)
      expect(url(r, "latam").searchParams.has("inbound")).toBe(false)
      expect(url(r, "latam").searchParams.get("trip")).toBe("OW")
    }
  })

  it("deduz a sigla pelo nome da cidade quando a pessoa não escolheu na lista", () => {
    const r = linksDeVoo({ ...voo, origem: "São Paulo", destino: "Lisboa" })
    expect(ids(r)).toHaveLength(5)
    expect(url(r, "skyscanner").pathname).toContain("/gru/lis/")
  })

  it("sem sigla numa das pontas, só o Google Flights, com a dica de escolher o aeroporto", () => {
    const r = linksDeVoo({ ...voo, destino: "Cidade Inexistente" })
    expect(ids(r)).toEqual(["google-voos"])
    expect(r.erro).toBeNull()
    expect(r.dica).toMatch(/aeroporto/)
    // O nome entra no endereço como foi digitado, codificado.
    expect(url(r, "google-voos").searchParams.get("q")).toBe("Flights from GRU to Cidade Inexistente on 2026-12-20 through 2026-12-27")
  })

  it("codifica acentos e caracteres que quebrariam o endereço", () => {
    const r = linksDeVoo({ ...voo, destino: "Foz & Iguaçu #1?" })
    // "&", "#" e "?" digitados não viram parâmetro novo nem âncora: o texto volta inteiro.
    expect(url(r, "google-voos").searchParams.get("q")).toContain("Foz & Iguaçu #1?")
    expect(url(r, "google-voos").hash).toBe("")
    expect([...url(r, "google-voos").searchParams.keys()]).toEqual(["q", "hl", "curr"])
  })

  it.each([
    [{ origem: "  " }, "Informe de onde você sai."],
    [{ destino: "" }, "Informe para onde você vai."],
    [{ ida: "" }, "Escolha a data de ida."],
    [{ ida: "2026-02-30" }, "Escolha a data de ida."],
    [{ volta: "2026-13-40" }, "A data de volta não é válida."],
    [{ volta: "2026-12-19" }, "A volta não pode ser antes da ida."],
    [{ adultos: 0 }, "Informe de 1 a 9 passageiros."],
    [{ adultos: 10 }, "Informe de 1 a 9 passageiros."],
    [{ adultos: 1.5 }, "Informe de 1 a 9 passageiros."],
    [{ adultos: Number.NaN }, "Informe de 1 a 9 passageiros."],
    [{ origem: "Lisboa (LIS)" }, "A origem e o destino são o mesmo lugar."],
    [{ origem: "lisboa", destino: "LISBOA" }, "A origem e o destino são o mesmo lugar."],
  ])("busca inválida %j: sem links e com a mensagem certa", (troca, mensagem) => {
    const r = linksDeVoo({ ...voo, ...troca })
    expect(r.links).toEqual([])
    expect(r.erro).toBe(mensagem)
  })

  it("volta no mesmo dia da ida vale (bate e volta)", () => {
    expect(linksDeVoo({ ...voo, volta: voo.ida }).erro).toBeNull()
  })
})

describe("linksDeHotel", () => {
  it("Booking, Airbnb e Expedia, com destino, datas, hóspedes e quartos", () => {
    const r = linksDeHotel({ ...hotel, destino: "São Paulo" })
    expect(r.erro).toBeNull()
    expect(ids(r)).toEqual(["booking", "airbnb", "expedia"])

    const booking = url(r, "booking")
    expect(booking.hostname).toBe("www.booking.com")
    expect(booking.searchParams.get("ss")).toBe("São Paulo")
    expect(booking.searchParams.get("checkin")).toBe("2026-12-20")
    expect(booking.searchParams.get("checkout")).toBe("2026-12-27")
    expect(booking.searchParams.get("group_adults")).toBe("2")
    expect(booking.searchParams.get("no_rooms")).toBe("1")

    const airbnb = url(r, "airbnb")
    expect(decodeURIComponent(airbnb.pathname)).toBe("/s/São Paulo/homes")
    expect(airbnb.searchParams.get("checkin")).toBe("2026-12-20")
    expect(airbnb.searchParams.get("adults")).toBe("2")

    const expedia = url(r, "expedia")
    expect(expedia.searchParams.get("destination")).toBe("São Paulo")
    expect(expedia.searchParams.get("startDate")).toBe("2026-12-20")
    expect(expedia.searchParams.get("endDate")).toBe("2026-12-27")
    expect(expedia.searchParams.get("rooms")).toBe("1")
  })

  it("barra no destino não abre outro caminho no Airbnb", () => {
    const r = linksDeHotel({ ...hotel, destino: "a/b?c=d#e" })
    const airbnb = url(r, "airbnb")
    expect(airbnb.pathname.endsWith("/homes")).toBe(true)
    expect(airbnb.pathname.split("/")).toHaveLength(4) // "", "s", destino, "homes"
    expect(airbnb.hash).toBe("")
  })

  it.each([
    [{ destino: "  " }, "Informe o destino."],
    [{ entrada: "" }, "Escolha a data de entrada."],
    [{ saida: "2026-02-31" }, "Escolha a data de saída."],
    [{ saida: "2026-12-20" }, "A saída precisa ser depois da entrada."],
    [{ saida: "2026-12-19" }, "A saída precisa ser depois da entrada."],
    [{ adultos: 0 }, "Informe de 1 a 9 hóspedes."],
    [{ quartos: 10 }, "Informe de 1 a 9 quartos."],
    [{ quartos: Number.NaN }, "Informe de 1 a 9 quartos."],
  ])("busca inválida %j: sem links e com a mensagem certa", (troca, mensagem) => {
    const r = linksDeHotel({ ...hotel, ...troca })
    expect(r.links).toEqual([])
    expect(r.erro).toBe(mensagem)
  })
})

describe("linksDeRestaurante", () => {
  it("Google Maps, TripAdvisor e Google, buscando o tipo escolhido no destino", () => {
    const r = linksDeRestaurante({ destino: "Lisboa", tipo: "frutos-do-mar" })
    expect(r.erro).toBeNull()
    expect(ids(r)).toEqual(["google-maps", "tripadvisor", "google-busca"])

    const maps = url(r, "google-maps")
    expect(maps.origin + maps.pathname).toBe("https://www.google.com/maps/search/")
    expect(maps.searchParams.get("api")).toBe("1")
    expect(maps.searchParams.get("query")).toBe("restaurantes de frutos do mar em Lisboa")
    expect(url(r, "tripadvisor").searchParams.get("q")).toBe("restaurantes de frutos do mar em Lisboa")
    expect(url(r, "google-busca").searchParams.get("q")).toBe("restaurantes de frutos do mar em Lisboa")
  })

  it("todo tipo da lista gera uma busca que cita o destino", () => {
    for (const t of TIPOS_DE_COZINHA) {
      const r = linksDeRestaurante({ destino: "Recife", tipo: t.id })
      expect(r.erro).toBeNull()
      expect(url(r, "google-maps").searchParams.get("query")).toContain("Recife")
    }
  })

  it("destino vazio ou tipo fora da lista: sem links", () => {
    expect(linksDeRestaurante({ destino: " ", tipo: "melhores" })).toEqual({ links: [], erro: "Informe o destino.", dica: null })
    expect(linksDeRestaurante({ destino: "Lisboa", tipo: "inventado" }).erro).toBe("Escolha um tipo de restaurante da lista.")
  })
})
