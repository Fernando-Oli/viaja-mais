import type { SupabaseClient } from "@supabase/supabase-js"
import { ErroHttp } from "@/lib/http"
import type { ClienteDeServico } from "./avatar"
import {
  COLUNAS_POST_VISTO,
  codificarCursor,
  montarPostsVistos,
  type CursorDaGrade,
  type LinhaDoPostVisto,
  type PostVisto,
} from "./post"

/**
 * O feed da rede social (S07-M-feed), em duas seções lidas uma depois da outra:
 *
 * - **seguindo** (RF09.8): as publicações da sessão e de quem ela segue com
 *   vínculo aceito;
 * - **sugestoes** (RF09.11): as de perfis públicos que ela ainda não segue,
 *   sem as dela.
 *
 * Quem decide o que entra é o banco, nas funções `social_feed_seguindo` e
 * `social_feed_sugestoes` (migration 20261201105817). Elas devolvem só
 * `(id, created_at)` da página, já na ordem `(created_at desc, id desc)` e a
 * partir do cursor. Elas são `security invoker`: a policy de SELECT de `posts`
 * (`pode_ver_rede`) continua valendo dentro delas como segunda linha. Aqui as
 * linhas são lidas por id com as colunas de sempre e montadas por
 * `montarPostsVistos`, o mesmo `PostVisto` do detalhe e da grade.
 *
 * O cursor é o da grade do perfil (`lerCursor`/`codificarCursor`): o momento e
 * o id do último post mostrado. Pede-se um a mais que a página para saber se
 * há próxima sem uma segunda ida ao banco.
 *
 * @RF09.8 feed de quem segue · @RF09.11 sugestões do feed · @RNF07.2 feed paginado por cursor
 */

type ClienteDaSessao = Pick<SupabaseClient, "from" | "rpc">

export const SECOES_DO_FEED = ["seguindo", "sugestoes"] as const
export type SecaoDoFeed = (typeof SECOES_DO_FEED)[number]

/** Quantas publicações cada página do feed traz. */
export const POR_PAGINA_FEED = 12

export type PaginaDoFeed = { posts: PostVisto[]; proximo: string | null }

const FUNCAO: Record<SecaoDoFeed, string> = {
  seguindo: "social_feed_seguindo",
  sugestoes: "social_feed_sugestoes",
}

type LinhaDaFuncao = { id: string; created_at: string }

const SEM_PRIVILEGIO = "42501"

function erroDoBanco(error: { code?: string }, acao: string): Error {
  if (error.code === SEM_PRIVILEGIO) return new ErroHttp(403, `Sem permissão para ${acao}`)
  return new Error(`[feed] não foi possível ${acao}`, { cause: error })
}

/** Uma página de uma seção do feed, do mais recente ao mais antigo. */
export async function paginaDoFeed(
  supabase: ClienteDaSessao,
  criarAdmin: () => ClienteDeServico,
  secao: SecaoDoFeed,
  sessaoId: string,
  cursor: CursorDaGrade | null,
): Promise<PaginaDoFeed> {
  const argumentos = cursor
    ? { antes_em: cursor.created_at, antes_id: cursor.id, limite: POR_PAGINA_FEED + 1 }
    : { limite: POR_PAGINA_FEED + 1 }
  const { data, error } = await supabase.rpc(FUNCAO[secao], argumentos)
  if (error) throw erroDoBanco(error, "ler o feed")

  const ordem = ((data ?? []) as LinhaDaFuncao[]).slice(0, POR_PAGINA_FEED + 1)
  const pagina = ordem.slice(0, POR_PAGINA_FEED)
  if (pagina.length === 0) return { posts: [], proximo: null }

  const lidas = await supabase
    .from("posts")
    .select(COLUNAS_POST_VISTO)
    .in(
      "id",
      pagina.map((linha) => linha.id),
    )
  if (lidas.error) throw erroDoBanco(lidas.error, "ler as publicações do feed")

  // A leitura por `in` não garante ordem: volta à da função. Um post excluído
  // entre as duas consultas só fica de fora.
  const porId = new Map(((lidas.data ?? []) as unknown as LinhaDoPostVisto[]).map((linha) => [linha.id, linha]))
  const linhas = pagina.flatMap((linha) => porId.get(linha.id) ?? [])
  const posts = await montarPostsVistos(supabase, criarAdmin, linhas, sessaoId)

  const ultimo = pagina[pagina.length - 1]
  return {
    posts,
    proximo: ordem.length > POR_PAGINA_FEED ? codificarCursor({ created_at: ultimo.created_at, id: ultimo.id }) : null,
  }
}
