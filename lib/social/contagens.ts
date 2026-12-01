import type { SupabaseClient } from "@supabase/supabase-js"
import { ErroHttp } from "@/lib/http"

/**
 * As contagens de curtidas e comentários de uma página de publicações
 * (S08-M-curtir-comentar), numa chamada só: `social_interacoes_dos_posts`
 * (migration 20261201113859) devolve, para cada publicação que a sessão vê, o
 * total de curtidas, se ela curtiu e o total de comentários. A função é
 * `security invoker`: publicação que a sessão não vê nem volta.
 *
 * Fica num arquivo próprio porque `montarPostsVistos` (lib/social/post.ts) a
 * usa, e lib/social/interacoes.ts usa lib/social/post.ts.
 *
 * @RF10.1 curtir · @RF10.3 comentar
 */

type ClienteDaSessao = Pick<SupabaseClient, "rpc">

export type Interacoes = { curtidas: number; curti: boolean; comentarios: number }

export const SEM_INTERACOES: Interacoes = { curtidas: 0, curti: false, comentarios: 0 }

type LinhaDaContagem = { post_id: string; curtidas: number; curti: boolean; comentarios: number }

/** As contagens de cada id pedido; quem não volta (invisível ou excluído) fica de fora do mapa. */
export async function interacoesDosPosts(supabase: ClienteDaSessao, ids: readonly string[]): Promise<Map<string, Interacoes>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await supabase.rpc("social_interacoes_dos_posts", { ids: [...ids] })
  if (error) {
    if (error.code === "42501") throw new ErroHttp(403, "Sem permissão para contar curtidas e comentários")
    throw new Error("[interações] não foi possível contar curtidas e comentários", { cause: error })
  }
  return new Map(
    ((data ?? []) as LinhaDaContagem[]).map((linha) => [
      linha.post_id,
      { curtidas: Number(linha.curtidas) || 0, curti: linha.curti === true, comentarios: Number(linha.comentarios) || 0 },
    ]),
  )
}
