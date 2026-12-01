// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

/**
 * O coração e a seção de comentários na tela (S08-M-curtir-comentar):
 * curtir otimista que volta atrás no erro, e escrever, listar e excluir
 * comentários com o total acompanhando.
 *
 * @RF10.1 curtir · @RF10.2 remover a curtida · @RF10.3 comentar · @RF10.4 excluir o comentário
 */

const h = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: h.toast }) }))

import { BotaoCurtir } from "@/components/social/curtir"
import { Comentarios } from "@/components/social/comentarios"

const ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const resposta = (status: number, corpo: unknown = {}) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(corpo) })

const comentario = (id: string, texto: string, extra: object = {}) => ({
  id,
  autor: { username: "bia", full_name: "Bia Lima", avatar_url: null },
  texto,
  created_at: "2026-11-18T16:00:00Z",
  proprio: false,
  pode_excluir: false,
  ...extra,
})

beforeEach(() => {
  h.toast.mockReset()
  vi.unstubAllGlobals()
})

describe("BotaoCurtir", () => {
  it("curte: muda na hora, chama POST e fica com o total da rota", async () => {
    const fetch = vi.fn(() => resposta(200, { curtidas: 8, curti: true }))
    vi.stubGlobal("fetch", fetch)
    render(<BotaoCurtir postId={ID} inicial={{ curtidas: 4, curti: false }} />)

    const botao = screen.getByRole("button", { name: "Curtir, 4 curtidas" })
    expect(botao).toHaveAttribute("aria-pressed", "false")
    await userEvent.click(botao)

    expect(fetch).toHaveBeenCalledWith(`/api/social/posts/${ID}/curtida`, { method: "POST" })
    await waitFor(() => expect(screen.getByRole("button", { name: "Curtir, 8 curtidas" })).toHaveAttribute("aria-pressed", "true"))
  })

  it("descurte com DELETE; no singular, 1 curtida", async () => {
    const fetch = vi.fn(() => resposta(200, { curtidas: 1, curti: false }))
    vi.stubGlobal("fetch", fetch)
    render(<BotaoCurtir postId={ID} inicial={{ curtidas: 2, curti: true }} />)
    await userEvent.click(screen.getByRole("button", { name: /^Curtir/ }))
    expect(fetch).toHaveBeenCalledWith(`/api/social/posts/${ID}/curtida`, { method: "DELETE" })
    await waitFor(() => expect(screen.getByRole("button", { name: "Curtir, 1 curtida" })).toHaveAttribute("aria-pressed", "false"))
  })

  it.each([
    [401, "Sua sessão expirou"],
    [404, "Esta publicação não está mais disponível"],
    [500, "Não foi possível curtir agora"],
  ])("com %i, volta ao que era e avisa", async (status, titulo) => {
    vi.stubGlobal("fetch", vi.fn(() => resposta(status)))
    render(<BotaoCurtir postId={ID} inicial={{ curtidas: 4, curti: false }} />)
    await userEvent.click(screen.getByRole("button", { name: /^Curtir/ }))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: titulo })))
    expect(screen.getByRole("button", { name: "Curtir, 4 curtidas" })).toHaveAttribute("aria-pressed", "false")
  })

  it("sem conexão, volta ao que era e avisa", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("rede"))))
    render(<BotaoCurtir postId={ID} inicial={{ curtidas: 0, curti: false }} />)
    await userEvent.click(screen.getByRole("button", { name: /^Curtir/ }))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sem conexão com o servidor" })))
    expect(screen.getByRole("button", { name: "Curtir, 0 curtidas" })).toBeInTheDocument()
  })
})

describe("Comentarios", () => {
  it("lista, publica no topo e sobe o total; o botão só habilita com texto", async () => {
    const aoMudarTotal = vi.fn()
    const fetch = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? resposta(201, { comentario: comentario("c2", "Que vista!", { proprio: true, pode_excluir: true, autor: { username: "ana", full_name: "Ana", avatar_url: null } }) })
        : resposta(200, { comentarios: [comentario("c1", "Primeiro!")], proximo: null }),
    )
    vi.stubGlobal("fetch", fetch)
    render(<Comentarios postId={ID} total={1} aoMudarTotal={aoMudarTotal} />)

    expect(screen.getByRole("heading", { name: "Comentários (1)" })).toBeInTheDocument()
    const lista = await screen.findByRole("list", { name: "Comentários" })
    expect(within(lista).getByText("Primeiro!")).toBeInTheDocument()

    const publicar = screen.getByRole("button", { name: "Publicar" })
    expect(publicar).toBeDisabled()
    await userEvent.type(screen.getByLabelText("Escreva um comentário"), "   ")
    expect(publicar).toBeDisabled()
    await userEvent.type(screen.getByLabelText("Escreva um comentário"), "Que vista!")
    expect(screen.getByText("10/500")).toBeInTheDocument()
    await userEvent.click(publicar)

    const [url, init] = fetch.mock.calls[1]
    expect(url).toBe(`/api/social/posts/${ID}/comentarios`)
    expect(JSON.parse(String(init?.body))).toEqual({ texto: "Que vista!" })
    await waitFor(() => expect(within(lista).getAllByRole("listitem")[0]).toHaveTextContent("Que vista!"))
    expect(aoMudarTotal).toHaveBeenCalledWith(1)
    expect(screen.getByLabelText("Escreva um comentário")).toHaveValue("")
  })

  it("acima de 500 caracteres, o contador avisa e o botão fica desabilitado", async () => {
    vi.stubGlobal("fetch", vi.fn(() => resposta(200, { comentarios: [], proximo: null })))
    render(<Comentarios postId={ID} total={0} aoMudarTotal={vi.fn()} />)
    expect(await screen.findByText("Nenhum comentário ainda.")).toBeInTheDocument()
    const campo = screen.getByLabelText("Escreva um comentário")
    await userEvent.click(campo)
    await userEvent.paste("a".repeat(501))
    expect(screen.getByText("501/500")).toBeInTheDocument()
    expect(campo).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("button", { name: "Publicar" })).toBeDisabled()
  })

  it.each([
    [401, {}, "Sua sessão expirou"],
    [403, { codigo: "sem_username" }, "Escolha um nome de usuário"],
    [404, {}, "Não está mais disponível"],
    [400, { error: "Dados inválidos", detalhes: { fieldErrors: { texto: ["escreva o comentário"] } } }, "Não foi possível comentar"],
  ])("publicar com %i avisa por toast e mantém o texto", async (status, corpo, titulo) => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => (init?.method === "POST" ? resposta(status, corpo) : resposta(200, { comentarios: [], proximo: null }))),
    )
    render(<Comentarios postId={ID} total={0} aoMudarTotal={vi.fn()} />)
    await screen.findByText("Nenhum comentário ainda.")
    await userEvent.type(screen.getByLabelText("Escreva um comentário"), "oi")
    await userEvent.click(screen.getByRole("button", { name: "Publicar" }))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: titulo })))
    expect(screen.getByLabelText("Escreva um comentário")).toHaveValue("oi")
  })

  it("excluir passa pelo ConfirmModal, chama DELETE e desce o total", async () => {
    const aoMudarTotal = vi.fn()
    const fetch = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? resposta(200, { ok: true })
        : resposta(200, { comentarios: [comentario("c1", "Meu comentário", { proprio: true, pode_excluir: true })], proximo: null }),
    )
    vi.stubGlobal("fetch", fetch)
    render(<Comentarios postId={ID} total={1} aoMudarTotal={aoMudarTotal} />)

    await userEvent.click(await screen.findByRole("button", { name: "Excluir o comentário de @bia" }))
    const dialogo = await screen.findByRole("alertdialog")
    expect(fetch).toHaveBeenCalledTimes(1)
    await userEvent.click(within(dialogo).getByRole("button", { name: "Excluir" }))

    await waitFor(() => expect(fetch).toHaveBeenCalledWith(`/api/social/posts/${ID}/comentarios/c1`, { method: "DELETE" }))
    await waitFor(() => expect(screen.getByText("Nenhum comentário ainda.")).toBeInTheDocument())
    expect(aoMudarTotal).toHaveBeenCalledWith(-1)
    expect(h.toast).toHaveBeenCalledWith({ title: "Comentário excluído" })
  })

  it("excluir com 403 avisa e mantém o comentário", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) =>
        init?.method === "DELETE"
          ? resposta(403, { error: "Sem permissão" })
          : resposta(200, { comentarios: [comentario("c1", "Fica", { pode_excluir: true })], proximo: null }),
      ),
    )
    render(<Comentarios postId={ID} total={1} aoMudarTotal={vi.fn()} />)
    await userEvent.click(await screen.findByRole("button", { name: "Excluir o comentário de @bia" }))
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Excluir" }))
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sem permissão" })))
    expect(screen.getByText("Fica")).toBeInTheDocument()
  })

  it("sem pode_excluir, não há botão de excluir", async () => {
    vi.stubGlobal("fetch", vi.fn(() => resposta(200, { comentarios: [comentario("c1", "Alheio")], proximo: null })))
    render(<Comentarios postId={ID} total={1} aoMudarTotal={vi.fn()} />)
    await screen.findByText("Alheio")
    expect(screen.queryByRole("button", { name: /Excluir o comentário/ })).not.toBeInTheDocument()
  })

  it("carregar mais segue o cursor e junta sem repetir", async () => {
    const fetch = vi.fn((url: string) =>
      url.includes("cursor=")
        ? resposta(200, { comentarios: [comentario("c2", "Segundo"), comentario("c3", "Terceiro")], proximo: null })
        : resposta(200, { comentarios: [comentario("c1", "Primeiro"), comentario("c2", "Segundo")], proximo: "abc" }),
    )
    vi.stubGlobal("fetch", fetch)
    render(<Comentarios postId={ID} total={3} aoMudarTotal={vi.fn()} />)
    await userEvent.click(await screen.findByRole("button", { name: "Carregar mais comentários" }))
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(3))
    expect(fetch.mock.calls[1][0]).toBe(`/api/social/posts/${ID}/comentarios?cursor=abc`)
    expect(screen.queryByRole("button", { name: "Carregar mais comentários" })).not.toBeInTheDocument()
  })

  it("erro ao carregar: alerta e Tentar de novo", async () => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => resposta(500))
      .mockImplementation(() => resposta(200, { comentarios: [comentario("c1", "Voltou")], proximo: null }))
    vi.stubGlobal("fetch", fetch)
    render(<Comentarios postId={ID} total={1} aoMudarTotal={vi.fn()} />)
    expect(await screen.findByText("Não foi possível carregar os comentários.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
    expect(await screen.findByText("Voltou")).toBeInTheDocument()
  })
})
