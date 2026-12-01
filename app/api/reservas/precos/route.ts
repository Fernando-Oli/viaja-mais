import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { envServidor } from "@/lib/env"
import { naoAutenticado, respostaDeErro, respostaInvalida } from "@/lib/http"
import { exigirLimite, LIMITES } from "@/lib/seguranca/limite"
import { consultaDePrecoSchema } from "@/lib/schemas/precos"
import { lerHoteis, lerVoos, parametrosDeHoteis, parametrosDeVoos } from "@/lib/reservas/precos"
import { PRAZO_SERPAPI_MS, consultarSerpApi, precosIndisponiveis } from "@/lib/reservas/serpapi"

/**
 * Preços de voos e de hotéis do Google, pela SerpApi, para o painel de
 * Reservas. Segue o molde de `app/api/roteiros/gerar/route.ts`.
 *
 * Consulta e devolve; **não grava nada**. A Avori não vende nem reserva: a
 * tela mostra o preço e os links levam a pessoa ao site da empresa.
 *
 * Sem `params` e sem `exigirMembro`: a consulta não é de recurso de ninguém,
 * então não há quem autorizar. O controle é sessão + limite por usuário,
 * porque cada busca gasta uma das buscas do plano da SerpApi.
 *
 * Ordem: sessão → zod (payload inválido não gasta tentativa) → limite → chave
 * → SerpApi.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

// A espera pela SerpApi é cortada em 15 s; a função vive um pouco mais para
// responder o 504 em vez de ser morta pela plataforma.
export const maxDuration = 30

export async function POST(request: Request) {
  const prazo = AbortSignal.timeout(PRAZO_SERPAPI_MS)
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw naoAutenticado()

    const analise = consultaDePrecoSchema.safeParse(await request.json().catch(() => null))
    if (!analise.success) return respostaInvalida(analise.error.flatten())

    await exigirLimite(supabase, LIMITES.precos)

    const chave = envServidor().SERPAPI_API_KEY
    if (!chave) {
      // A mensagem é para quem configura o deploy; a pessoa vê só "indisponível".
      console.error("[precos] SERPAPI_API_KEY não configurada")
      throw precosIndisponiveis()
    }

    // Campo a campo, do resultado do zod: nada do corpo chega à SerpApi sem passar pelo schema.
    const consulta = analise.data
    const corpo =
      consulta.tipo === "voos"
        ? { voos: lerVoos(await consultarSerpApi(parametrosDeVoos(consulta), chave, prazo)) }
        : { hoteis: lerHoteis(await consultarSerpApi(parametrosDeHoteis(consulta), chave, prazo), consulta.destino) }

    return NextResponse.json(corpo, { headers: { "Cache-Control": "private, no-store" } })
  } catch (erro) {
    return respostaDeErro(erro)
  }
}
