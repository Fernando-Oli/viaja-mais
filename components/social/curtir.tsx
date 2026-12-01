"use client"

import { useState } from "react"
import { Heart } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

/**
 * O coração de uma publicação (S08-M-curtir-comentar): alterna a curtida da
 * sessão por POST/DELETE /api/social/posts/<id>/curtida e mostra o total.
 *
 * Otimista: o coração e o total mudam no clique, e o total que a rota devolve
 * (contado depois da escrita) substitui o estimado. No erro, volta ao que era
 * e avisa por `toast()`. Enquanto o pedido está no ar, outro clique é
 * ignorado, para dois pedidos não se cruzarem.
 *
 * O nome acessível (aria-label) é "Curtir, N curtidas", com `aria-pressed` dizendo se a
 * sessão curtiu, como na prévia do feed.
 *
 * @RF10.1 curtir uma publicação · @RF10.2 remover a própria curtida
 */

export type EstadoDaCurtida = { curtidas: number; curti: boolean }

export function BotaoCurtir({ postId, inicial }: { postId: string; inicial: EstadoDaCurtida }) {
  const { toast } = useToast()
  const [estado, setEstado] = useState(inicial)
  const [enviando, setEnviando] = useState(false)

  async function alternar() {
    if (enviando) return
    const antes = estado
    setEstado({ curti: !antes.curti, curtidas: Math.max(0, antes.curtidas + (antes.curti ? -1 : 1)) })
    setEnviando(true)
    try {
      const r = await fetch(`/api/social/posts/${encodeURIComponent(postId)}/curtida`, {
        method: antes.curti ? "DELETE" : "POST",
      })
      if (r.ok) {
        const corpo = (await r.json()) as Partial<EstadoDaCurtida>
        if (typeof corpo.curtidas === "number" && typeof corpo.curti === "boolean") {
          setEstado({ curtidas: corpo.curtidas, curti: corpo.curti })
        }
        return
      }
      setEstado(antes)
      toast(
        r.status === 401
          ? { variant: "destructive", title: "Sua sessão expirou", description: "Entre de novo para curtir." }
          : r.status === 404
            ? { variant: "destructive", title: "Esta publicação não está mais disponível" }
            : { variant: "destructive", title: "Não foi possível curtir agora", description: "Tente de novo em instantes." },
      )
    } catch {
      setEstado(antes)
      toast({ variant: "destructive", title: "Sem conexão com o servidor", description: "Verifique a conexão e tente de novo." })
    } finally {
      setEnviando(false)
    }
  }

  return (
    <button
      type="button"
      aria-pressed={estado.curti}
      aria-label={`Curtir, ${estado.curtidas} ${estado.curtidas === 1 ? "curtida" : "curtidas"}`}
      onClick={() => void alternar()}
      className="inline-flex h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Heart className={cn("h-[22px] w-[22px]", estado.curti && "fill-primary text-primary")} aria-hidden />
      {estado.curtidas}
    </button>
  )
}
