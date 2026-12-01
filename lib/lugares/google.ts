import { TIPOS_DE_COZINHA } from "@/lib/reservas/links"

/**
 * Restaurantes do destino pela Places API (New) do Google, mostrados dentro do
 * painel de Reservas (S14-F-consulta-google).
 *
 * Funções puras, sem I/O: montam a consulta e convertem o `Place` do Google no
 * formato da tela. A chamada em si fica em `places-navegador.ts`, que roda no
 * navegador com a chave pública do Maps.
 *
 * A Avori mostra e não guarda: a política do Google proíbe copiar nome,
 * endereço e avaliação de lugar para fora dos serviços dele.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

/**
 * Os únicos campos pedidos ao Google. Eles definem o preço da chamada: nota,
 * avaliações e faixa de preço levam a busca ao SKU Text Search Enterprise (mil
 * buscas grátis por mês). Foto ficaria cobrada uma a uma, e `reviews` subiria
 * para o SKU Atmosphere, então nenhum dos dois entra.
 */
export const CAMPOS_DO_LUGAR = [
  "id",
  "displayName",
  "formattedAddress",
  "rating",
  "userRatingCount",
  "priceLevel",
  "googleMapsURI",
  "businessStatus",
] as const

export const MAXIMO_DE_RESTAURANTES = 8

/** O que a tela lê de um `google.maps.places.Place`; tudo pode vir vazio. */
export type PlaceDoGoogle = {
  id?: string | null
  displayName?: string | null
  formattedAddress?: string | null
  rating?: number | null
  userRatingCount?: number | null
  priceLevel?: string | null
  googleMapsURI?: string | null
  businessStatus?: string | null
}

export type FaixaDePreco = { simbolo: string; descricao: string }

export type LugarDoGoogle = {
  id: string
  nome: string
  endereco: string | null
  /** De 1 a 5, já com uma casa: "4,6". */
  nota: string | null
  /** "1.234 avaliações". */
  avaliacoes: string | null
  preco: FaixaDePreco | null
  fechadoTemporariamente: boolean
  /** Página do lugar no Google Maps. */
  url: string
}

export type ConsultaDeLugares = { consulta: string; erro: null } | { consulta: null; erro: string }

/** A frase do tipo de cozinha vira o `textQuery`: "restaurantes de frutos do mar em Lisboa". */
export function consultaDeRestaurantes({ destino, tipo }: { destino: string; tipo: string }): ConsultaDeLugares {
  const lugar = destino.trim()
  if (!lugar) return { consulta: null, erro: "Informe o destino." }
  const cozinha = TIPOS_DE_COZINHA.find((t) => t.id === tipo)
  if (!cozinha) return { consulta: null, erro: "Escolha um tipo de restaurante da lista." }
  return { consulta: cozinha.frase(lugar), erro: null }
}

const FAIXAS: Record<string, FaixaDePreco> = {
  FREE: { simbolo: "Grátis", descricao: "grátis" },
  INEXPENSIVE: { simbolo: "$", descricao: "barato" },
  MODERATE: { simbolo: "$$", descricao: "moderado" },
  EXPENSIVE: { simbolo: "$$$", descricao: "caro" },
  VERY_EXPENSIVE: { simbolo: "$$$$", descricao: "muito caro" },
}

/**
 * O enum do Maps JavaScript é `"MODERATE"`; a documentação também mostra
 * `"Moderate"` e `"Very Expensive"`. Os dois formatos valem.
 */
export function faixaDePreco(nivel: string | null | undefined): FaixaDePreco | null {
  if (!nivel) return null
  return FAIXAS[nivel.trim().toUpperCase().replace(/\s+/g, "_")] ?? null
}

const umaCasa = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const inteiro = new Intl.NumberFormat("pt-BR")

/** Nota de 1 a 5 com uma casa, "4,6"; fora disso, nada. Também usada pelos hotéis. */
export function formatarNota(valor: number | null | undefined): string | null {
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor < 1 || valor > 5) return null
  return umaCasa.format(valor)
}

/** "1.234 avaliações", "1 avaliação"; zero ou fracionário, nada. */
export function formatarAvaliacoes(valor: number | null | undefined): string | null {
  if (typeof valor !== "number" || !Number.isInteger(valor) || valor < 1) return null
  return `${inteiro.format(valor)} ${valor === 1 ? "avaliação" : "avaliações"}`
}

/**
 * O link vem do Google; só `https://` entra no `href`. Sem ele, o endereço
 * documentado do Maps com o `query_place_id` abre o mesmo lugar.
 */
function urlDoLugar(id: string, nome: string, uri: string | null | undefined): string {
  if (uri) {
    try {
      if (new URL(uri).protocol === "https:") return uri
    } catch {
      // URI malformado: cai no endereço montado abaixo.
    }
  }
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: nome, query_place_id: id })}`
}

/** Converte a resposta do Google; lugar sem id ou sem nome e lugar fechado de vez ficam de fora. */
export function lugaresDoGoogle(places: PlaceDoGoogle[]): LugarDoGoogle[] {
  return places.flatMap((p) => {
    const id = p.id?.trim()
    const nome = p.displayName?.trim()
    if (!id || !nome || p.businessStatus === "CLOSED_PERMANENTLY") return []
    return [
      {
        id,
        nome,
        endereco: p.formattedAddress?.trim() || null,
        nota: formatarNota(p.rating),
        avaliacoes: formatarAvaliacoes(p.userRatingCount),
        preco: faixaDePreco(p.priceLevel),
        fechadoTemporariamente: p.businessStatus === "CLOSED_TEMPORARILY",
        url: urlDoLugar(id, nome, p.googleMapsURI),
      },
    ]
  })
}
