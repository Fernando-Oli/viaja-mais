import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test"
import sharp from "sharp"
import { entrar } from "./fixtures/contas"
import { zerarLimites } from "./fixtures/limite"
import { USUARIOS } from "../tests/fixtures/usuarios"

/**
 * Curtir e comentar (S08-M-curtir-comentar), vistos pelo navegador:
 *
 * - @RF10.1 @RF10.2 o coração do cartão do feed liga e desliga, e o total
 *   sobrevive ao recarregar;
 * - @RF10.3 o balão leva ao detalhe na seção "Comentários"; o comentário novo
 *   entra no topo e o total sobe;
 * - @RF10.4 quem escreveu exclui o próprio comentário; a autora da publicação
 *   exclui o de outra pessoa (RNE-024); quem não vê a publicação não curte.
 *
 * Papéis: o Davi (público) curte e comenta; a Carla (pública) é a autora; o
 * Bruno (privado, que o Davi não segue) tem uma publicação que o Davi não vê.
 * As publicações nascem por POST /api/social/posts e saem no `afterAll`; o
 * Davi segue a Carla só durante o spec, e a privacidade de cada um volta a ser
 * a que era.
 */

const CARLA = USUARIOS.carla
const BRUNO = USUARIOS.bruno
const DAVI = USUARIOS.davi

const LEGENDA = {
  carla: "Interações: o pôr do sol da Carla.",
  bruno: "Interações: a publicação fechada do Bruno.",
} as const
const COMENTARIO = { davi: "Que vista, Carla!", outro: "Volto lá em janeiro." } as const

type Sessao = { contexto: BrowserContext; api: APIRequestContext; id: string; username: string }

const sessoes: Sessao[] = []
const criados: { autora: Sessao; id: string }[] = []
const privacidadeOriginal = new Map<Sessao, boolean>()
let carla: Sessao
let bruno: Sessao
let davi: Sessao
let postDaCarla: string
let postDoBruno: string

const projeto = () => test.info().project.name

async function perfilDe(api: APIRequestContext) {
  const resposta = await api.get("/api/social/perfil")
  expect(resposta.ok()).toBeTruthy()
  return (await resposta.json()).perfil as { id: string; username: string; is_public: boolean }
}

async function abrirSessao(browser: Browser, baseURL: string, email: string): Promise<Sessao> {
  const contexto = await browser.newContext({ baseURL, locale: "pt-BR", timezoneId: "America/Sao_Paulo" })
  const pagina = await contexto.newPage()
  await entrar(pagina, email)
  const perfil = await perfilDe(pagina.request)
  const sessao = { contexto, api: pagina.request, id: perfil.id, username: perfil.username }
  sessoes.push(sessao)
  return sessao
}

async function definirPrivacidade(sessao: Sessao, publico: boolean) {
  expect((await sessao.api.patch("/api/social/perfil", { data: { is_public: publico } })).ok()).toBeTruthy()
}

async function exigirPrivacidade(sessao: Sessao, publico: boolean) {
  privacidadeOriginal.set(sessao, (await perfilDe(sessao.api)).is_public)
  await definirPrivacidade(sessao, publico)
}

async function criarPost(autora: Sessao, legenda: string, cor: string) {
  await zerarLimites()
  const png = await sharp({ create: { width: 400, height: 400, channels: 3, background: cor } }).png().toBuffer()
  const form = new FormData()
  form.append("fotos", new File([new Uint8Array(png)], "foto.png", { type: "image/png" }))
  form.append("legenda", legenda)
  const resposta = await autora.api.post("/api/social/posts", { multipart: form })
  expect(resposta.status(), `criar o post "${legenda}"`).toBe(201)
  const id = (await resposta.json()).post.id as string
  criados.push({ autora, id })
  return id
}

/** Apaga as publicações de `autora` com as legendas deste spec que sobraram de outra execução. */
async function apagarResiduos(autora: Sessao) {
  const resposta = await autora.api.get(`/api/social/perfis/${autora.username}/posts`)
  expect(resposta.ok()).toBeTruthy()
  const { posts } = (await resposta.json()) as { posts: { id: string; descricao: string }[] }
  for (const post of posts.filter((p) => (Object.values(LEGENDA) as string[]).includes(p.descricao))) {
    expect((await autora.api.delete(`/api/social/posts/${post.id}`)).ok()).toBeTruthy()
  }
}

async function usar(page: Page, sessao: Sessao) {
  await page.context().clearCookies()
  await page.context().addCookies(await sessao.contexto.cookies())
}

const cartaoDaCarla = (page: Page) =>
  page.getByRole("article", { name: "Publicação de @carla" }).filter({ hasText: LEGENDA.carla })
/** Clica no coração e espera a rota responder: com o pedido no ar, outro clique é ignorado. */
async function alternarCurtida(page: Page, nome: string) {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith(`/api/social/posts/${postDaCarla}/curtida`)),
    cartaoDaCarla(page).getByRole("button", { name: nome }).click(),
  ])
}

const secaoComentarios = (page: Page) => page.getByRole("region", { name: /^Comentários \(\d+\)$/ })

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(120_000)
  const baseURL = info.project.use.baseURL!
  carla = await abrirSessao(browser, baseURL, CARLA.email)
  bruno = await abrirSessao(browser, baseURL, BRUNO.email)
  davi = await abrirSessao(browser, baseURL, DAVI.email)

  await exigirPrivacidade(carla, true)
  await exigirPrivacidade(bruno, false)
  await exigirPrivacidade(davi, true)
  await davi.api.delete(`/api/social/perfis/${bruno.username}/seguir`)
  await apagarResiduos(carla)
  await apagarResiduos(bruno)

  postDoBruno = await criarPost(bruno, LEGENDA.bruno, "#e03020")
  postDaCarla = await criarPost(carla, LEGENDA.carla, "#20a040")
  await zerarLimites()
  expect((await davi.api.post(`/api/social/perfis/${carla.username}/seguir`)).ok()).toBeTruthy()
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  try {
    await davi.api.delete(`/api/social/perfis/${carla.username}/seguir`)
    for (const { autora, id } of criados.splice(0)) {
      expect([200, 404]).toContain((await autora.api.delete(`/api/social/posts/${id}`)).status())
    }
    for (const [sessao, publico] of privacidadeOriginal) await definirPrivacidade(sessao, publico)
  } finally {
    await Promise.all(sessoes.splice(0).map((sessao) => sessao.contexto.close()))
  }
})

test.describe.configure({ mode: "serial" })

test("o coração do feed curte e descurte, e o total sobrevive ao recarregar", async ({ page }) => {
  await usar(page, davi)
  await page.goto("/feed")
  const cartao = cartaoDaCarla(page)
  await expect(cartao).toBeVisible()

  await alternarCurtida(page, "Curtir, 0 curtidas")
  await expect(cartao.getByRole("button", { name: "Curtir, 1 curtida" })).toHaveAttribute("aria-pressed", "true")
  await expect(cartao.getByRole("link", { name: "Ver 0 comentários" })).toHaveAttribute(
    "href",
    `/feed/${postDaCarla}#comentarios`,
  )

  await page.reload()
  await expect(cartaoDaCarla(page).getByRole("button", { name: "Curtir, 1 curtida" })).toHaveAttribute("aria-pressed", "true")
  await page.screenshot({ path: `docs/pfc/evidencias/S08-M-curtir-comentar-feed-${projeto()}.png`, fullPage: true })

  await alternarCurtida(page, "Curtir, 1 curtida")
  await expect(cartaoDaCarla(page).getByRole("button", { name: "Curtir, 0 curtidas" })).toHaveAttribute("aria-pressed", "false")
  // Deixa a curtida para a captura do detalhe.
  await alternarCurtida(page, "Curtir, 0 curtidas")
  await expect(cartaoDaCarla(page).getByRole("button", { name: "Curtir, 1 curtida" })).toBeVisible()
})

test("o balão leva aos comentários; o novo entra no topo e o total sobe", async ({ page }) => {
  await usar(page, davi)
  await page.goto("/feed")
  await cartaoDaCarla(page).getByRole("link", { name: "Ver 0 comentários" }).click()
  await page.waitForURL(`/feed/${postDaCarla}#comentarios`)

  const secao = secaoComentarios(page)
  await expect(secao.getByText("Nenhum comentário ainda.")).toBeVisible()
  const publicar = secao.getByRole("button", { name: "Publicar" })
  await expect(publicar).toBeDisabled()
  await secao.getByLabel("Escreva um comentário").fill("   ")
  await expect(publicar).toBeDisabled()

  const itens = secao.getByRole("list", { name: "Comentários" }).getByRole("listitem")
  await secao.getByLabel("Escreva um comentário").fill(COMENTARIO.outro)
  await publicar.click()
  await expect(itens).toHaveCount(1)
  await expect(secao.getByLabel("Escreva um comentário")).toHaveValue("")
  await secao.getByLabel("Escreva um comentário").fill(COMENTARIO.davi)
  await publicar.click()

  await expect(itens).toHaveCount(2)
  await expect(itens.first()).toContainText(COMENTARIO.davi)
  await expect(page.getByRole("heading", { name: "Comentários (2)" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Ver 2 comentários" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Curtir, 1 curtida" })).toHaveAttribute("aria-pressed", "true")

  const transborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(transborda).toBe(false)
  // A captura da página inteira com a página rolada até #comentarios desenha a barra fixa no meio.
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `docs/pfc/evidencias/S08-M-curtir-comentar-detalhe-${projeto()}.png`, fullPage: true })
})

test("quem escreveu exclui o próprio comentário, com confirmação", async ({ page }) => {
  await usar(page, davi)
  await page.goto(`/feed/${postDaCarla}#comentarios`)
  const secao = secaoComentarios(page)
  const doOutro = secao.getByRole("listitem").filter({ hasText: COMENTARIO.outro })
  await doOutro.getByRole("button", { name: "Excluir o comentário de @davi" }).click()
  const dialogo = page.getByRole("alertdialog")
  await expect(dialogo).toContainText("Excluir este comentário?")
  await dialogo.getByRole("button", { name: "Excluir" }).click()
  await expect(secao.getByText(COMENTARIO.outro)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Comentários (1)" })).toBeVisible()
})

test("a autora da publicação exclui o comentário de outra pessoa (RNE-024)", async ({ page }) => {
  await usar(page, carla)
  await page.goto(`/feed/${postDaCarla}#comentarios`)
  const secao = secaoComentarios(page)
  const doDavi = secao.getByRole("listitem").filter({ hasText: COMENTARIO.davi })
  await expect(doDavi).toBeVisible()
  await doDavi.getByRole("button", { name: "Excluir o comentário de @davi" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Excluir" }).click()
  await expect(secao.getByText("Nenhum comentário ainda.")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Comentários (0)" })).toBeVisible()
})

test("quem não vê a publicação não curte nem comenta", async ({ page }) => {
  await usar(page, davi)
  await page.goto(`/feed/${postDoBruno}`)
  await expect(page.getByRole("heading", { name: "Esta publicação não está disponível" })).toBeVisible()
  expect((await davi.api.post(`/api/social/posts/${postDoBruno}/curtida`)).status()).toBe(404)
  expect(
    (await davi.api.post(`/api/social/posts/${postDoBruno}/comentarios`, { data: { texto: "entrando de penetra" } })).status(),
  ).toBe(404)
  expect((await davi.api.get(`/api/social/posts/${postDoBruno}/comentarios`)).status()).toBe(404)
})
