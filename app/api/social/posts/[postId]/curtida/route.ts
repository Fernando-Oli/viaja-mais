import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { naoAutenticado, respostaInvalida } from "@/lib/http"
import { postIdSchema } from "@/lib/schemas/post"
import { curtir, descurtir } from "@/lib/social/interacoes"
import { responder } from "@/lib/social/post-http"

/**
 * A curtida da sessão numa publicação (S08-M-curtir-comentar):
 *
 * - POST: curte. Repetir não duplica (a PK de `post_likes` recusa, e a lib
 *   trata o 23505 como "já curtida");
 * - DELETE: remove a própria curtida. Sem curtida, também 200.
 *
 * → 200 `{ curtidas, curti }`, o total contado depois da escrita.
 *
 * Não há corpo: quem curte é sempre a sessão (`user_id` vem de `getUser()`),
 * e por isso ninguém curte nem descurte em nome de outra pessoa. 401 sem
 * sessão; 400 com id fora do formato, sem ir ao banco; 404 para publicação
 * que não existe e para a que a sessão não vê (a resposta não revela que ela
 * existe). Toda resposta sai com `Cache-Control: private, no-store`.
 *
 * @RF10.1 curtir uma publicação · @RF10.2 remover a própria curtida · @RNF02.11 erro do banco não vaza
 */

type Contexto = { params: Promise<{ postId: string }> }

async function executar(contexto: Contexto, acao: typeof curtir) {
  return responder(async () => {
    const { postId } = await contexto.params
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw naoAutenticado()

    const id = postIdSchema.safeParse(postId)
    if (!id.success) return respostaInvalida({ formErrors: ["publicação inválida"], fieldErrors: {} })

    return NextResponse.json(await acao(supabase, id.data, user.id))
  })
}

export async function POST(_request: Request, contexto: Contexto): Promise<NextResponse> {
  return executar(contexto, curtir)
}

export async function DELETE(_request: Request, contexto: Contexto): Promise<NextResponse> {
  return executar(contexto, descurtir)
}
