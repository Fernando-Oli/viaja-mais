import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test"
import sharp from "sharp"
import { entrar } from "./fixtures/contas"
import { zerarLimites } from "./fixtures/limite"
import { USUARIOS } from "../tests/fixtures/usuarios"

/**
 * O feed (S07-M-feed), visto pelo navegador:
 *
 * - @RF09.11 quem não segue ninguém vê as publicações de perfis públicos em
 *   "Sugestões para você", e nunca as de perfil privado;
 * - @RF09.8 depois de seguir, a publicação vai para a lista de quem segue e
 *   sai das sugestões; a do perfil privado só entra com o pedido aceito;
 * - "Ver publicação" abre o detalhe /feed/<id>.
 *
 * Papéis: o Davi (público) é quem olha o feed. A Carla (pública) e o Bruno
 * (privado) publicam. As publicações nascem por POST /api/social/posts, com
 * imagens geradas na hora pelo sharp, e saem no `afterAll`; o Davi deixa de
 * seguir os dois no começo e no fim, e a privacidade de cada um volta a ser a
 * que era.
 */

const CARLA = USUARIOS.carla
const BRUNO = USUARIOS.bruno
const DAVI = USUARIOS.davi

const LEGENDA = {
  carla: "Feed: o mirante da Carla ao entardecer.",
  bruno: "Feed: só para quem segue o Bruno.",
} as const

type Sessao = { contexto: BrowserContext; api: APIRequestContext; id: string; username: string }

const sessoes: Sessao[] = []
const criados: { autora: Sessao; id: string }[] = []
const privacidadeOriginal = new Map<Sessao, boolean>()
let carla: Sessao
let bruno: Sessao
let davi: Sessao
let postDaCarla: string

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
  const resposta = await sessao.api.patch("/api/social/perfil", { data: { is_public: publico } })
  expect(resposta.ok(), "a privacidade do perfil precisa mudar pela rota").toBeTruthy()
}

async function exigirPrivacidade(sessao: Sessao, publico: boolean) {
  privacidadeOriginal.set(sessao, (await perfilDe(sessao.api)).is_public)
  await definirPrivacidade(sessao, publico)
}

async function deixarDeSeguir(quem: Sessao, username: string) {
  const resposta = await quem.api.delete(`/api/social/perfis/${username}/seguir`)
  expect(resposta.ok(), `@${quem.username} deixar de seguir @${username}`).toBeTruthy()
}

async function seguir(quem: Sessao, username: string) {
  await zerarLimites()
  const resposta = await quem.api.post(`/api/social/perfis/${username}/seguir`)
  expect(resposta.ok(), `@${quem.username} seguir @${username}`).toBeTruthy()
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
  let cursor: string | null = null
  const sobras: string[] = []
  do {
    const sufixo: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""
    const resposta = await autora.api.get(`/api/social/perfis/${autora.username}/posts${sufixo}`)
    expect(resposta.ok()).toBeTruthy()
    const pagina = (await resposta.json()) as { posts: { id: string; descricao: string }[]; proximo: string | null }
    sobras.push(...pagina.posts.filter((p) => (Object.values(LEGENDA) as string[]).includes(p.descricao)).map((p) => p.id))
    cursor = pagina.proximo
  } while (cursor)
  for (const id of sobras) expect((await autora.api.delete(`/api/social/posts/${id}`)).ok()).toBeTruthy()
}

async function abrirFeedDoDavi(page: Page) {
  await page.context().addCookies(await davi.contexto.cookies())
  await page.goto("/feed")
  await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible()
  await expect(page.getByRole("status", { name: "Carregando o feed" })).toHaveCount(0)
}

const secaoSeguindo = (page: Page) => page.getByRole("region", { name: "Publicações de quem você segue" })
const secaoSugestoes = (page: Page) => page.getByRole("region", { name: "Sugestões para você" })
const cartao = (escopo: Page | Locator, username: string, legenda: string) =>
  escopo.getByRole("article", { name: `Publicação de @${username}` }).filter({ hasText: legenda })

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(120_000)
  const baseURL = info.project.use.baseURL!
  carla = await abrirSessao(browser, baseURL, CARLA.email)
  bruno = await abrirSessao(browser, baseURL, BRUNO.email)
  davi = await abrirSessao(browser, baseURL, DAVI.email)

  await exigirPrivacidade(carla, true)
  await exigirPrivacidade(bruno, false)
  await exigirPrivacidade(davi, true)
  await deixarDeSeguir(davi, carla.username)
  await deixarDeSeguir(davi, bruno.username)
  await apagarResiduos(carla)
  await apagarResiduos(bruno)

  await criarPost(bruno, LEGENDA.bruno, "#e03020")
  postDaCarla = await criarPost(carla, LEGENDA.carla, "#2050e0")
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  try {
    await deixarDeSeguir(davi, carla.username)
    await deixarDeSeguir(davi, bruno.username)
    for (const { autora, id } of criados.splice(0)) {
      expect([200, 404]).toContain((await autora.api.delete(`/api/social/posts/${id}`)).status())
    }
    for (const [sessao, publico] of privacidadeOriginal) await definirPrivacidade(sessao, publico)
  } finally {
    await Promise.all(sessoes.splice(0).map((sessao) => sessao.contexto.close()))
  }
})

test.describe.configure({ mode: "serial" })

test("sem seguir ninguém: a Carla nas sugestões, o Bruno (privado) em lugar nenhum", async ({ page }) => {
  await abrirFeedDoDavi(page)

  await expect(secaoSeguindo(page).getByText("Você ainda não segue ninguém com publicações")).toBeVisible()
  await expect(secaoSeguindo(page).getByRole("link", { name: "Pesquisar pessoas" })).toHaveAttribute("href", "/pesquisar")
  // A mais recente das públicas que o Davi não segue: a da Carla, criada agora.
  await expect(cartao(secaoSugestoes(page), "carla", LEGENDA.carla)).toBeVisible()
  await expect(secaoSugestoes(page).getByRole("article").first()).toContainText(LEGENDA.carla)
  await expect(page.getByText(LEGENDA.bruno)).toHaveCount(0)

  await page.screenshot({ path: `docs/pfc/evidencias/S07-M-feed-sugestoes-${projeto()}.png`, fullPage: true })
})

test("seguindo a Carla: a publicação dela sobe para quem segue e sai das sugestões", async ({ page }) => {
  await seguir(davi, carla.username)
  await abrirFeedDoDavi(page)

  const daCarla = cartao(secaoSeguindo(page), "carla", LEGENDA.carla)
  await expect(daCarla).toBeVisible()
  await expect(daCarla.getByRole("link", { name: /Carla/ })).toHaveAttribute("href", "/u/carla")
  await expect(daCarla.getByRole("img", { name: "Foto da publicação de @carla" })).toBeVisible()
  await expect(secaoSugestoes(page).getByText(LEGENDA.carla)).toHaveCount(0)
  await expect(page.getByText(LEGENDA.bruno)).toHaveCount(0)

  // Sem rolagem horizontal, no computador e no celular.
  const transborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(transborda).toBe(false)

  await page.screenshot({ path: `docs/pfc/evidencias/S07-M-feed-${projeto()}.png`, fullPage: true })
})

test("o pedido ao Bruno só abre a publicação dele depois do aceite", async ({ page }) => {
  await seguir(davi, bruno.username)
  await abrirFeedDoDavi(page)
  await expect(page.getByText(LEGENDA.bruno)).toHaveCount(0)

  const aceite = await bruno.api.post(`/api/social/solicitacoes/${davi.username}`)
  expect(aceite.ok(), "o Bruno aprova o pedido do Davi").toBeTruthy()

  await page.reload()
  await expect(cartao(secaoSeguindo(page), "bruno", LEGENDA.bruno)).toBeVisible()
  await expect(secaoSugestoes(page).getByText(LEGENDA.bruno)).toHaveCount(0)
})

test("\"Ver publicação\" abre o detalhe", async ({ page }) => {
  await abrirFeedDoDavi(page)
  await cartao(page, "carla", LEGENDA.carla).getByRole("link", { name: "Ver publicação de @carla" }).click()
  await page.waitForURL(`/feed/${postDaCarla}`)
  await expect(page.getByRole("article", { name: "Publicação de @carla" })).toContainText(LEGENDA.carla)
})
