// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { PrecosDeHoteis, PrecosDeVoos, corpoDeHotel, corpoDeVoo } from "@/components/reservas/precos-google"
import type { OpcaoDeHotel, PrecosDeVoo } from "@/lib/reservas/precos"

/**
 * Os preços do Google Flights e do Google Hotels na tela (S14-F-consulta-google):
 * só consulta no clique, mostra a resposta da rota e explica cada erro.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

const VOO = { origem: "São Paulo (GRU)", destino: "Lisboa (LIS)", ida: "2027-03-10", volta: "2027-03-20", adultos: "2" }
const HOTEL = { destino: "Lisboa", entrada: "2027-03-10", saida: "2027-03-17", adultos: "2" }

const VOOS: PrecosDeVoo = {
  opcoes: [
    {
      id: "a",
      companhia: "TAP Air Portugal",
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
    },
    {
      id: "b",
      companhia: "Iberia",
      logo: null,
      origem: "GRU",
      destino: "LIS",
      saida: "16:05",
      chegada: "08:15",
      diasDepois: 1,
      duracao: "13 h 10 min",
      paradas: 1,
      escalas: ["MAD"],
      preco: "R$ 3.590",
      valor: 3590,
    },
  ],
  nivel: "abaixo do normal",
  faixaTipica: ["R$ 3.900", "R$ 5.600"],
}

const HOTEIS: OpcaoDeHotel[] = [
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
]

const fetchFalso = vi.fn()
const responder = (status: number, corpo: unknown) =>
  fetchFalso.mockResolvedValue(new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } }))

beforeEach(() => {
  fetchFalso.mockReset()
  vi.stubGlobal("fetch", fetchFalso)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("corpo da consulta", () => {
  it("voo só vira consulta com as duas siglas, datas válidas e de 1 a 9 adultos", () => {
    expect(corpoDeVoo(VOO)).toEqual({ tipo: "voos", origem: "GRU", destino: "LIS", ida: "2027-03-10", volta: "2027-03-20", adultos: 2 })
    expect(corpoDeVoo({ ...VOO, volta: "" })).toEqual({ tipo: "voos", origem: "GRU", destino: "LIS", ida: "2027-03-10", adultos: 2 })
    expect(corpoDeVoo({ ...VOO, destino: "Cidade Inexistente" })).toBeNull()
    expect(corpoDeVoo({ ...VOO, destino: "GRU" })).toBeNull()
    expect(corpoDeVoo({ ...VOO, ida: "" })).toBeNull()
    expect(corpoDeVoo({ ...VOO, volta: "2027-03-01" })).toBeNull()
    expect(corpoDeVoo({ ...VOO, volta: "2027-02-30" })).toBeNull()
    expect(corpoDeVoo({ ...VOO, adultos: "0" })).toBeNull()
    expect(corpoDeVoo({ ...VOO, adultos: "1.5" })).toBeNull()
  })

  it("hotel só vira consulta com destino, saída depois da entrada e de 1 a 9 hóspedes", () => {
    expect(corpoDeHotel(HOTEL)).toEqual({ tipo: "hoteis", destino: "Lisboa", entrada: "2027-03-10", saida: "2027-03-17", adultos: 2 })
    expect(corpoDeHotel({ ...HOTEL, destino: " " })).toBeNull()
    expect(corpoDeHotel({ ...HOTEL, saida: HOTEL.entrada })).toBeNull()
    expect(corpoDeHotel({ ...HOTEL, entrada: "" })).toBeNull()
    expect(corpoDeHotel({ ...HOTEL, adultos: "10" })).toBeNull()
  })
})

describe("PrecosDeVoos", () => {
  it("não consulta até o clique; depois mostra horários, paradas, preço e a faixa típica", async () => {
    responder(200, { voos: VOOS })
    render(<PrecosDeVoos voo={VOO} linkGoogle="https://www.google.com/travel/flights?q=x" />)
    const regiao = screen.getByRole("region", { name: "Preços no Google Flights" })
    expect(regiao).toHaveTextContent("Total para 2 adultos, ida e volta, com taxas")
    expect(fetchFalso).not.toHaveBeenCalled()

    await userEvent.click(within(regiao).getByRole("button", { name: "Ver preços" }))
    const [url, opcoes] = fetchFalso.mock.calls[0]
    expect(url).toBe("/api/reservas/precos")
    expect(opcoes.method).toBe("POST")
    expect(JSON.parse(opcoes.body)).toEqual({ tipo: "voos", origem: "GRU", destino: "LIS", ida: "2027-03-10", volta: "2027-03-20", adultos: 2 })

    const itens = await within(regiao).findAllByRole("listitem")
    expect(itens).toHaveLength(2)
    expect(itens[0]).toHaveTextContent("TAP Air Portugal")
    expect(itens[0]).toHaveTextContent("22:10 GRU → 11:50+1 LIS")
    expect(itens[0]).toHaveTextContent("Direto")
    expect(itens[0]).toHaveTextContent("R$ 4.321")
    expect(within(itens[0]).getByLabelText("chega 1 dia depois")).toBeInTheDocument()
    expect(itens[1]).toHaveTextContent("1 parada (MAD)")
    expect(regiao).toHaveTextContent("os preços estão abaixo do normal: o Google considera típico de R$ 3.900 a R$ 5.600")

    const link = within(regiao).getByRole("link", { name: /Ver todas as opções e comprar no Google Flights/ })
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
  })

  it("busca sem sigla não mostra a consulta: a SerpApi não aceita nome de cidade", () => {
    const { container } = render(<PrecosDeVoos voo={{ ...VOO, destino: "Cidade Inexistente" }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("só ida, um adulto e nenhum voo encontrado", async () => {
    responder(200, { voos: { opcoes: [], nivel: null, faixaTipica: null } })
    render(<PrecosDeVoos voo={{ ...VOO, volta: "", adultos: "1" }} />)
    expect(screen.getByRole("region")).toHaveTextContent("Total para 1 adulto, só ida")
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    expect(await screen.findByRole("status")).toHaveTextContent("O Google Flights não encontrou voos para essa busca.")
  })

  it("erro 503 mostra a mensagem da rota e 'Tentar de novo' consulta outra vez", async () => {
    responder(503, { error: "A consulta de preços não está disponível agora. Use os links para ver os preços no site de cada empresa." })
    render(<PrecosDeVoos voo={VOO} />)
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    expect(await screen.findByRole("status")).toHaveTextContent("Use os links")

    responder(200, { voos: VOOS })
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
    expect(await screen.findAllByRole("listitem")).toHaveLength(2)
    expect(fetchFalso).toHaveBeenCalledTimes(2)
  })

  it("400 mostra a explicação do zod", async () => {
    responder(400, { error: "Dados inválidos", detalhes: { formErrors: [], fieldErrors: { ida: ["a ida já passou"] } } })
    render(<PrecosDeVoos voo={VOO} />)
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    expect(await screen.findByRole("status")).toHaveTextContent("Confira a busca: a ida já passou.")
  })

  it("rede fora ou resposta sem corpo vira a mensagem genérica", async () => {
    fetchFalso.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    render(<PrecosDeVoos voo={VOO} />)
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    expect(await screen.findByRole("status")).toHaveTextContent("Não foi possível consultar os preços agora.")

    fetchFalso.mockResolvedValueOnce(new Response("", { status: 500 }))
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
    expect(await screen.findByRole("status")).toHaveTextContent("Não foi possível consultar os preços agora.")
  })

  it("enquanto consulta, o botão fica ocupado; trocar a data esconde o resultado anterior", async () => {
    let terminar: (r: Response) => void = () => {}
    fetchFalso.mockReturnValue(new Promise((r) => (terminar = r)))
    const { rerender } = render(<PrecosDeVoos voo={VOO} />)
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    const ocupado = screen.getByRole("button", { name: /Consultando preços/ })
    expect(ocupado).toBeDisabled()
    expect(ocupado).toHaveAttribute("aria-busy", "true")

    terminar(new Response(JSON.stringify({ voos: VOOS }), { status: 200 }))
    expect(await screen.findAllByRole("listitem")).toHaveLength(2)

    rerender(<PrecosDeVoos voo={{ ...VOO, ida: "2027-03-11" }} />)
    expect(screen.queryAllByRole("listitem")).toHaveLength(0)
    expect(screen.getByRole("button", { name: "Ver preços" })).toBeEnabled()
  })
})

describe("PrecosDeHoteis", () => {
  it("mostra estrelas, nota, diária, total e o link do hotel em nova aba", async () => {
    responder(200, { hoteis: HOTEIS })
    render(<PrecosDeHoteis hotel={HOTEL} />)
    const regiao = screen.getByRole("region", { name: "Preços no Google Hotels" })
    expect(regiao).toHaveTextContent("Para 2 hóspedes e 7 noites")

    await userEvent.click(within(regiao).getByRole("button", { name: "Ver preços" }))
    expect(JSON.parse(fetchFalso.mock.calls[0][1].body)).toEqual({
      tipo: "hoteis",
      destino: "Lisboa",
      entrada: "2027-03-10",
      saida: "2027-03-17",
      adultos: 2,
    })
    const [item] = await within(regiao).findAllByRole("listitem")
    expect(item).toHaveTextContent("5 estrelas")
    expect(item).toHaveTextContent("Nota 4,6")
    expect(item).toHaveTextContent("3.021 avaliações")
    expect(item).toHaveTextContent("R$ 1.250 por noite")
    expect(item).toHaveTextContent("R$ 8.750 no total")
    const link = within(item).getByRole("link", { name: /Hotel Avenida Palace/ })
    expect(link).toHaveAttribute("href", "https://www.hotelavenidapalace.pt/")
    expect(link).toHaveAttribute("target", "_blank")
  })

  it("um hóspede, uma noite e nenhum hotel com preço", async () => {
    responder(200, { hoteis: [] })
    render(<PrecosDeHoteis hotel={{ ...HOTEL, saida: "2027-03-11", adultos: "1" }} />)
    expect(screen.getByRole("region")).toHaveTextContent("Para 1 hóspede e 1 noite")
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    expect(await screen.findByRole("status")).toHaveTextContent("O Google Hotels não encontrou hospedagem com preço para essas datas.")
  })

  it("hotel sem nota, sem estrelas e só com a diária", async () => {
    responder(200, { hoteis: [{ ...HOTEIS[0], nota: null, avaliacoes: null, estrelas: null, total: null, imagem: null }] })
    render(<PrecosDeHoteis hotel={HOTEL} />)
    await userEvent.click(screen.getByRole("button", { name: "Ver preços" }))
    const [item] = await screen.findAllByRole("listitem")
    expect(item).toHaveTextContent("R$ 1.250 por noite")
    expect(item).not.toHaveTextContent("estrela")
    expect(item).not.toHaveTextContent("no total")
  })

  it("busca incompleta não mostra a consulta", () => {
    const { container } = render(<PrecosDeHoteis hotel={{ ...HOTEL, saida: "" }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
