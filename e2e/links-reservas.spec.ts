import { expect } from "@playwright/test"
import { test } from "./fixtures/contas"

/**
 * Voos, hotéis e restaurantes por link para os sites das empresas
 * (S14-F-links-reservas). A Avori não vende nem consulta preço: o painel monta
 * a busca de cada empresa. Os links não são clicados, para a suíte não sair
 * para a internet; confere-se o endereço, a nova aba e o `rel`.
 *
 * @RF07.8 abrir a busca de voos e hotéis nos sites das empresas
 * @RF08.7 abrir recomendações de restaurantes do destino
 */

const evidencia = (nome: string) => `docs/pfc/evidencias/S14-F-links-reservas-${nome}-${test.info().project.name}.png`

test("Reservas: voos, hotéis e restaurantes levam à busca preenchida de cada empresa", async ({ dona }) => {
  const { page } = dona
  await page.goto("/dashboard/bookings")

  const painel = page.getByRole("region", { name: "Planejar voos, hotéis e restaurantes" })
  await expect(painel).toBeVisible()
  // A promessa antiga ("reserve sem sair da Avori") era falsa: o painel diz onde a compra acontece.
  await expect(painel).not.toContainText("reserve sem sair da Avori")
  await expect(painel).toContainText("A compra é lá")

  // --- Voos ---
  await painel.getByLabel("De", { exact: true }).fill("São Paulo (GRU)")
  await painel.getByLabel("Para", { exact: true }).fill("Lisboa (LIS)")
  await painel.getByLabel("Ida", { exact: true }).fill("2026-12-20")
  await painel.getByLabel("Volta (opcional)").fill("2026-12-27")
  await painel.getByLabel("Passageiros").fill("2")

  const voos = painel.getByRole("region", { name: "Onde ver os preços" })
  const links = voos.getByRole("link")
  await expect(links).toHaveCount(5)
  for (const [nome, trecho] of [
    ["Google Flights", "flights"],
    ["Skyscanner", "skyscanner.com.br/transporte/passagens-aereas/gru/lis/261220/261227"],
    ["Decolar", "decolar.com/shop/flights/results/roundtrip/GRU/LIS/2026-12-20/2026-12-27/2/0/0"],
    ["Azul", "voeazul.com.br"],
    ["LATAM", "latamairlines.com"],
  ] as const) {
    const link = voos.getByRole("link", { name: new RegExp(`^${nome},`) })
    await expect(link).toHaveAttribute("href", new RegExp(trecho.replace(/[.]/g, "\\.")))
    await expect(link).toHaveAttribute("target", "_blank")
    await expect(link).toHaveAttribute("rel", /noopener/)
    await expect(link).toHaveAttribute("rel", /noreferrer/)
    await expect(link).toHaveAccessibleName(/abre em nova aba/)
  }
  await page.screenshot({ path: evidencia("voos"), fullPage: true })

  // Volta antes da ida: os links somem e a mensagem explica.
  await painel.getByLabel("Volta (opcional)").fill("2026-12-10")
  await expect(links).toHaveCount(0)
  await expect(voos.getByRole("status")).toHaveText("A volta não pode ser antes da ida.")
  await painel.getByLabel("Volta (opcional)").fill("2026-12-27")
  await expect(links).toHaveCount(5)

  // Cidade fora da lista de aeroportos: só o Google Flights, com a dica.
  await painel.getByLabel("Para", { exact: true }).fill("Cidade Inexistente")
  await expect(links).toHaveCount(1)
  await expect(voos).toContainText("Escolha o aeroporto na lista")

  // --- Hotéis ---
  await painel.getByRole("tab", { name: "Hotéis" }).click()
  await painel.getByLabel("Destino").fill("Lisboa")
  await painel.getByLabel("Entrada").fill("2026-12-20")
  await painel.getByLabel("Saída").fill("2026-12-27")
  await painel.getByLabel("Hóspedes").fill("2")
  await painel.getByLabel("Quartos").fill("1")
  const hoteis = painel.getByRole("region", { name: "Onde ver os preços" })
  await expect(hoteis.getByRole("link")).toHaveCount(3)
  await expect(hoteis.getByRole("link", { name: /^Booking\.com,/ })).toHaveAttribute("href", /checkin=2026-12-20&checkout=2026-12-27/)
  await expect(hoteis.getByRole("link", { name: /^Airbnb,/ })).toHaveAttribute("href", /airbnb\.com\.br\/s\/Lisboa\/homes/)
  await expect(hoteis.getByRole("link", { name: /^Expedia,/ })).toHaveAttribute("href", /startDate=2026-12-20/)
  await page.screenshot({ path: evidencia("hoteis"), fullPage: true })

  await painel.getByLabel("Saída").fill("2026-12-20")
  await expect(hoteis.getByRole("link")).toHaveCount(0)
  await expect(hoteis.getByRole("status")).toHaveText("A saída precisa ser depois da entrada.")

  // --- Restaurantes ---
  await painel.getByRole("tab", { name: "Restaurantes" }).click()
  await painel.getByLabel("Destino").fill("Lisboa")
  await painel.getByLabel("Tipo de restaurante").selectOption({ label: "Frutos do mar" })
  const restaurantes = painel.getByRole("region", { name: "Onde ver os restaurantes" })
  await expect(restaurantes.getByRole("link")).toHaveCount(3)
  await expect(restaurantes.getByRole("link", { name: /^Google Maps,/ })).toHaveAttribute(
    "href",
    /google\.com\/maps\/search\/\?api=1&query=restaurantes\+de\+frutos\+do\+mar\+em\+Lisboa/,
  )
  await expect(restaurantes.getByRole("link", { name: /^TripAdvisor,/ })).toHaveAttribute("href", /tripadvisor\.com\.br\/Search/)
  await page.screenshot({ path: evidencia("restaurantes"), fullPage: true })
})

test("a aba Reservas da viagem leva ao painel com o destino e as datas da viagem", async ({ dona }) => {
  const { page } = dona
  const viagem = await page.request.post("/api/trips", {
    data: {
      title: `Viagem para os links ${Date.now()}`,
      destination: "Recife",
      start_date: "2026-12-20",
      end_date: "2026-12-27",
      currency: "BRL",
      status: "planning",
    },
  })
  expect(viagem.ok()).toBeTruthy()
  const tripId: string = (await viagem.json()).data[0].id

  await page.goto(`/dashboard/trips/${tripId}?aba=reservas`)
  await page.getByRole("link", { name: "Buscar voos e hotéis" }).click()
  await page.waitForURL(/\/dashboard\/bookings\?/)

  const painel = page.getByRole("region", { name: "Planejar voos, hotéis e restaurantes" })
  await expect(painel.getByLabel("Para", { exact: true })).toHaveValue("Recife")
  await expect(painel.getByLabel("Ida", { exact: true })).toHaveValue("2026-12-20")
  await expect(painel.getByLabel("Volta (opcional)")).toHaveValue("2026-12-27")

  // A origem é da pessoa: ela informa e os links aparecem (Recife vira REC).
  await painel.getByLabel("De", { exact: true }).fill("Brasília (BSB)")
  const voos = painel.getByRole("region", { name: "Onde ver os preços" })
  await expect(voos.getByRole("link")).toHaveCount(5)
  await expect(voos.getByRole("link", { name: /^LATAM,/ })).toHaveAttribute("href", /origin=BSB&destination=REC/)

  // Datas e destino que não valem na URL são ignorados, sem quebrar a tela.
  await page.goto("/dashboard/bookings?destino=Lisboa&ida=amanha&volta=2026-02-30")
  await expect(painel.getByLabel("Para", { exact: true })).toHaveValue("Lisboa")
  await expect(painel.getByLabel("Ida", { exact: true })).toHaveValue("")
  await expect(painel.getByLabel("Volta (opcional)")).toHaveValue("")
})
