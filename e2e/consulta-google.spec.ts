import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"
import { test } from "./fixtures/contas"

/**
 * Restaurantes do Google e preços de voos e hotéis dentro do painel de Reservas
 * (S14-F-consulta-google). Nada sai para o Google nem para a SerpApi:
 *
 * - o Maps JavaScript é trocado por um dublê que guarda cada busca em
 *   `window.__buscasPlaces` e responde com restaurantes fixos, então o teste
 *   confere o que seria cobrado (quantas buscas e com quais campos);
 * - nos preços, um teste usa a rota de verdade sem `SERPAPI_API_KEY` (o
 *   caminho 503 do CI) e outro responde `/api/reservas/precos` pelo teste.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

const evidencia = (nome: string) => `docs/pfc/evidencias/S14-F-consulta-google-${nome}-${test.info().project.name}.png`

const DUBLE_DO_MAPS = `
  window.__buscasPlaces = [];
  const Place = {
    searchByText: async (pedido) => {
      window.__buscasPlaces.push(pedido);
      return {
        places: [
          {
            id: "ChIJ-ramiro",
            displayName: "Cervejaria Ramiro",
            formattedAddress: "Av. Almirante Reis 1, 1150-007 Lisboa, Portugal",
            rating: 4.6,
            userRatingCount: 41230,
            priceLevel: "MODERATE",
            googleMapsURI: "https://maps.google.com/?cid=1",
            businessStatus: "OPERATIONAL",
          },
          {
            id: "ChIJ-fechado",
            displayName: "Marisqueira Fechada",
            businessStatus: "CLOSED_PERMANENTLY",
          },
          {
            id: "ChIJ-sea-me",
            displayName: "Sea Me",
            formattedAddress: "R. do Loreto 21, 1200-241 Lisboa, Portugal",
            rating: 4.4,
            userRatingCount: 8120,
            priceLevel: "EXPENSIVE",
            googleMapsURI: "https://maps.google.com/?cid=2",
            businessStatus: "OPERATIONAL",
          },
        ],
      };
    },
  };
  window.google = { maps: { importLibrary: async () => ({ Place }) } };
`

async function trocarMapsPorDuble(page: Page) {
  await page.route("https://maps.googleapis.com/maps/api/js**", (rota) =>
    rota.fulfill({ contentType: "application/javascript", body: DUBLE_DO_MAPS }),
  )
}

const buscasNoGoogle = (page: Page) => page.evaluate(() => (window as unknown as { __buscasPlaces?: unknown[] }).__buscasPlaces ?? [])

test("Restaurantes: a lista do Google só é consultada no clique e mostra nota, preço e atribuição", async ({ dona }) => {
  const { page } = dona
  await trocarMapsPorDuble(page)
  await page.goto("/dashboard/bookings")

  const painel = page.getByRole("region", { name: "Planejar voos, hotéis e restaurantes" })
  await painel.getByRole("tab", { name: "Restaurantes" }).click()
  await painel.getByLabel("Destino").fill("Lisboa")
  await painel.getByLabel("Tipo de restaurante").selectOption({ label: "Frutos do mar" })

  const google = painel.getByRole("region", { name: "Restaurantes no Google" })
  await expect(google).toBeVisible()
  // Digitar e escolher o tipo não carrega o Maps nem gasta busca.
  expect(await buscasNoGoogle(page)).toEqual([])

  await google.getByRole("button", { name: "Ver restaurantes no Google" }).click()
  const itens = google.getByRole("listitem")
  await expect(itens).toHaveCount(2)
  await expect(itens.nth(0)).toContainText("Cervejaria Ramiro")
  await expect(itens.nth(0)).toContainText("4,6")
  await expect(itens.nth(0)).toContainText("41.230 avaliações")
  await expect(itens.nth(0)).toContainText("$$")
  await expect(itens.nth(1)).toContainText("Sea Me")
  // O restaurante fechado de vez não aparece.
  await expect(google).not.toContainText("Marisqueira Fechada")

  const link = itens.nth(0).getByRole("link", { name: /Cervejaria Ramiro/ })
  await expect(link).toHaveAttribute("href", "https://maps.google.com/?cid=1")
  await expect(link).toHaveAttribute("target", "_blank")
  await expect(link).toHaveAttribute("rel", "noopener noreferrer")
  await expect(google.getByText("Google Maps", { exact: true })).toHaveAttribute("translate", "no")

  // Uma busca, com os oito campos combinados e nada além deles.
  const buscas = (await buscasNoGoogle(page)) as Array<{ textQuery: string; fields: string[]; maxResultCount: number }>
  expect(buscas).toHaveLength(1)
  expect(buscas[0].textQuery).toBe("restaurantes de frutos do mar em Lisboa")
  expect([...buscas[0].fields].sort()).toEqual(
    ["businessStatus", "displayName", "formattedAddress", "googleMapsURI", "id", "priceLevel", "rating", "userRatingCount"].sort(),
  )
  expect(buscas[0].maxResultCount).toBe(8)

  // A lista passa no axe (WCAG 2.1 A e AA), inclusive o contraste da atribuição.
  const axe = await new AxeBuilder({ page })
    .include('[aria-label="Restaurantes no Google"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([])

  await page.screenshot({ path: evidencia("restaurantes"), fullPage: true })

  // Trocar o tipo esconde a lista e volta o botão; voltar ao tipo anterior
  // mostra a lista que já veio, sem nova busca paga.
  await painel.getByLabel("Tipo de restaurante").selectOption({ label: "Vegetariano" })
  await expect(itens).toHaveCount(0)
  await expect(google.getByRole("button", { name: "Ver restaurantes no Google" })).toBeVisible()
  await painel.getByLabel("Tipo de restaurante").selectOption({ label: "Frutos do mar" })
  await expect(itens).toHaveCount(2)
  expect(await buscasNoGoogle(page)).toHaveLength(1)

  // Os links de RF08.7 continuam embaixo.
  await expect(painel.getByRole("region", { name: "Onde ver os restaurantes" }).getByRole("link")).toHaveCount(3)
})

test("Restaurantes: se o Google falha, a tela avisa e os links continuam", async ({ dona }) => {
  const { page } = dona
  await page.route("https://maps.googleapis.com/maps/api/js**", (rota) => rota.abort())
  await page.goto("/dashboard/bookings")

  const painel = page.getByRole("region", { name: "Planejar voos, hotéis e restaurantes" })
  await painel.getByRole("tab", { name: "Restaurantes" }).click()
  await painel.getByLabel("Destino").fill("Lisboa")

  const google = painel.getByRole("region", { name: "Restaurantes no Google" })
  await google.getByRole("button", { name: "Ver restaurantes no Google" }).click()
  await expect(google.getByRole("status")).toHaveText("Não foi possível consultar o Google agora.")
  await expect(google.getByRole("button", { name: "Tentar de novo" })).toBeVisible()
  await expect(painel.getByRole("region", { name: "Onde ver os restaurantes" }).getByRole("link")).toHaveCount(3)
})

// --- Preços de voos e hotéis (RF07.9) ---------------------------------------

const voo = (id: string, companhia: string, saida: string, chegada: string, paradas: number, preco: string) => ({
  id,
  companhia,
  logo: null,
  origem: "GRU",
  destino: "LIS",
  saida,
  chegada,
  diasDepois: 1,
  duracao: paradas ? "13 h 10 min" : "9 h 40 min",
  paradas,
  escalas: paradas ? ["MAD"] : [],
  preco,
  valor: Number(preco.replace(/\D/g, "")),
})

const PRECOS_DE_VOOS = {
  voos: {
    opcoes: [voo("a", "TAP Air Portugal", "22:10", "11:50", 0, "R$ 4.321"), voo("b", "Iberia", "16:05", "08:15", 1, "R$ 3.590")],
    nivel: "abaixo do normal",
    faixaTipica: ["R$ 3.900", "R$ 5.600"],
  },
}

const PRECOS_DE_HOTEIS = {
  hoteis: [
    {
      id: "prop-1",
      nome: "Hotel Avenida Palace",
      nota: "4,6",
      avaliacoes: "3.021 avaliações",
      estrelas: 5,
      diaria: "R$ 1.250",
      total: "R$ 8.750",
      imagem: null,
      url: "https://www.hotelavenidapalace.pt/",
    },
    {
      id: "prop-2",
      nome: "Apartamento na Alfama",
      nota: "4,2",
      avaliacoes: "1 avaliação",
      estrelas: null,
      diaria: "R$ 410",
      total: "R$ 2.870",
      imagem: null,
      url: "https://www.google.com/search?q=Apartamento+na+Alfama+Lisboa&hl=pt-BR",
    },
  ],
}

async function preencherVoo(page: Page) {
  const painel = page.getByRole("region", { name: "Planejar voos, hotéis e restaurantes" })
  await painel.getByLabel("De", { exact: true }).fill("São Paulo (GRU)")
  await painel.getByLabel("Para", { exact: true }).fill("Lisboa (LIS)")
  await painel.getByLabel("Ida", { exact: true }).fill("2027-03-10")
  await painel.getByLabel("Volta (opcional)").fill("2027-03-20")
  await painel.getByLabel("Passageiros").fill("2")
  return painel
}

test("Voos e hotéis: preços do Google no painel, só no clique, com os links logo abaixo", async ({ dona }) => {
  const { page } = dona
  const pedidos: unknown[] = []
  await page.route("**/api/reservas/precos", async (rota) => {
    const corpo = rota.request().postDataJSON() as { tipo: string }
    pedidos.push(corpo)
    await rota.fulfill({ json: corpo.tipo === "voos" ? PRECOS_DE_VOOS : PRECOS_DE_HOTEIS })
  })
  await page.goto("/dashboard/bookings")
  const painel = await preencherVoo(page)

  const voos = painel.getByRole("region", { name: "Preços no Google Flights" })
  await expect(voos).toContainText("Total para 2 adultos, ida e volta, com taxas")
  expect(pedidos).toEqual([])

  await voos.getByRole("button", { name: "Ver preços" }).click()
  const opcoes = voos.getByRole("listitem")
  await expect(opcoes).toHaveCount(2)
  await expect(opcoes.nth(0)).toContainText("22:10 GRU → 11:50+1 LIS")
  await expect(opcoes.nth(0)).toContainText("R$ 4.321")
  await expect(opcoes.nth(1)).toContainText("1 parada (MAD)")
  await expect(voos).toContainText("o Google considera típico de R$ 3.900 a R$ 5.600")
  await expect(voos.getByRole("link", { name: /comprar no Google Flights/ })).toHaveAttribute("href", /google\.com\/travel\/flights/)
  expect(pedidos).toEqual([{ tipo: "voos", origem: "GRU", destino: "LIS", ida: "2027-03-10", volta: "2027-03-20", adultos: 2 }])
  await expect(painel.getByRole("region", { name: "Onde ver os preços" }).getByRole("link")).toHaveCount(5)

  const axe = await new AxeBuilder({ page })
    .include('[aria-label="Preços no Google Flights"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([])
  await page.screenshot({ path: evidencia("voos"), fullPage: true })

  // Cidade sem sigla: a SerpApi não aceita, então não há botão de preços.
  await painel.getByLabel("Para", { exact: true }).fill("Cidade Inexistente")
  await expect(voos).toHaveCount(0)

  // --- Hotéis ---
  await painel.getByRole("tab", { name: "Hotéis" }).click()
  await painel.getByLabel("Destino").fill("Lisboa")
  await painel.getByLabel("Entrada").fill("2027-03-10")
  await painel.getByLabel("Saída").fill("2027-03-17")
  await painel.getByLabel("Hóspedes").fill("2")
  const hoteis = painel.getByRole("region", { name: "Preços no Google Hotels" })
  await expect(hoteis).toContainText("Para 2 hóspedes e 7 noites")
  await hoteis.getByRole("button", { name: "Ver preços" }).click()
  const itens = hoteis.getByRole("listitem")
  await expect(itens).toHaveCount(2)
  await expect(itens.nth(0)).toContainText("5 estrelas")
  await expect(itens.nth(0)).toContainText("R$ 1.250 por noite")
  await expect(itens.nth(0)).toContainText("R$ 8.750 no total")
  await expect(hoteis.getByRole("link", { name: /Hotel Avenida Palace/ })).toHaveAttribute("target", "_blank")
  expect(pedidos.at(-1)).toEqual({ tipo: "hoteis", destino: "Lisboa", entrada: "2027-03-10", saida: "2027-03-17", adultos: 2 })
  await page.screenshot({ path: evidencia("hoteis"), fullPage: true })
})

test("Voos: sem a chave da SerpApi, a rota de verdade responde 503 e o painel segue com os links", async ({ dona }) => {
  // Com a chave no .env.local, este teste gastaria uma busca real.
  test.skip(Boolean(process.env.SERPAPI_API_KEY), "SERPAPI_API_KEY configurada: o caminho sem chave não se aplica")
  const { page } = dona
  await page.goto("/dashboard/bookings")
  const painel = await preencherVoo(page)

  const voos = painel.getByRole("region", { name: "Preços no Google Flights" })
  const resposta = page.waitForResponse((r) => r.url().endsWith("/api/reservas/precos"))
  await voos.getByRole("button", { name: "Ver preços" }).click()
  expect((await resposta).status()).toBe(503)
  await expect(voos.getByRole("status")).toContainText("A consulta de preços não está disponível agora")
  await expect(voos.getByRole("button", { name: "Tentar de novo" })).toBeVisible()
  await expect(painel.getByRole("region", { name: "Onde ver os preços" }).getByRole("link")).toHaveCount(5)
})
