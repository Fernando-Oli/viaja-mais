import { z } from "zod"
import { caracteres, limparTextoLivre } from "./post"

/**
 * O corpo de POST /api/social/posts/[postId]/comentarios: `{ texto }`, e nada
 * além (`.strict()`).
 *
 * O texto passa pela mesma limpeza da legenda (`limparTextoLivre`): pontas sem
 * espaços nem caracteres invisíveis, e o que não tem nada visível é recusado,
 * em vez de virar um comentário que não mostra nada. O teto de 500 é contado
 * em caracteres (pontos de código), como o `char_length` do CHECK
 * `post_comments_body_check`. O texto cru tem um teto anterior, para a
 * limpeza não percorrer um corpo enorme.
 *
 * @RF10.3 comentar uma publicação
 */

export const MAXIMO_COMENTARIO = 500

export const comentarioSchema = z
  .object({
    texto: z
      .string({ required_error: "escreva o comentário", invalid_type_error: "o comentário precisa ser um texto" })
      .max(MAXIMO_COMENTARIO * 4, `o comentário pode ter até ${MAXIMO_COMENTARIO} caracteres`)
      .transform((texto, contexto) => {
        const limpo = limparTextoLivre(texto)
        if (limpo === null) {
          contexto.addIssue({ code: z.ZodIssueCode.custom, message: "escreva o comentário" })
          return z.NEVER
        }
        if (caracteres(limpo) > MAXIMO_COMENTARIO) {
          contexto.addIssue({
            code: z.ZodIssueCode.custom,
            message: `o comentário pode ter até ${MAXIMO_COMENTARIO} caracteres`,
          })
          return z.NEVER
        }
        return limpo
      }),
  })
  .strict()

export type Comentario = z.infer<typeof comentarioSchema>
