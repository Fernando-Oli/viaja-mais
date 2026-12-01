import { NextResponse } from "next/server"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { naoAutenticado, respostaInvalida } from "@/lib/http"
import { postIdSchema } from "@/lib/schemas/post"
import { excluirComentario } from "@/lib/social/interacoes"
import { responder } from "@/lib/social/post-http"

/**
 * DELETE /api/social/posts/[postId]/comentarios/[comentarioId]: exclui o
 * comentário (S08-M-curtir-comentar).
 *
 * Pode excluir quem escreveu o comentário e a autora da publicação (RNE-024).
 * A autorização é explícita na lib (`excluirComentario`), antes do DELETE; a
 * policy `post_comments_delete` repete a regra no banco.
 *
 * → 200 `{ ok: true }`. 401 sem sessão; 400 com algum dos ids fora do formato,
 * sem ir ao banco; 403 quando a sessão vê o comentário e não é nenhuma das
 * duas; 404 para publicação que ela não vê, ou comentário que não existe ou é
 * de outra publicação. Toda resposta sai com `Cache-Control: private, no-store`.
 *
 * @RF10.4 excluir o próprio comentário · @RNF02.11 erro do banco não vaza
 */

type Contexto = { params: Promise<{ postId: string; comentarioId: string }> }

const comentarioIdSchema = z.string().uuid("comentário inválido").transform((id) => id.toLowerCase())

export async function DELETE(_request: Request, contexto: Contexto): Promise<NextResponse> {
  return responder(async () => {
    const { postId, comentarioId } = await contexto.params
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw naoAutenticado()

    const post = postIdSchema.safeParse(postId)
    const comentario = comentarioIdSchema.safeParse(comentarioId)
    if (!post.success || !comentario.success) {
      return respostaInvalida({ formErrors: ["publicação ou comentário inválido"], fieldErrors: {} })
    }

    await excluirComentario(supabase, post.data, comentario.data, user.id)
    return NextResponse.json({ ok: true })
  })
}
