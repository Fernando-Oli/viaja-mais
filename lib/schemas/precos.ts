import { z } from "zod"
import { dataValida } from "@/lib/reservas/links"

/**
 * Contrato de entrada de `POST /api/reservas/precos` (S14-F-consulta-google).
 *
 * Cada campo daqui vira parâmetro de uma busca paga na SerpApi, então tudo é
 * fechado: sigla de aeroporto só com três letras maiúsculas (a SerpApi não
 * aceita nome de cidade), data só no formato AAAA-MM-DD que existe e não
 * passou, e de 1 a 9 pessoas. `.strict()` recusa campo a mais, inclusive uma
 * tentativa de mandar `api_key` no corpo.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

/** Estadia mais longa que a busca aceita; o Google Hotels também para em 30 noites. */
export const NOITES_MAXIMAS = 30

/** "Hoje" no fuso da Avori: perto da meia-noite, o UTC já estaria no dia seguinte. */
export function hojeEmSaoPaulo(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora)
}

const sigla = z.string().regex(/^[A-Z]{3}$/, "use a sigla do aeroporto, com três letras")
const data = z.string().refine(dataValida, "use uma data no formato AAAA-MM-DD")
const pessoas = z.number().int().min(1).max(9)

const voos = z
  .object({
    tipo: z.literal("voos"),
    origem: sigla,
    destino: sigla,
    ida: data,
    volta: data.optional(),
    adultos: pessoas,
  })
  .strict()

const hoteis = z
  .object({
    tipo: z.literal("hoteis"),
    destino: z.string().trim().min(1, "informe o destino").max(100),
    entrada: data,
    saida: data,
    adultos: pessoas,
  })
  .strict()

const noites = (entrada: string, saida: string) => (Date.parse(`${saida}T00:00:00Z`) - Date.parse(`${entrada}T00:00:00Z`)) / 86_400_000

export const consultaDePrecoSchema = z.discriminatedUnion("tipo", [voos, hoteis]).superRefine((c, ctx) => {
  // As datas já passaram pelo formato; aqui só a ordem entre elas.
  if (!dataValida(c.tipo === "voos" ? c.ida : c.entrada)) return
  const hoje = hojeEmSaoPaulo()
  if (c.tipo === "voos") {
    if (c.origem === c.destino) ctx.addIssue({ code: "custom", path: ["destino"], message: "a origem e o destino são o mesmo aeroporto" })
    if (c.ida < hoje) ctx.addIssue({ code: "custom", path: ["ida"], message: "a ida já passou" })
    if (c.volta && dataValida(c.volta) && c.volta < c.ida) {
      ctx.addIssue({ code: "custom", path: ["volta"], message: "a volta não pode ser antes da ida" })
    }
    return
  }
  if (c.entrada < hoje) ctx.addIssue({ code: "custom", path: ["entrada"], message: "a entrada já passou" })
  if (dataValida(c.saida)) {
    const n = noites(c.entrada, c.saida)
    if (n < 1) ctx.addIssue({ code: "custom", path: ["saida"], message: "a saída precisa ser depois da entrada" })
    else if (n > NOITES_MAXIMAS) ctx.addIssue({ code: "custom", path: ["saida"], message: `a estadia pode ter até ${NOITES_MAXIMAS} noites` })
  }
})

export type ConsultaDePreco = z.infer<typeof consultaDePrecoSchema>
export type ConsultaDeVoo = Extract<ConsultaDePreco, { tipo: "voos" }>
export type ConsultaDeHotel = Extract<ConsultaDePreco, { tipo: "hoteis" }>
