import type { SupabaseClient } from "@supabase/supabase-js"
import { ErroHttp } from "@/lib/http"
import { assinarAvatares, type ClienteDeServico } from "./avatar"
import { interacoesDosPosts, SEM_INTERACOES } from "./contagens"
import type { PerfilLido } from "./marcacoes"
import { codificarCursor, postNaoEncontrado, type AutorDoPost, type CursorDaGrade } from "./post"
import { semUsername } from "./post-http"
import { podeVerRede } from "./rede"

/**
 * Curtir e comentar (S08-M-curtir-comentar), a regra de negócio das rotas de
 * app/api/social/posts/[postId]/curtida e .../comentarios.
 *
 * **Quem pode.** Toda operação começa por `exigirPostVisivel`: a publicação
 * existe e a sessão a vê (é a autora, ou `pode_ver_rede` diz que vê a rede
 * dela). Fora disso, 404 — igual para "não existe" e "não vê", como o
 * detalhe. As policies de `post_likes` e `post_comments` repetem a regra no
 * banco, como segunda linha.
 *
 * **Quem remove.** A curtida, só a própria (o DELETE filtra por `user_id`).
 * O comentário, quem o escreveu ou a autora da publicação (RNE-024); uma
 * terceira pessoa que vê a publicação recebe 403.
 *
 * **O que sai.** O comentário como `ComentarioVisto`: autora pelo username,
 * com a foto assinada; nunca `author_id`, `post_id` nem caminho do Storage.
 *
 * @RF10.1 curtir · @RF10.2 remover a curtida · @RF10.3 comentar · @RF10.4 excluir o comentário
 */

type ClienteDaSessao = Pick<SupabaseClient, "from" | "rpc">

/** Um comentário como as rotas o devolvem. */
export type ComentarioVisto = {
  id: string
  autor: AutorDoPost
  texto: string
  created_at: string
  /** A sessão escreveu o comentário. */
  proprio: boolean
  /** A sessão pode excluí-lo: escreveu o comentário ou é a autora da publicação. */
  pode_excluir: boolean
}

export type PaginaDeComentarios = { comentarios: ComentarioVisto[]; proximo: string | null }

export type Curtida = { curtidas: number; curti: boolean }

/** Quantos comentários cada página traz. */
export const POR_PAGINA_COMENTARIOS = 20

const COLUNAS_COMENTARIO =
  "id, author_id, body, created_at, autor:profiles!post_comments_author_id_fkey(id, username, full_name, avatar_url)"

const SEM_PRIVILEGIO = "42501"
const REPETIDA = "23505"

type LinhaDoComentario = { id: string; author_id: string; body: string; created_at: string; autor: PerfilLido | null }
type PostVisivel = { id: string; author_id: string }

export const comentarioNaoEncontrado = () => new ErroHttp(404, "Comentário não encontrado")

function erroDoBanco(error: { code?: string }, acao: string): Error {
  if (error.code === SEM_PRIVILEGIO) return new ErroHttp(403, `Sem permissão para ${acao}`)
  return new Error(`[interações] não foi possível ${acao}`, { cause: error })
}

/** A publicação, se existe e a sessão a vê; senão, 404 sem dizer qual dos dois. */
async function exigirPostVisivel(supabase: ClienteDaSessao, postId: string, sessaoId: string): Promise<PostVisivel> {
  const { data, error } = await supabase.from("posts").select("id, author_id").eq("id", postId).maybeSingle()
  if (error) throw erroDoBanco(error, "ler a publicação")
  const post = data as PostVisivel | null
  if (!post) throw postNaoEncontrado()
  if (post.author_id !== sessaoId && !(await podeVerRede(supabase, post.author_id))) throw postNaoEncontrado()
  return post
}

async function curtidaDe(supabase: ClienteDaSessao, postId: string): Promise<Curtida> {
  const { curtidas, curti } = (await interacoesDosPosts(supabase, [postId])).get(postId) ?? SEM_INTERACOES
  return { curtidas, curti }
}

/** Curte a publicação. Curtir de novo não duplica nem dá erro. */
export async function curtir(supabase: ClienteDaSessao, postId: string, sessaoId: string): Promise<Curtida> {
  await exigirPostVisivel(supabase, postId, sessaoId)
  const { error } = await supabase.from("post_likes").insert({ post_id: postId, user_id: sessaoId })
  if (error && error.code !== REPETIDA) throw erroDoBanco(error, "curtir a publicação")
  return curtidaDe(supabase, postId)
}

/** Remove a curtida da sessão. Sem curtida, nada muda e não é erro. */
export async function descurtir(supabase: ClienteDaSessao, postId: string, sessaoId: string): Promise<Curtida> {
  await exigirPostVisivel(supabase, postId, sessaoId)
  const { error } = await supabase.from("post_likes").delete().eq("post_id", postId).eq("user_id", sessaoId)
  if (error) throw erroDoBanco(error, "remover a curtida")
  return curtidaDe(supabase, postId)
}

/** Monta os comentários na ordem recebida, com as fotos de perfil assinadas numa chamada só. */
async function montarComentarios(
  criarAdmin: () => ClienteDeServico,
  linhas: readonly LinhaDoComentario[],
  post: PostVisivel,
  sessaoId: string,
): Promise<ComentarioVisto[]> {
  const validas = linhas.filter(
    (linha): linha is LinhaDoComentario & { autor: PerfilLido & { username: string } } => !!linha.autor?.username,
  )
  const avatares = await assinarAvatares(
    criarAdmin,
    validas.map((linha) => linha.autor),
  )
  return validas.map((linha, i) => ({
    id: linha.id,
    autor: { username: linha.autor.username, full_name: linha.autor.full_name, avatar_url: avatares[i] },
    texto: linha.body,
    created_at: linha.created_at,
    proprio: linha.author_id === sessaoId,
    pode_excluir: linha.author_id === sessaoId || post.author_id === sessaoId,
  }))
}

/**
 * Uma página dos comentários da publicação, do mais recente ao mais antigo
 * (`created_at desc, id desc`), pelo mesmo cursor opaco da grade do perfil.
 */
export async function comentariosDoPost(
  supabase: ClienteDaSessao,
  criarAdmin: () => ClienteDeServico,
  postId: string,
  sessaoId: string,
  cursor: CursorDaGrade | null,
): Promise<PaginaDeComentarios> {
  const post = await exigirPostVisivel(supabase, postId, sessaoId)
  const pedido = POR_PAGINA_COMENTARIOS + 1
  const doPost = () => supabase.from("post_comments").select(COLUNAS_COMENTARIO).eq("post_id", postId)
  const lerPagina = async (consulta: PromiseLike<{ data: unknown; error: { code?: string } | null }>) => {
    const { data, error } = await consulta
    if (error) throw erroDoBanco(error, "ler os comentários")
    return (data ?? []) as LinhaDoComentario[]
  }

  let linhas: LinhaDoComentario[]
  if (!cursor) {
    linhas = await lerPagina(doPost().order("created_at", { ascending: false }).order("id", { ascending: false }).limit(pedido))
  } else {
    // Primeiro os empatados no momento do cursor com id menor, depois os mais antigos.
    linhas = await lerPagina(
      doPost().eq("created_at", cursor.created_at).lt("id", cursor.id).order("id", { ascending: false }).limit(pedido),
    )
    if (linhas.length < pedido) {
      const antigos = await lerPagina(
        doPost()
          .lt("created_at", cursor.created_at)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(pedido - linhas.length),
      )
      linhas = [...linhas, ...antigos]
    }
  }

  const pagina = linhas.slice(0, POR_PAGINA_COMENTARIOS)
  const ultimo = pagina[pagina.length - 1]
  return {
    comentarios: await montarComentarios(criarAdmin, pagina, post, sessaoId),
    proximo: linhas.length > POR_PAGINA_COMENTARIOS ? codificarCursor({ created_at: ultimo.created_at, id: ultimo.id }) : null,
  }
}

/**
 * Grava o comentário da sessão. Exige username (o comentário mostra
 * @username): sem ele, 403 `sem_username`, como ao publicar.
 */
export async function comentar(
  supabase: ClienteDaSessao,
  criarAdmin: () => ClienteDeServico,
  postId: string,
  sessaoId: string,
  texto: string,
): Promise<ComentarioVisto> {
  const post = await exigirPostVisivel(supabase, postId, sessaoId)

  const perfil = await supabase.from("profiles").select("username").eq("id", sessaoId).maybeSingle()
  if (perfil.error) throw erroDoBanco(perfil.error, "ler o perfil")
  if (!(perfil.data as { username: string | null } | null)?.username) throw semUsername("comentar")

  const { data, error } = await supabase
    .from("post_comments")
    .insert({ post_id: postId, author_id: sessaoId, body: texto })
    .select(COLUNAS_COMENTARIO)
    .single()
  if (error) throw erroDoBanco(error, "comentar")
  const [comentario] = await montarComentarios(criarAdmin, [data as unknown as LinhaDoComentario], post, sessaoId)
  return comentario
}

/**
 * Exclui o comentário: quem o escreveu, ou a autora da publicação (RNE-024).
 * 404 se a publicação não é visível ou o comentário não é dela; 403 se a
 * sessão vê o comentário e não é nenhuma das duas. Excluído em outra aba entre
 * a conferência e o DELETE, o resultado é o mesmo: 200.
 */
export async function excluirComentario(
  supabase: ClienteDaSessao,
  postId: string,
  comentarioId: string,
  sessaoId: string,
): Promise<void> {
  const post = await exigirPostVisivel(supabase, postId, sessaoId)
  const lido = await supabase
    .from("post_comments")
    .select("id, author_id")
    .eq("id", comentarioId)
    .eq("post_id", postId)
    .maybeSingle()
  if (lido.error) throw erroDoBanco(lido.error, "ler o comentário")
  const comentario = lido.data as { id: string; author_id: string } | null
  if (!comentario) throw comentarioNaoEncontrado()
  if (comentario.author_id !== sessaoId && post.author_id !== sessaoId) {
    throw new ErroHttp(403, "Só quem escreveu o comentário ou a autora da publicação pode excluí-lo")
  }

  const { error } = await supabase.from("post_comments").delete().eq("id", comentarioId).eq("post_id", postId)
  if (error) throw erroDoBanco(error, "excluir o comentário")
}
