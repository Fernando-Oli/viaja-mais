import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { criarClienteAdmin } from "@/lib/supabase/admin"
import { naoAutenticado, respostaInvalida } from "@/lib/http"
import { comentarioSchema } from "@/lib/schemas/comentario"
import { postIdSchema } from "@/lib/schemas/post"
import { comentar, comentariosDoPost } from "@/lib/social/interacoes"
import { lerCursor } from "@/lib/social/post"
import { responder } from "@/lib/social/post-http"

/**
 * Os comentários de uma publicação (S08-M-curtir-comentar):
 *
 * - GET `?cursor=<opaco>` → 200 `{ comentarios, proximo }`, 20 por página, do
 *   mais recente ao mais antigo;
 * - POST `{ texto }` → 201 `{ comentario }`. O corpo passa por
 *   `comentarioSchema` (`.strict()`): só `texto`, de 1 a 500 caracteres
 *   depois de limpo. A autora do comentário é sempre a sessão.
 *
 * Cada comentário sai como `{ id, autor, texto, created_at, proprio,
 * pode_excluir }`, sem `author_id` nem `post_id`.
 *
 * 401 sem sessão; 400 com id ou cursor fora do formato, ou corpo inválido,
 * sem gravar nada; 403 `sem_username` para quem ainda não escolheu um nome de
 * usuário; 404 para publicação que não existe e para a que a sessão não vê.
 * Toda resposta sai com `Cache-Control: private, no-store` (as fotos de perfil
 * vão como links assinados).
 *
 * @RF10.3 comentar uma publicação · @RNF02.11 erro do banco não vaza
 */

type Contexto = { params: Promise<{ postId: string }> }

async function prepararPedido(contexto: Contexto) {
  const { postId } = await contexto.params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw naoAutenticado()
  const id = postIdSchema.safeParse(postId)
  return { supabase, user, postId: id.success ? id.data : null }
}

const postInvalido = () => respostaInvalida({ formErrors: ["publicação inválida"], fieldErrors: {} })

export async function GET(request: Request, contexto: Contexto): Promise<NextResponse> {
  return responder(async () => {
    const { supabase, user, postId } = await prepararPedido(contexto)
    if (!postId) return postInvalido()

    const texto = new URL(request.url).searchParams.get("cursor")
    const cursor = texto === null ? null : lerCursor(texto)
    if (texto !== null && !cursor) return respostaInvalida({ formErrors: ["cursor inválido"], fieldErrors: {} })

    return NextResponse.json(await comentariosDoPost(supabase, criarClienteAdmin, postId, user.id, cursor))
  })
}

export async function POST(request: Request, contexto: Contexto): Promise<NextResponse> {
  return responder(async () => {
    const { supabase, user, postId } = await prepararPedido(contexto)
    if (!postId) return postInvalido()

    const analise = comentarioSchema.safeParse(await request.json().catch(() => null))
    if (!analise.success) return respostaInvalida(analise.error.flatten())

    const comentario = await comentar(supabase, criarClienteAdmin, postId, user.id, analise.data.texto)
    return NextResponse.json({ comentario }, { status: 201 })
  })
}
