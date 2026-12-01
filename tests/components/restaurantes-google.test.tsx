// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { LugarDoGoogle } from "@/lib/lugares/google"

/**
 * A lista de restaurantes do Google na aba Restaurantes (S14-F-consulta-google):
 * só consulta no clique, esconde a lista quando a busca muda e mostra a
 * atribuição exigida pelo Google.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

const h = vi.hoisted(() => ({ buscar: vi.fn() }))
vi.mock("@/lib/lugares/places-navegador", () => ({ buscarLugaresNoGoogle: h.buscar }))

import { RestaurantesGoogle } from "@/components/reservas/restaurantes-google"

const lugar = (id: string, extra: Partial<LugarDoGoogle> = {}): LugarDoGoogle => ({
  id,
  nome: `Restaurante ${id}`,
  endereco: "Rua Augusta 1, Lisboa",
  nota: "4,6",
  avaliacoes: "1.234 avaliações",
  preco: { simbolo: "$$", descricao: "moderado" },
  fechadoTemporariamente: false,
  url: `https://maps.google.com/?cid=${id}`,
  ...extra,
})

beforeEach(() => {
  h.buscar.mockReset()
})

const regiao = () => screen.getByRole("region", { name: "Restaurantes no Google" })

describe("RestaurantesGoogle", () => {
  it("não consulta nada até o clique; depois mostra nota, avaliações, preço e endereço", async () => {
    h.buscar.mockResolvedValue([lugar("a"), lugar("b", { nota: null, avaliacoes: null, preco: null, fechadoTemporariamente: true })])
    render(<RestaurantesGoogle destino="Lisboa" tipo="frutos-do-mar" />)
    expect(h.buscar).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole("button", { name: "Ver restaurantes no Google" }))
    expect(h.buscar).toHaveBeenCalledWith("restaurantes de frutos do mar em Lisboa")

    const itens = await within(regiao()).findAllByRole("listitem")
    expect(itens).toHaveLength(2)
    expect(itens[0]).toHaveTextContent("Restaurante a")
    expect(itens[0]).toHaveTextContent("Nota 4,6")
    expect(itens[0]).toHaveTextContent("1.234 avaliações")
    expect(itens[0]).toHaveTextContent("Preço moderado")
    expect(itens[0]).toHaveTextContent("Rua Augusta 1, Lisboa")
    expect(itens[1]).toHaveTextContent("Sem nota")
    expect(itens[1]).toHaveTextContent("Fechado temporariamente")

    const link = within(itens[0]).getByRole("link", { name: /Restaurante a.*abre no Google Maps, em nova aba/ })
    expect(link).toHaveAttribute("href", "https://maps.google.com/?cid=a")
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
    expect(screen.queryByRole("button", { name: "Ver restaurantes no Google" })).not.toBeInTheDocument()
  })

  it("mostra a atribuição 'Google Maps' sem tradução, em Roboto e na cor permitida", async () => {
    h.buscar.mockResolvedValue([lugar("a")])
    render(<RestaurantesGoogle destino="Lisboa" tipo="melhores" />)
    await userEvent.click(screen.getByRole("button", { name: "Ver restaurantes no Google" }))

    const atribuicao = await within(regiao()).findByText("Google Maps")
    expect(atribuicao).toHaveAttribute("translate", "no")
    expect(atribuicao.style.fontFamily).toMatch(/^Roboto/)
    expect(atribuicao.style.color).toBe("rgb(94, 94, 94)")
    expect(atribuicao.style.whiteSpace).toBe("nowrap")
  })

  it("enquanto consulta, o botão fica ocupado e não aceita outro clique", async () => {
    let terminar: (l: LugarDoGoogle[]) => void = () => {}
    h.buscar.mockReturnValue(new Promise((r) => (terminar = r)))
    render(<RestaurantesGoogle destino="Lisboa" tipo="melhores" />)
    await userEvent.click(screen.getByRole("button", { name: "Ver restaurantes no Google" }))

    const ocupado = screen.getByRole("button", { name: /Consultando o Google/ })
    expect(ocupado).toBeDisabled()
    expect(ocupado).toHaveAttribute("aria-busy", "true")
    terminar([])
    expect(await within(regiao()).findByRole("status")).toHaveTextContent("O Google não encontrou restaurantes para essa busca.")
  })

  it("erro do Google: mensagem e 'Tentar de novo', que consulta outra vez", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    h.buscar.mockRejectedValueOnce(new Error("PERMISSION_DENIED")).mockResolvedValueOnce([lugar("a")])
    render(<RestaurantesGoogle destino="Lisboa" tipo="melhores" />)
    await userEvent.click(screen.getByRole("button", { name: "Ver restaurantes no Google" }))

    expect(await within(regiao()).findByRole("status")).toHaveTextContent("Não foi possível consultar o Google agora.")
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
    expect(await within(regiao()).findAllByRole("listitem")).toHaveLength(1)
    expect(h.buscar).toHaveBeenCalledTimes(2)
  })

  it("trocar o tipo esconde a lista da busca anterior e volta o botão", async () => {
    h.buscar.mockResolvedValue([lugar("a")])
    const { rerender } = render(<RestaurantesGoogle destino="Lisboa" tipo="melhores" />)
    await userEvent.click(screen.getByRole("button", { name: "Ver restaurantes no Google" }))
    await within(regiao()).findAllByRole("listitem")

    rerender(<RestaurantesGoogle destino="Lisboa" tipo="vegetariano" />)
    expect(within(regiao()).queryAllByRole("listitem")).toHaveLength(0)
    expect(screen.getByRole("button", { name: "Ver restaurantes no Google" })).toBeInTheDocument()
    expect(h.buscar).toHaveBeenCalledTimes(1)
  })

  it("busca que termina depois de a pessoa trocar o tipo não aparece na busca nova", async () => {
    let terminar: (l: LugarDoGoogle[]) => void = () => {}
    h.buscar.mockReturnValue(new Promise((r) => (terminar = r)))
    const { rerender } = render(<RestaurantesGoogle destino="Lisboa" tipo="melhores" />)
    await userEvent.click(screen.getByRole("button", { name: "Ver restaurantes no Google" }))

    rerender(<RestaurantesGoogle destino="Lisboa" tipo="vegetariano" />)
    terminar([lugar("velho")])
    await Promise.resolve()
    expect(screen.queryByText("Restaurante velho")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Ver restaurantes no Google" })).toBeEnabled()
  })

  it("sem destino não mostra nada: a região de links já diz o que falta", () => {
    const { container } = render(<RestaurantesGoogle destino="  " tipo="melhores" />)
    expect(container).toBeEmptyDOMElement()
  })
})
