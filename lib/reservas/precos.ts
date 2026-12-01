import { z } from "zod"
import { formatarAvaliacoes, formatarNota } from "@/lib/lugares/google"
import type { ConsultaDeHotel, ConsultaDeVoo } from "@/lib/schemas/precos"

/**
 * Preços de voos e hotéis pela SerpApi, que devolve em JSON o que o Google
 * Flights e o Google Hotels mostram (S14-F-consulta-google). **Provisório:** o
 * Google não tem API de voos nem de hotéis para desenvolvedor, e a SerpApi
 * obtém os dados raspando a página dele. Se a consulta cair, os links de
 * `links.ts` continuam no painel.
 *
 * Funções puras, sem I/O:
 * - montam os parâmetros da busca, campo a campo, a partir da consulta já
 *   validada pelo zod;
 * - leem a resposta sem confiar nela. Item com campo faltando ou de tipo
 *   errado é descartado sem derrubar os outros; logo e imagem só entram com
 *   `https://`.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

export const MAXIMO_DE_OPCOES = 6

const COMUNS = { currency: "BRL", hl: "pt-br", gl: "br" } as const

export function parametrosDeVoos(c: ConsultaDeVoo): Record<string, string> {
  return {
    engine: "google_flights",
    departure_id: c.origem,
    arrival_id: c.destino,
    outbound_date: c.ida,
    ...(c.volta ? { return_date: c.volta, type: "1" } : { type: "2" }),
    adults: String(c.adultos),
    ...COMUNS,
  }
}

export function parametrosDeHoteis(c: ConsultaDeHotel): Record<string, string> {
  return {
    engine: "google_hotels",
    q: c.destino,
    check_in_date: c.entrada,
    check_out_date: c.saida,
    adults: String(c.adultos),
    ...COMUNS,
  }
}

// --- Formatação -------------------------------------------------------------

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

/** "R$ 3.450", sem centavos: o preço do Google já é arredondado. */
export const formatarReais = (valor: number) => reais.format(Math.round(valor)).replace(/ /g, " ")

/** 820 → "13 h 40 min"; 540 → "9 h"; 45 → "45 min". */
export function formatarDuracao(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

function https(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).protocol === "https:" ? url : null
  } catch {
    return null
  }
}

// --- Voos ------------------------------------------------------------------

/** "2026-12-20 22:10": a SerpApi manda a hora local do aeroporto, sem fuso. */
const HORARIO = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/

const aeroporto = z.object({ id: z.string().min(1), time: z.string().regex(HORARIO) })
const trecho = z.object({
  departure_airport: aeroporto,
  arrival_airport: aeroporto,
  airline: z.string().min(1),
  airline_logo: z.string().optional(),
})
const itemDeVoo = z.object({
  flights: z.array(trecho).min(1),
  total_duration: z.number().int().positive(),
  price: z.number().positive(),
  airline_logo: z.string().optional(),
})

export type OpcaoDeVoo = {
  id: string
  companhia: string
  logo: string | null
  origem: string
  destino: string
  saida: string
  chegada: string
  /** Dias entre a saída e a chegada: 1 quando chega no dia seguinte. */
  diasDepois: number
  duracao: string
  /** Paradas no caminho; 0 é voo direto. */
  paradas: number
  escalas: string[]
  preco: string
  valor: number
}

export type NivelDePreco = "abaixo do normal" | "normal" | "acima do normal"

export type PrecosDeVoo = {
  opcoes: OpcaoDeVoo[]
  nivel: NivelDePreco | null
  /** A faixa que o Google considera típica para o trecho, já formatada. */
  faixaTipica: [string, string] | null
}

const NIVEIS: Record<string, NivelDePreco> = { low: "abaixo do normal", typical: "normal", high: "acima do normal" }

const insights = z.object({
  price_level: z.string().optional(),
  typical_price_range: z.tuple([z.number().positive(), z.number().positive()]).optional(),
})

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000)

function lista(json: Record<string, unknown>, chave: string): unknown[] {
  const valor = json[chave]
  return Array.isArray(valor) ? valor : []
}

export function lerVoos(json: unknown): PrecosDeVoo {
  const corpo = json && typeof json === "object" ? (json as Record<string, unknown>) : {}
  const itens = [...lista(corpo, "best_flights"), ...lista(corpo, "other_flights")]

  const opcoes = itens.flatMap((bruto, i): OpcaoDeVoo[] => {
    const item = itemDeVoo.safeParse(bruto)
    if (!item.success) return []
    const { flights, total_duration, price } = item.data
    const primeiro = flights[0]
    const ultimo = flights[flights.length - 1]
    const [, diaSaida, saida] = HORARIO.exec(primeiro.departure_airport.time)!
    const [, diaChegada, chegada] = HORARIO.exec(ultimo.arrival_airport.time)!
    return [
      {
        id: `${i}-${primeiro.departure_airport.time}-${price}`,
        companhia: [...new Set(flights.map((f) => f.airline))].join(", "),
        logo: https(item.data.airline_logo) ?? https(primeiro.airline_logo),
        origem: primeiro.departure_airport.id,
        destino: ultimo.arrival_airport.id,
        saida,
        chegada,
        diasDepois: diasEntre(diaSaida, diaChegada),
        duracao: formatarDuracao(total_duration),
        paradas: flights.length - 1,
        escalas: flights.slice(1).map((f) => f.departure_airport.id),
        preco: formatarReais(price),
        valor: price,
      },
    ]
  })

  const dica = insights.safeParse(corpo.price_insights)
  const faixa = dica.success ? dica.data.typical_price_range : undefined
  return {
    opcoes: opcoes.slice(0, MAXIMO_DE_OPCOES),
    nivel: dica.success && dica.data.price_level ? (NIVEIS[dica.data.price_level] ?? null) : null,
    faixaTipica: faixa ? [formatarReais(faixa[0]), formatarReais(faixa[1])] : null,
  }
}

// --- Hotéis ----------------------------------------------------------------

const tarifa = z.object({ extracted_lowest: z.number().positive() })
const itemDeHotel = z.object({
  name: z.string().trim().min(1),
  property_token: z.string().optional(),
  link: z.string().optional(),
  overall_rating: z.number().optional(),
  reviews: z.number().optional(),
  extracted_hotel_class: z.number().optional(),
  rate_per_night: tarifa.optional(),
  total_rate: tarifa.optional(),
  images: z.array(z.object({ thumbnail: z.string().optional() }).passthrough()).optional(),
})

export type OpcaoDeHotel = {
  id: string
  nome: string
  nota: string | null
  avaliacoes: string | null
  /** Categoria do hotel, de 1 a 5 estrelas. */
  estrelas: number | null
  diaria: string | null
  total: string | null
  imagem: string | null
  url: string
}

export function lerHoteis(json: unknown, destino: string): OpcaoDeHotel[] {
  const corpo = json && typeof json === "object" ? (json as Record<string, unknown>) : {}
  return lista(corpo, "properties")
    .flatMap((bruto, i): OpcaoDeHotel[] => {
      const item = itemDeHotel.safeParse(bruto)
      // Sem preço para as datas, o hotel não responde à pergunta da pessoa.
      if (!item.success || (!item.data.rate_per_night && !item.data.total_rate)) return []
      const h = item.data
      const estrelas = h.extracted_hotel_class
      return [
        {
          id: h.property_token || `${i}-${h.name}`,
          nome: h.name,
          nota: formatarNota(h.overall_rating),
          avaliacoes: formatarAvaliacoes(h.reviews),
          estrelas: estrelas && Number.isInteger(estrelas) && estrelas >= 1 && estrelas <= 5 ? estrelas : null,
          diaria: h.rate_per_night ? formatarReais(h.rate_per_night.extracted_lowest) : null,
          total: h.total_rate ? formatarReais(h.total_rate.extracted_lowest) : null,
          imagem: https(h.images?.[0]?.thumbnail),
          url:
            https(h.link) ??
            `https://www.google.com/search?${new URLSearchParams({ q: `${h.name} ${destino}`, hl: "pt-BR" })}`,
        },
      ]
    })
    .slice(0, MAXIMO_DE_OPCOES)
}
