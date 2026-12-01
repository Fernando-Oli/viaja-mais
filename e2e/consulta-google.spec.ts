import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"
import { test } from "./fixtures/contas"

/**
 * Restaurantes do Google dentro do painel de Reservas (S14-F-consulta-google).
 *
 * Nada sai para o Google: o Maps JavaScript é trocado por um dublê que guarda
 * cada busca em `window.__buscasPlaces` e responde com dois restaurantes.
 * Assim o teste confere o que seria cobrado (quantas buscas e com quais campos)
 * sem gastar cota.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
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
