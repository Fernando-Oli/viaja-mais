"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Loader2, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import ConfirmModal from "@/components/ui/confirm-modal"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { AvatarDaPessoa } from "./marcar-pessoas"
import { dataDaPublicacao, mensagemDoServidor, nomeDe, type ComentarioVisto, type CorpoDeErro } from "./post-detalhe-modelo"

/**
 * A seção "Comentários" do detalhe de uma publicação (S08-M-curtir-comentar).
 *
 * - Lê por GET /api/social/posts/<id>/comentarios, 20 por página, do mais
 *   recente ao mais antigo; "Carregar mais" segue o cursor.
 * - Escrever: o campo conta até 500 caracteres e "Publicar" fica desabilitado
 *   com o texto vazio ou acima do limite. O comentário novo entra no topo.
 * - Excluir: para quem escreveu o comentário e para a autora da publicação
 *   (`pode_excluir`, decidido pela rota), sempre com `ConfirmModal`.
 * - Cada mudança no total sobe por `aoMudarTotal`, para o contador do
 *   detalhe acompanhar.
 *
 * Chegando por /feed/<id>#comentarios (o balão do feed), a seção rola até a
 * vista quando monta, porque ela só existe depois que a publicação carrega.
 *
 * @RF10.3 comentar uma publicação · @RF10.4 excluir o próprio comentário
 */

const MAXIMO = 500

type Estado =
  | { tipo: "carregando" }
  | { tipo: "erro" }
  | { tipo: "pronto"; comentarios: ComentarioVisto[]; proximo: string | null }

type Pagina = { comentarios: ComentarioVisto[]; proximo: string | null }

const caracteres = (texto: string) => [...texto].length

function lerPagina(corpo: unknown): Pagina {
  const { comentarios, proximo } = (corpo ?? {}) as Partial<Pagina>
  return { comentarios: Array.isArray(comentarios) ? comentarios : [], proximo: typeof proximo === "string" ? proximo : null }
}

export function Comentarios({
  postId,
  total,
  aoMudarTotal,
}: {
  postId: string
  total: number
  aoMudarTotal: (diferenca: number) => void
}) {
  const { toast } = useToast()
  const endereco = `/api/social/posts/${encodeURIComponent(postId)}/comentarios`
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" })
  const [tentativa, setTentativa] = useState(0)
  const [texto, setTexto] = useState("")
  const [enviando, setEnviando] = useState(false)
  const [carregandoMais, setCarregandoMais] = useState(false)
  const [aExcluir, setAExcluir] = useState<ComentarioVisto | null>(null)
  const secao = useRef<HTMLElement>(null)

  useEffect(() => {
    if (window.location.hash === "#comentarios") secao.current?.scrollIntoView({ block: "start" })
  }, [])

  useEffect(() => {
    let ativo = true
    void (async () => {
      try {
        const r = await fetch(endereco, { cache: "no-store" })
        if (!r.ok) throw new Error(String(r.status))
        const pagina = lerPagina(await r.json())
        if (ativo) setEstado({ tipo: "pronto", ...pagina })
      } catch {
        if (ativo) setEstado({ tipo: "erro" })
      }
    })()
    return () => {
      ativo = false
    }
  }, [endereco, tentativa])

  function avisarFalha(status: number, corpo: CorpoDeErro, acao: "comentar" | "excluir") {
    if (status === 401) {
      toast({ variant: "destructive", title: "Sua sessão expirou", description: `Entre de novo para ${acao}.` })
    } else if (status === 403 && corpo.codigo === "sem_username") {
      toast({ variant: "destructive", title: "Escolha um nome de usuário", description: "Sem ele, ninguém encontra quem comentou." })
    } else if (status === 403) {
      toast({ variant: "destructive", title: "Sem permissão", description: "Só quem escreveu ou a autora da publicação pode excluir." })
    } else if (status === 404) {
      toast({ variant: "destructive", title: "Não está mais disponível", description: "A publicação ou o comentário foi removido." })
    } else {
      toast({
        variant: "destructive",
        title: acao === "comentar" ? "Não foi possível comentar" : "Não foi possível excluir",
        description: mensagemDoServidor(corpo) ?? "Tente de novo em instantes.",
      })
    }
  }

  async function publicar() {
    const limpo = texto.trim()
    if (!limpo || caracteres(limpo) > MAXIMO || enviando) return
    setEnviando(true)
    try {
      const r = await fetch(endereco, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: limpo }),
      })
      const corpo = (await r.json().catch(() => ({}))) as CorpoDeErro & { comentario?: ComentarioVisto }
      if (r.status === 201 && corpo.comentario) {
        const novo = corpo.comentario
        setEstado((antes) => (antes.tipo === "pronto" ? { ...antes, comentarios: [novo, ...antes.comentarios] } : antes))
        // Só limpa se o campo ainda tem o que foi enviado: o que se digitou enquanto o pedido estava no ar fica.
        setTexto((atual) => (atual.trim() === limpo ? "" : atual))
        aoMudarTotal(1)
        return
      }
      avisarFalha(r.status, corpo, "comentar")
    } catch {
      toast({ variant: "destructive", title: "Sem conexão com o servidor", description: "Verifique a conexão e tente de novo." })
    } finally {
      setEnviando(false)
    }
  }

  async function excluir(comentario: ComentarioVisto) {
    try {
      const r = await fetch(`${endereco}/${encodeURIComponent(comentario.id)}`, { method: "DELETE" })
      if (r.ok || r.status === 404) {
        setEstado((antes) =>
          antes.tipo === "pronto" ? { ...antes, comentarios: antes.comentarios.filter((c) => c.id !== comentario.id) } : antes,
        )
        aoMudarTotal(-1)
        toast({ title: "Comentário excluído" })
        return
      }
      avisarFalha(r.status, (await r.json().catch(() => ({}))) as CorpoDeErro, "excluir")
    } catch {
      toast({ variant: "destructive", title: "Sem conexão com o servidor", description: "Verifique a conexão e tente de novo." })
    }
  }

  async function carregarMais() {
    if (estado.tipo !== "pronto" || !estado.proximo) return
    setCarregandoMais(true)
    try {
      const r = await fetch(`${endereco}?cursor=${encodeURIComponent(estado.proximo)}`, { cache: "no-store" })
      if (!r.ok) throw new Error(String(r.status))
      const pagina = lerPagina(await r.json())
      setEstado((antes) => {
        if (antes.tipo !== "pronto") return antes
        const vistos = new Set(antes.comentarios.map((c) => c.id))
        return {
          tipo: "pronto",
          comentarios: [...antes.comentarios, ...pagina.comentarios.filter((c) => !vistos.has(c.id))],
          proximo: pagina.proximo,
        }
      })
    } catch {
      toast({ variant: "destructive", title: "Não foi possível carregar mais comentários", description: "Tente de novo." })
    } finally {
      setCarregandoMais(false)
    }
  }

  const tamanho = caracteres(texto.trim())
  const passou = tamanho > MAXIMO

  return (
    <section
      id="comentarios"
      ref={secao}
      aria-labelledby="titulo-comentarios"
      className="scroll-mt-24 space-y-4 rounded-2xl border border-border bg-card p-4 md:p-5"
    >
      <h2 id="titulo-comentarios" className="text-base font-semibold">
        Comentários ({total})
      </h2>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          void publicar()
        }}
      >
        <label htmlFor="novo-comentario" className="sr-only">
          Escreva um comentário
        </label>
        <Textarea
          id="novo-comentario"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Escreva um comentário"
          rows={2}
          aria-describedby="contador-comentario"
          aria-invalid={passou}
          className="min-h-12 rounded-xl"
        />
        <div className="flex items-center justify-between gap-3">
          <span id="contador-comentario" className={passou ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>
            {tamanho}/{MAXIMO}
          </span>
          <Button type="submit" className="h-11 rounded-xl px-5" disabled={enviando || tamanho === 0 || passou}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Publicar
          </Button>
        </div>
      </form>

      {estado.tipo === "carregando" ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Carregando os comentários…
        </p>
      ) : estado.tipo === "erro" ? (
        <div role="alert" className="space-y-2 text-sm">
          <p className="text-destructive">Não foi possível carregar os comentários.</p>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl"
            onClick={() => {
              setEstado({ tipo: "carregando" })
              setTentativa((t) => t + 1)
            }}
          >
            Tentar de novo
          </Button>
        </div>
      ) : estado.comentarios.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum comentário ainda.</p>
      ) : (
        <ul aria-label="Comentários" className="space-y-4">
          {estado.comentarios.map((c) => {
            const quando = dataDaPublicacao(c.created_at)
            return (
              <li key={c.id} className="flex gap-3">
                <Link href={`/u/${encodeURIComponent(c.autor.username)}`} className="shrink-0" tabIndex={-1} aria-hidden>
                  <AvatarDaPessoa pessoa={c.autor} className="h-9 w-9" />
                </Link>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-sm break-words whitespace-pre-line">
                    <Link href={`/u/${encodeURIComponent(c.autor.username)}`} className="font-semibold hover:underline">
                      {nomeDe(c.autor)}
                    </Link>{" "}
                    {c.texto}
                  </p>
                  {quando && (
                    <p className="text-xs font-medium text-muted-foreground">
                      <time dateTime={c.created_at}>{quando}</time>
                    </p>
                  )}
                </div>
                {c.pode_excluir && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 shrink-0 rounded-xl text-muted-foreground hover:text-destructive"
                    aria-label={`Excluir o comentário de @${c.autor.username}`}
                    onClick={() => setAExcluir(c)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {estado.tipo === "pronto" && estado.proximo && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={carregandoMais} onClick={() => void carregarMais()}>
            {carregandoMais ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Carregar mais comentários
          </Button>
        </div>
      )}

      <ConfirmModal
        open={aExcluir !== null}
        onOpenChange={(aberto) => !aberto && setAExcluir(null)}
        title="Excluir este comentário?"
        description="Ele sai da publicação para todo mundo. Não dá para desfazer."
        confirmText="Excluir"
        variant="destructive"
        onConfirm={() => {
          const alvo = aExcluir
          setAExcluir(null)
          if (alvo) void excluir(alvo)
        }}
      />
    </section>
  )
}
