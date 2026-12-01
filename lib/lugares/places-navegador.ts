import { env } from "@/lib/env"
import { CAMPOS_DO_LUGAR, MAXIMO_DE_RESTAURANTES, lugaresDoGoogle, type LugarDoGoogle } from "@/lib/lugares/google"

/**
 * Chamada à Places API (New) pelo Maps JavaScript, no navegador, com a chave
 * pública do Maps (restrita por domínio no Google Cloud). Nada passa pelo nosso
 * servidor e nada é gravado.
 *
 * Cada busca é cobrada (SKU Text Search Enterprise). Por isso:
 * - a tela só chama no clique, nunca enquanto a pessoa digita;
 * - a mesma consulta é respondida da memória durante a visita.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

type Places = Pick<google.maps.PlacesLibrary, "Place">

/** Sem resposta do script nesse prazo, a busca falha em vez de esperar para sempre. */
export const PRAZO_DO_SCRIPT_MS = 15_000

let biblioteca: Promise<Places> | null = null
const respostas = new Map<string, LugarDoGoogle[]>()

/** Só para os testes: esquece o script carregado e as respostas guardadas. */
export function esquecerPlaces(): void {
  biblioteca = null
  respostas.clear()
}

async function places(): Promise<Places> {
  const maps = window.google?.maps
  if (maps?.importLibrary) return (await maps.importLibrary("places")) as google.maps.PlacesLibrary
  if (maps?.places?.Place) return maps.places
  throw new Error("O Google Maps carregou sem a biblioteca de lugares")
}

/** Carrega o Maps JavaScript uma vez só, mesmo com duas buscas ao mesmo tempo. */
export function carregarPlaces(): Promise<Places> {
  if (biblioteca) return biblioteca
  biblioteca = new Promise<Places>((resolve, reject) => {
    if (window.google?.maps) {
      places().then(resolve, reject)
      return
    }
    const script = document.createElement("script")
    script.src =
      "https://maps.googleapis.com/maps/api/js?" +
      new URLSearchParams({ key: env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY, libraries: "places", language: "pt-BR", region: "BR" })
    script.async = true
    const prazo = setTimeout(() => reject(new Error("O Google Maps não respondeu")), PRAZO_DO_SCRIPT_MS)
    script.onload = () => {
      clearTimeout(prazo)
      places().then(resolve, reject)
    }
    script.onerror = () => {
      clearTimeout(prazo)
      reject(new Error("Não foi possível carregar o Google Maps"))
    }
    document.head.appendChild(script)
  })
  // Falhou: a próxima tentativa carrega de novo, em vez de herdar o erro.
  biblioteca.catch(() => {
    biblioteca = null
  })
  return biblioteca
}

/** Busca por texto, com os campos de `CAMPOS_DO_LUGAR` e nada além deles. */
export async function buscarLugaresNoGoogle(consulta: string): Promise<LugarDoGoogle[]> {
  const guardada = respostas.get(consulta)
  if (guardada) return guardada

  const { Place } = await carregarPlaces()
  const { places: encontrados } = await Place.searchByText({
    textQuery: consulta,
    fields: [...CAMPOS_DO_LUGAR],
    language: "pt-BR",
    region: "br",
    maxResultCount: MAXIMO_DE_RESTAURANTES,
  })

  // As propriedades do `Place` são getters: leitura campo a campo, sem espalhar.
  const lugares = lugaresDoGoogle(
    encontrados.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      formattedAddress: p.formattedAddress,
      rating: p.rating,
      userRatingCount: p.userRatingCount,
      priceLevel: p.priceLevel,
      googleMapsURI: p.googleMapsURI,
      businessStatus: p.businessStatus,
    })),
  )
  respostas.set(consulta, lugares)
  return lugares
}
