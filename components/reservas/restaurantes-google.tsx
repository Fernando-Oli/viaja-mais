"use client"

import { useState } from "react"
import { Loader2, Star } from "lucide-react"
import { Button } from "@/components/ui/button"
import { consultaDeRestaurantes, type LugarDoGoogle } from "@/lib/lugares/google"
import { buscarLugaresNoGoogle } from "@/lib/lugares/places-navegador"

/**
 * Restaurantes do destino com nota, avaliações e faixa de preço do Google
 * Maps, dentro da aba Restaurantes do painel de Reservas.
 *
 * A busca é paga por chamada, então só sai no clique. Trocar o destino ou o
 * tipo esconde a lista anterior, que era de outra busca.
 *
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

type Estado =
  | { consulta: string; tipo: "carregando" }
  | { consulta: string; tipo: "lista"; lugares: LugarDoGoogle[] }
  | { consulta: string; tipo: "erro" }

/**
 * Atribuição exigida pela política da Places API para dados mostrados fora de um
 * mapa do Google: o texto "Google Maps" exato, sem tradução e sem quebra, em
 * Roboto 400 e numa das cores permitidas.
 */
function AtribuicaoGoogleMaps() {
  return (
    <p className="text-right">
      <span
        translate="no"
        style={{ fontFamily: "Roboto, Arial, sans-serif", fontWeight: 400, color: "#5E5E5E", whiteSpace: "nowrap" }}
        className="text-sm"
      >
        Google Maps
      </span>
    </p>
  )
}

function Restaurante({ lugar }: { lugar: LugarDoGoogle }) {
  return (
    <li className="space-y-1 rounded-xl border border-border px-4 py-3">
      <a
        href={lugar.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {lugar.nome}
        <span className="sr-only"> (abre no Google Maps, em nova aba)</span>
      </a>
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {lugar.nota ? (
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Star className="h-3.5 w-3.5 fill-current text-primary" aria-hidden />
            <span className="sr-only">Nota </span>
            {lugar.nota}
          </span>
        ) : (
          <span>Sem nota</span>
        )}
        {lugar.avaliacoes ? <span>{lugar.avaliacoes}</span> : null}
        {lugar.preco ? (
          <span>
            <span aria-hidden>{lugar.preco.simbolo}</span>
            <span className="sr-only">Preço {lugar.preco.descricao}</span>
          </span>
        ) : null}
        {lugar.fechadoTemporariamente ? <span className="font-medium text-destructive">Fechado temporariamente</span> : null}
      </p>
      {lugar.endereco ? <p className="text-xs text-muted-foreground">{lugar.endereco}</p> : null}
    </li>
  )
}

export function RestaurantesGoogle({ destino, tipo }: { destino: string; tipo: string }) {
  const { consulta } = consultaDeRestaurantes({ destino, tipo })
  const [estado, setEstado] = useState<Estado | null>(null)

  // Busca inválida: a região de links já diz o que falta.
  if (!consulta) return null
  // O estado guardado é de outra busca (destino ou tipo mudaram): não vale mais.
  const atual = estado?.consulta === consulta ? estado : null

  async function buscar(texto: string) {
    setEstado({ consulta: texto, tipo: "carregando" })
    try {
      const lugares = await buscarLugaresNoGoogle(texto)
      setEstado({ consulta: texto, tipo: "lista", lugares })
    } catch (erro) {
      console.error("[places] busca de restaurantes falhou:", erro instanceof Error ? erro.message : erro)
      setEstado({ consulta: texto, tipo: "erro" })
    }
  }

  return (
    <div role="region" aria-label="Restaurantes no Google" className="space-y-3 rounded-2xl bg-card p-4 text-foreground md:p-5">
      <div className="space-y-1">
        <h3 className="text-base font-semibold">Restaurantes no Google</h3>
        <p className="text-sm text-muted-foreground">Nota, avaliações e faixa de preço, sem sair da Avori.</p>
      </div>

      {!atual || atual.tipo === "carregando" ? (
        <Button type="button" onClick={() => buscar(consulta)} disabled={atual?.tipo === "carregando"} aria-busy={atual?.tipo === "carregando"}>
          {atual?.tipo === "carregando" ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
              Consultando o Google…
            </>
          ) : (
            "Ver restaurantes no Google"
          )}
        </Button>
      ) : null}

      {atual?.tipo === "erro" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            Não foi possível consultar o Google agora.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => buscar(consulta)}>
            Tentar de novo
          </Button>
        </div>
      ) : null}

      {atual?.tipo === "lista" ? (
        <>
          {atual.lugares.length === 0 ? (
            <p role="status" className="text-sm text-muted-foreground">
              O Google não encontrou restaurantes para essa busca.
            </p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {atual.lugares.map((l) => (
                <Restaurante key={l.id} lugar={l} />
              ))}
            </ul>
          )}
          <AtribuicaoGoogleMaps />
        </>
      ) : null}
    </div>
  )
}
