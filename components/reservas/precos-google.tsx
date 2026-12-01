"use client"

import { useState, type ReactNode } from "react"
import { ExternalLink, Loader2, Star } from "lucide-react"
import { Button } from "@/components/ui/button"
import { codigoDoAeroporto, dataValida } from "@/lib/reservas/links"
import type { OpcaoDeHotel, PrecosDeVoo } from "@/lib/reservas/precos"

/**
 * Preços do Google Flights e do Google Hotels dentro do painel de Reservas,
 * pela rota `/api/reservas/precos` (SerpApi no servidor).
 *
 * Cada consulta gasta uma busca do plano da SerpApi, então só sai no clique.
 * Trocar qualquer campo esconde o resultado anterior, que era de outra busca.
 * Se a consulta falha, os links das empresas continuam logo abaixo.
 *
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 */

type Estado<T> = { chave: string; tipo: "carregando" } | { chave: string; tipo: "pronto"; dados: T } | { chave: string; tipo: "erro"; mensagem: string }

const MENSAGEM_GENERICA = "Não foi possível consultar os preços agora. Tente de novo em instantes."

/** A mensagem que a rota mandou; no 400, a primeira explicação do zod. */
async function mensagemDeErro(resposta: Response): Promise<string> {
  const corpo: { error?: string; detalhes?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } } = await resposta
    .json()
    .catch(() => ({}))
  if (resposta.status === 400) {
    const detalhe = Object.values(corpo.detalhes?.fieldErrors ?? {}).flat()[0] ?? corpo.detalhes?.formErrors?.[0]
    if (detalhe) return `Confira a busca: ${detalhe}.`
  }
  return corpo.error || MENSAGEM_GENERICA
}

function ConsultaDePreco<T>({
  titulo,
  descricao,
  corpo,
  ler,
  children,
}: {
  titulo: string
  descricao: string
  corpo: Record<string, unknown>
  ler: (json: Record<string, unknown>) => T
  children: (dados: T) => ReactNode
}) {
  const chave = JSON.stringify(corpo)
  const [estado, setEstado] = useState<Estado<T> | null>(null)
  const atual = estado?.chave === chave ? estado : null

  async function consultar() {
    setEstado({ chave, tipo: "carregando" })
    try {
      const resposta = await fetch("/api/reservas/precos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: chave,
      })
      if (!resposta.ok) {
        setEstado({ chave, tipo: "erro", mensagem: await mensagemDeErro(resposta) })
        return
      }
      setEstado({ chave, tipo: "pronto", dados: ler(await resposta.json()) })
    } catch {
      setEstado({ chave, tipo: "erro", mensagem: MENSAGEM_GENERICA })
    }
  }

  return (
    <div role="region" aria-label={titulo} className="space-y-3 rounded-2xl bg-card p-4 text-foreground md:p-5">
      <div className="space-y-1">
        <h3 className="text-base font-semibold">{titulo}</h3>
        <p className="text-sm text-muted-foreground">{descricao}</p>
      </div>

      {!atual || atual.tipo === "carregando" ? (
        <Button type="button" onClick={consultar} disabled={atual?.tipo === "carregando"} aria-busy={atual?.tipo === "carregando"}>
          {atual?.tipo === "carregando" ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
              Consultando preços…
            </>
          ) : (
            "Ver preços"
          )}
        </Button>
      ) : null}

      {atual?.tipo === "erro" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            {atual.mensagem}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={consultar}>
            Tentar de novo
          </Button>
        </div>
      ) : null}

      {atual?.tipo === "pronto" ? children(atual.dados) : null}
    </div>
  )
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

function Logo({ src }: { src: string | null }) {
  if (!src) return <span className="h-7 w-7 shrink-0 rounded-full bg-muted" aria-hidden />
  // eslint-disable-next-line @next/next/no-img-element -- logo externo da companhia, vindo da resposta da busca
  return <img src={src} alt="" width={28} height={28} loading="lazy" referrerPolicy="no-referrer" className="h-7 w-7 shrink-0 object-contain" />
}

// --- Voos ------------------------------------------------------------------

export type BuscaDeVooNaTela = { origem: string; destino: string; ida: string; volta: string; adultos: string }

/** O corpo da consulta, ou `null` quando a busca ainda não serve para a SerpApi (que exige sigla). */
export function corpoDeVoo(v: BuscaDeVooNaTela): Record<string, unknown> | null {
  const origem = codigoDoAeroporto(v.origem)
  const destino = codigoDoAeroporto(v.destino)
  const adultos = Number(v.adultos)
  const volta = v.volta.trim()
  if (!origem || !destino || origem === destino || !dataValida(v.ida)) return null
  if (volta && (!dataValida(volta) || volta < v.ida)) return null
  if (!Number.isInteger(adultos) || adultos < 1 || adultos > 9) return null
  return { tipo: "voos", origem, destino, ida: v.ida, ...(volta ? { volta } : {}), adultos }
}

const NIVEL_EM_FRASE = {
  "abaixo do normal": "estão abaixo do normal",
  normal: "estão dentro do normal",
  "acima do normal": "estão acima do normal",
} as const

export function PrecosDeVoos({ voo, linkGoogle }: { voo: BuscaDeVooNaTela; linkGoogle?: string }) {
  const corpo = corpoDeVoo(voo)
  if (!corpo) return null
  const adultos = Number(voo.adultos)

  return (
    <ConsultaDePreco
      titulo="Preços no Google Flights"
      descricao={`Total para ${plural(adultos, "adulto", "adultos")}, ${voo.volta ? "ida e volta" : "só ida"}, com taxas. O valor pode mudar no site da companhia.`}
      corpo={corpo}
      ler={(json) => json.voos as PrecosDeVoo}
    >
      {({ opcoes, nivel, faixaTipica }) => (
        <>
          {opcoes.length === 0 ? (
            <p role="status" className="text-sm text-muted-foreground">
              O Google Flights não encontrou voos para essa busca.
            </p>
          ) : (
            <ul className="space-y-2">
              {opcoes.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border px-4 py-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Logo src={o.logo} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{o.companhia}</p>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium tabular-nums text-foreground">
                          {o.saida} {o.origem} → {o.chegada}
                          {o.diasDepois > 0 ? <sup aria-label={`chega ${plural(o.diasDepois, "dia", "dias")} depois`}>+{o.diasDepois}</sup> : null}{" "}
                          {o.destino}
                        </span>
                        {" · "}
                        {o.duracao}
                        {" · "}
                        {o.paradas === 0 ? "Direto" : `${plural(o.paradas, "parada", "paradas")} (${o.escalas.join(", ")})`}
                      </p>
                    </div>
                  </div>
                  <p className="text-base font-semibold tabular-nums">{o.preco}</p>
                </li>
              ))}
            </ul>
          )}
          {nivel && faixaTipica ? (
            <p className="text-sm text-muted-foreground">
              Para essas datas, os preços {NIVEL_EM_FRASE[nivel]}: o Google considera típico de {faixaTipica[0]} a {faixaTipica[1]}.
            </p>
          ) : null}
          {linkGoogle ? (
            <a
              href={linkGoogle}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              Ver todas as opções e comprar no Google Flights
              <span className="sr-only"> (abre em nova aba)</span>
              <ExternalLink className="h-4 w-4" aria-hidden />
            </a>
          ) : null}
        </>
      )}
    </ConsultaDePreco>
  )
}

// --- Hotéis ----------------------------------------------------------------

export type BuscaDeHotelNaTela = { destino: string; entrada: string; saida: string; adultos: string }

export function corpoDeHotel(h: BuscaDeHotelNaTela): Record<string, unknown> | null {
  const destino = h.destino.trim()
  const adultos = Number(h.adultos)
  if (!destino || !dataValida(h.entrada) || !dataValida(h.saida) || h.saida <= h.entrada) return null
  if (!Number.isInteger(adultos) || adultos < 1 || adultos > 9) return null
  return { tipo: "hoteis", destino: destino.slice(0, 100), entrada: h.entrada, saida: h.saida, adultos }
}

const noites = (entrada: string, saida: string) => Math.round((Date.parse(`${saida}T00:00:00Z`) - Date.parse(`${entrada}T00:00:00Z`)) / 86_400_000)

function Hotel({ hotel }: { hotel: OpcaoDeHotel }) {
  return (
    <li className="flex gap-3 rounded-xl border border-border p-3">
      {hotel.imagem ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto externa do hotel, vinda da resposta da busca
        <img src={hotel.imagem} alt="" width={72} height={72} loading="lazy" referrerPolicy="no-referrer" className="h-18 w-18 shrink-0 rounded-lg object-cover" />
      ) : null}
      <div className="min-w-0 flex-1 space-y-1">
        <a
          href={hotel.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {hotel.nome}
          <span className="sr-only"> (abre em nova aba)</span>
        </a>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {hotel.estrelas ? <span>{plural(hotel.estrelas, "estrela", "estrelas")}</span> : null}
          {hotel.nota ? (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Star className="h-3.5 w-3.5 fill-current text-primary" aria-hidden />
              <span className="sr-only">Nota </span>
              {hotel.nota}
            </span>
          ) : null}
          {hotel.avaliacoes ? <span>{hotel.avaliacoes}</span> : null}
        </p>
        <p className="text-sm">
          {hotel.diaria ? (
            <>
              <span className="font-semibold tabular-nums">{hotel.diaria}</span> por noite
            </>
          ) : null}
          {hotel.diaria && hotel.total ? " · " : null}
          {hotel.total ? <span className="tabular-nums">{hotel.total} no total</span> : null}
        </p>
      </div>
    </li>
  )
}

export function PrecosDeHoteis({ hotel }: { hotel: BuscaDeHotelNaTela }) {
  const corpo = corpoDeHotel(hotel)
  if (!corpo) return null
  const adultos = Number(hotel.adultos)

  return (
    <ConsultaDePreco
      titulo="Preços no Google Hotels"
      descricao={`Para ${plural(adultos, "hóspede", "hóspedes")} e ${plural(noites(hotel.entrada, hotel.saida), "noite", "noites")}. O valor pode mudar no site de reserva.`}
      corpo={corpo}
      ler={(json) => json.hoteis as OpcaoDeHotel[]}
    >
      {(hoteis) =>
        hoteis.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            O Google Hotels não encontrou hospedagem com preço para essas datas.
          </p>
        ) : (
          <ul className="grid gap-2 md:grid-cols-2">
            {hoteis.map((h) => (
              <Hotel key={h.id} hotel={h} />
            ))}
          </ul>
        )
      }
    </ConsultaDePreco>
  )
}
