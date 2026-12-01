"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { CheckCircle2, Loader2, Search, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { PostNoFeed } from "./post-no-feed"
import type { PostVisto } from "./post-detalhe-modelo"

/**
 * O feed da rede social (S07-M-feed), no lugar da prévia com dados de exemplo.
 *
 * Duas seções, uma depois da outra, como no Instagram:
 *
 * 1. **Quem você segue** (RF09.8): as publicações da sessão e de quem ela segue
 *    com vínculo aceito — GET /api/social/feed.
 * 2. **Sugestões para você** (RF09.11): quando a primeira acaba, as de perfis
 *    públicos que ela ainda não segue — GET /api/social/feed?secao=sugestoes.
 *
 * Cada seção pagina pelo próprio cursor (12 por página). Um único "Carregar
 * mais" continua a seção da vez: quando a de quem segue chega ao fim, a página
 * seguinte já é a primeira das sugestões. Nada de cliente Supabase aqui: quem
 * decide o que cada um vê é a rota.
 *
 * Estados: carregando, erro (com "Tentar de novo"), sessão vencida, ninguém
 * seguido com publicações (convite a pesquisar pessoas), fim das sugestões.
 * Falha no "Carregar mais" mantém o que já está na tela e avisa por `toast()`.
 *
 * @RF09.8 feed de quem segue · @RF09.11 sugestões do feed
 */

type SecaoDoFeed = "seguindo" | "sugestoes"
type Pagina = { posts: PostVisto[]; proximo: string | null }
type Secao = Pagina & { iniciada: boolean }

type Estado =
  | { tipo: "carregando" }
  | { tipo: "sessao" }
  | { tipo: "erro" }
  | { tipo: "pronto"; seguindo: Secao; sugestoes: Secao }

class SessaoVencida extends Error {}

async function buscar(secao: SecaoDoFeed, cursor: string | null): Promise<Pagina> {
  const busca = new URLSearchParams({ secao })
  if (cursor) busca.set("cursor", cursor)
  const r = await fetch(`/api/social/feed?${busca}`, { cache: "no-store" })
  if (r.status === 401) throw new SessaoVencida()
  if (!r.ok) throw new Error(`feed ${r.status}`)
  return (await r.json()) as Pagina
}

/** Junta a página nova sem repetir: um post publicado entre as páginas pode empurrar outro para a seguinte. */
function juntar(antes: PostVisto[], novos: PostVisto[]): PostVisto[] {
  const vistos = new Set(antes.map((p) => p.id))
  return [...antes, ...novos.filter((p) => !vistos.has(p.id))]
}

const VAZIA: Secao = { posts: [], proximo: null, iniciada: false }

/** A seção de quem segue acabou: as sugestões começam (se ainda não começaram). */
async function completar(seguindo: Secao, sugestoes: Secao): Promise<Secao> {
  if (seguindo.proximo || sugestoes.iniciada) return sugestoes
  const primeira = await buscar("sugestoes", null)
  return { ...primeira, iniciada: true }
}

export function Feed() {
  const { toast } = useToast()
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" })
  const [tentativa, setTentativa] = useState(0)
  const [carregandoMais, setCarregandoMais] = useState(false)
  const ativo = useRef(true)

  useEffect(() => {
    ativo.current = true
    void (async () => {
      try {
        const primeira = await buscar("seguindo", null)
        const seguindo: Secao = { ...primeira, iniciada: true }
        const sugestoes = await completar(seguindo, VAZIA)
        if (ativo.current) setEstado({ tipo: "pronto", seguindo, sugestoes })
      } catch (erro) {
        if (ativo.current) setEstado({ tipo: erro instanceof SessaoVencida ? "sessao" : "erro" })
      }
    })()
    return () => {
      ativo.current = false
    }
  }, [tentativa])

  async function carregarMais() {
    if (estado.tipo !== "pronto") return
    const { seguindo, sugestoes } = estado
    setCarregandoMais(true)
    try {
      let proximoEstado: { seguindo: Secao; sugestoes: Secao }
      if (seguindo.proximo) {
        const pagina = await buscar("seguindo", seguindo.proximo)
        const novaSeguindo: Secao = { posts: juntar(seguindo.posts, pagina.posts), proximo: pagina.proximo, iniciada: true }
        proximoEstado = { seguindo: novaSeguindo, sugestoes: await completar(novaSeguindo, sugestoes) }
      } else if (sugestoes.proximo) {
        const pagina = await buscar("sugestoes", sugestoes.proximo)
        proximoEstado = {
          seguindo,
          sugestoes: { posts: juntar(sugestoes.posts, pagina.posts), proximo: pagina.proximo, iniciada: true },
        }
      } else {
        return
      }
      if (ativo.current) setEstado({ tipo: "pronto", ...proximoEstado })
    } catch (erro) {
      if (erro instanceof SessaoVencida) {
        if (ativo.current) setEstado({ tipo: "sessao" })
        return
      }
      toast({
        variant: "destructive",
        title: "Erro",
        description:
          erro instanceof TypeError
            ? "Não foi possível falar com o servidor. Verifique a conexão e tente de novo."
            : "Não foi possível carregar mais publicações agora. Tente de novo.",
      })
    } finally {
      if (ativo.current) setCarregandoMais(false)
    }
  }

  if (estado.tipo === "carregando") {
    return (
      <div role="status" aria-label="Carregando o feed" className="mx-auto w-full max-w-[640px] space-y-5">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="space-y-3.5 rounded-2xl border border-border bg-card p-4 md:p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="h-11 w-11 rounded-full" />
              <Skeleton className="h-4 w-40" />
            </div>
            <Skeleton className="aspect-square w-full rounded-2xl" />
          </div>
        ))}
      </div>
    )
  }
  if (estado.tipo === "sessao") {
    return (
      <Aviso titulo="Sua sessão expirou.">
        <Button asChild variant="outline" className="h-11 rounded-xl">
          <Link href="/auth/login">Entrar de novo</Link>
        </Button>
      </Aviso>
    )
  }
  if (estado.tipo === "erro") {
    return (
      <Aviso titulo="Não foi possível carregar o feed.">
        <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => {
            setEstado({ tipo: "carregando" })
            setTentativa((t) => t + 1)
          }}
        >
          Tentar de novo
        </Button>
      </Aviso>
    )
  }

  const { seguindo, sugestoes } = estado
  const haMais = !!seguindo.proximo || !!sugestoes.proximo

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-5" aria-busy={carregandoMais}>
      <section aria-labelledby="feed-seguindo" className="space-y-5">
        <h2 id="feed-seguindo" className="sr-only">
          Publicações de quem você segue
        </h2>
        {seguindo.posts.map((post) => (
          <PostNoFeed key={post.id} post={post} />
        ))}
        {!seguindo.proximo &&
          (seguindo.posts.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-4 py-8 text-center">
              <Users className="h-10 w-10 text-muted-foreground" aria-hidden />
              <p className="font-semibold text-foreground">Você ainda não segue ninguém com publicações</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                Quando as pessoas que você segue publicarem, as publicações aparecem aqui.
              </p>
              <Button asChild variant="outline" className="h-11 rounded-xl">
                <Link href="/pesquisar">
                  <Search className="h-4 w-4" aria-hidden />
                  Pesquisar pessoas
                </Link>
              </Button>
            </div>
          ) : (
            <p className="flex items-center justify-center gap-2 py-2 text-sm font-medium text-muted-foreground">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              Você já viu tudo de quem segue
            </p>
          ))}
      </section>

      {sugestoes.iniciada && (
        <section aria-labelledby="feed-sugestoes" className="space-y-5">
          <h2 id="feed-sugestoes" className="text-lg font-semibold">
            Sugestões para você
          </h2>
          {sugestoes.posts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma sugestão por agora. Volte mais tarde.</p>
          ) : (
            sugestoes.posts.map((post) => <PostNoFeed key={post.id} post={post} />)
          )}
        </section>
      )}

      {haMais && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl"
            disabled={carregandoMais}
            onClick={() => void carregarMais()}
          >
            {carregandoMais ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Carregar mais
          </Button>
        </div>
      )}
    </div>
  )
}

function Aviso({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div role="alert" className="mx-auto max-w-[640px] space-y-3 rounded-2xl border border-border bg-card p-6 text-center">
      <p className="text-lg font-semibold">{titulo}</p>
      <div className="flex flex-col items-center gap-3">{children}</div>
    </div>
  )
}
