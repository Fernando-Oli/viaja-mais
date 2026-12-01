import { ErroHttp } from "@/lib/http"

/**
 * Chamada à SerpApi, só no servidor (S14-F-consulta-google). A chave vem de
 * `envServidor()` pela rota e entra na URL da busca, então **a URL nunca vai
 * para o log**: os registros daqui levam só o status HTTP.
 *
 * Os erros da SerpApi viram mensagem nossa, sem repassar o texto dela:
 * - chave recusada (401/403) e cota ou limite por hora esgotados (429) → 503,
 *   porque para a pessoa é "indisponível agora", e a causa vai para o log;
 * - qualquer outra falha, inclusive resposta que não é JSON → 502;
 * - sem resposta no prazo → 504.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

export const PRAZO_SERPAPI_MS = 15_000
const ENDERECO = "https://serpapi.com/search.json"

export const precosIndisponiveis = () =>
  new ErroHttp(503, "A consulta de preços não está disponível agora. Use os links para ver os preços no site de cada empresa.")
export const precosFalharam = () => new ErroHttp(502, "Não foi possível consultar os preços agora. Tente de novo em instantes.")
export const precosDemoraram = () => new ErroHttp(504, "A consulta de preços demorou demais. Tente de novo.")

function abortado(erro: unknown): boolean {
  return erro instanceof Error && (erro.name === "AbortError" || erro.name === "TimeoutError")
}

export async function consultarSerpApi(parametros: Record<string, string>, chave: string, sinal: AbortSignal): Promise<unknown> {
  const url = `${ENDERECO}?${new URLSearchParams({ ...parametros, api_key: chave })}`

  let resposta: Response
  try {
    resposta = await fetch(url, { signal: sinal, cache: "no-store", headers: { accept: "application/json" } })
  } catch (erro) {
    if (abortado(erro) || sinal.aborted) throw precosDemoraram()
    console.error("[precos] SerpApi inacessível:", erro instanceof Error ? erro.name : "erro de rede")
    throw precosFalharam()
  }

  if (resposta.status === 401 || resposta.status === 403) {
    console.error(`[precos] SerpApi recusou a chave (HTTP ${resposta.status}); confira SERPAPI_API_KEY`)
    throw precosIndisponiveis()
  }
  if (resposta.status === 429) {
    console.error("[precos] SerpApi sem buscas: cota do mês ou limite por hora esgotados (HTTP 429)")
    throw precosIndisponiveis()
  }
  if (!resposta.ok) {
    console.error(`[precos] SerpApi respondeu HTTP ${resposta.status}`)
    throw precosFalharam()
  }

  try {
    // Busca sem resultado volta 200 com um campo `error`; as funções de leitura
    // tratam como lista vazia.
    return await resposta.json()
  } catch (erro) {
    if (abortado(erro) || sinal.aborted) throw precosDemoraram()
    console.error("[precos] SerpApi respondeu algo que não é JSON")
    throw precosFalharam()
  }
}
