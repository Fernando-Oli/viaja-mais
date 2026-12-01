import { NextResponse } from "next/server"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { criarClienteAdmin } from "@/lib/supabase/admin"
import { naoAutenticado, respostaInvalida } from "@/lib/http"
import { lerCursor } from "@/lib/social/post"
import { paginaDoFeed, SECOES_DO_FEED } from "@/lib/social/feed"
import { responder } from "@/lib/social/post-http"

/**
 * GET /api/social/feed?secao=seguindo|sugestoes&cursor=<opaco>: uma página do
 * feed (lib/social/feed.ts). Sem `secao`, vale `seguindo`.
 *
 * → 200 `{ posts: PostVisto[], proximo }`, 12 por página, do mais recente ao
 * mais antigo; `proximo` é o cursor da página seguinte, ou nulo quando a seção
 * acabou (a tela passa então às sugestões).
 *
 * Segue o molde da grade do perfil (app/api/social/perfis/[username]/posts).
 * O feed é sempre o da sessão: não há recurso de outra pessoa no pedido, e por
 * isso não há 403. Quem decide o que entra são as funções do banco, que
 * escrevem a regra no WHERE e rodam com o papel da sessão (a policy de SELECT
 * de `posts` é a segunda linha).
 *
 * 401 sem sessão; 400 com `secao` fora da lista ou cursor que não é um dos
 * nossos, antes de qualquer consulta. Toda resposta sai com
 * `Cache-Control: private, no-store` (os links assinados valem como senha).
 *
 * @RF09.8 feed de quem segue · @RF09.11 sugestões do feed · @RNF02.11 erro do banco não vaza
 */

const consultaSchema = z.object({
  secao: z.enum(SECOES_DO_FEED).default("seguindo"),
  cursor: z.string().optional(),
})

export async function GET(request: Request) {
  return responder(async () => {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw naoAutenticado()

    const busca = new URL(request.url).searchParams
    const consulta = consultaSchema.safeParse({
      secao: busca.get("secao") ?? undefined,
      cursor: busca.get("cursor") ?? undefined,
    })
    if (!consulta.success) return respostaInvalida(consulta.error.flatten())

    const { secao, cursor: texto } = consulta.data
    const cursor = texto === undefined ? null : lerCursor(texto)
    if (texto !== undefined && !cursor) return respostaInvalida({ formErrors: ["cursor inválido"], fieldErrors: {} })

    return NextResponse.json(await paginaDoFeed(supabase, criarClienteAdmin, secao, user.id, cursor))
  })
}
