"use client"

import { useState } from "react"
import { BedDouble, CalendarDays, ExternalLink, MapPin, Plane, Users, Utensils } from "lucide-react"
import {
  AEROPORTOS,
  TIPOS_DE_COZINHA,
  dataValida,
  linksDeHotel,
  linksDeRestaurante,
  linksDeVoo,
  rotuloDoAeroporto,
  type LinksDaBusca,
} from "@/lib/reservas/links"
import { cn } from "@/lib/utils"
import { RestaurantesGoogle } from "@/components/reservas/restaurantes-google"
import { PrecosDeHoteis, PrecosDeVoos } from "@/components/reservas/precos-google"

/**
 * Painel de Reservas: monta a busca de voos, hotéis e restaurantes e leva a
 * pessoa ao site de cada empresa, em nova aba. A Avori não vende e não
 * reserva: a compra acontece no site de destino. Os links aparecem conforme
 * os campos são preenchidos, sem botão de busca e sem nenhuma requisição.
 * Acima deles, os preços do Google Flights e do Google Hotels (RF07.9) e os
 * restaurantes do Google (RF08.8) só são consultados no clique, porque cada
 * busca é cobrada.
 *
 * @RF07.8 abrir a busca de voos e hotéis nos sites das empresas
 * @RF07.9 consultar preços de voos e hotéis dentro da Avori
 * @RF08.7 abrir recomendações de restaurantes do destino
 * @RF08.8 ver restaurantes do destino com nota e faixa de preço do Google
 */

type Aba = "voos" | "hoteis" | "restaurantes"

const ABAS = [
  ["voos", "Voos", Plane],
  ["hoteis", "Hotéis", BedDouble],
  ["restaurantes", "Restaurantes", Utensils],
] as const

/** Destino e datas que chegam pela URL (vindos da viagem); só o que é válido entra. */
export type BuscaInicial = { destino?: string; ida?: string; volta?: string }

function Campo({
  id,
  rotulo,
  icone: Icone,
  children,
}: {
  id: string
  rotulo: string
  icone: typeof MapPin
  children: React.ReactNode
}) {
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <label htmlFor={id} className="text-xs font-medium">
        {rotulo}
      </label>
      <div className="flex h-13 items-center gap-2 rounded-xl bg-card px-3.5 text-foreground">
        <Icone className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />
        {children}
      </div>
    </div>
  )
}

const ENTRADA = "min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none"

export function PlanejarReservas({ inicial = {} }: { inicial?: BuscaInicial }) {
  const [aba, setAba] = useState<Aba>("voos")
  const ida0 = dataValida(inicial.ida ?? "") ? inicial.ida! : ""
  const volta0 = dataValida(inicial.volta ?? "") ? inicial.volta! : ""
  const destino0 = (inicial.destino ?? "").slice(0, 100)

  const [voo, setVoo] = useState({ origem: "", destino: destino0, ida: ida0, volta: volta0, adultos: "1" })
  const [hotel, setHotel] = useState({ destino: destino0, entrada: ida0, saida: volta0, adultos: "2", quartos: "1" })
  const [restaurante, setRestaurante] = useState({ destino: destino0, tipo: TIPOS_DE_COZINHA[0].id })

  let resultado: LinksDaBusca
  let titulo = "Onde ver os preços"
  let rodape = "A Avori não vende nem cobra: você sai daqui para o site da empresa, e preço e disponibilidade são de lá."
  if (aba === "voos") {
    resultado = linksDeVoo({ ...voo, adultos: Number(voo.adultos) })
  } else if (aba === "hoteis") {
    resultado = linksDeHotel({ ...hotel, adultos: Number(hotel.adultos), quartos: Number(hotel.quartos) })
  } else {
    resultado = linksDeRestaurante(restaurante)
    titulo = "Onde ver os restaurantes"
    rodape = "Você sai da Avori para o site de cada serviço, que mostra avaliações, fotos e horários."
  }

  return (
    <section aria-label="Planejar voos, hotéis e restaurantes" className="flex overflow-hidden rounded-3xl bg-primary text-primary-foreground">
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-5 md:p-7">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold leading-tight md:text-[28px]">Compare voos, hotéis e restaurantes.</h2>
          <p className="text-sm">A Avori mostra os preços do Google e abre o site de cada empresa com a busca já preenchida. A compra é lá.</p>
        </div>

        <div role="tablist" aria-label="O que buscar" className="flex flex-wrap gap-2">
          {ABAS.map(([v, r, Icone]) => (
            <button
              key={v}
              id={`aba-${v}`}
              type="button"
              role="tab"
              aria-selected={aba === v}
              aria-controls="painel-planejar"
              onClick={() => setAba(v)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm",
                aba === v ? "bg-primary-foreground font-semibold text-foreground" : "border border-primary-foreground/40 font-medium",
              )}
            >
              <Icone className="h-[18px] w-[18px]" aria-hidden />
              {r}
            </button>
          ))}
        </div>

        <div id="painel-planejar" role="tabpanel" aria-labelledby={`aba-${aba}`} className="space-y-4">
          {aba === "voos" ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Campo id="voo-origem" rotulo="De" icone={MapPin}>
                <input
                  id="voo-origem"
                  list="aeroportos"
                  autoComplete="off"
                  placeholder="Ex.: São Paulo (GRU)"
                  value={voo.origem}
                  onChange={(e) => setVoo({ ...voo, origem: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
              <Campo id="voo-destino" rotulo="Para" icone={MapPin}>
                <input
                  id="voo-destino"
                  list="aeroportos"
                  autoComplete="off"
                  placeholder="Ex.: Lisboa (LIS)"
                  value={voo.destino}
                  onChange={(e) => setVoo({ ...voo, destino: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
              <Campo id="voo-ida" rotulo="Ida" icone={CalendarDays}>
                <input id="voo-ida" type="date" value={voo.ida} onChange={(e) => setVoo({ ...voo, ida: e.target.value })} className={ENTRADA} />
              </Campo>
              <Campo id="voo-volta" rotulo="Volta (opcional)" icone={CalendarDays}>
                <input id="voo-volta" type="date" value={voo.volta} onChange={(e) => setVoo({ ...voo, volta: e.target.value })} className={ENTRADA} />
              </Campo>
              <Campo id="voo-passageiros" rotulo="Passageiros" icone={Users}>
                <input
                  id="voo-passageiros"
                  type="number"
                  min={1}
                  max={9}
                  inputMode="numeric"
                  value={voo.adultos}
                  onChange={(e) => setVoo({ ...voo, adultos: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
              <datalist id="aeroportos">
                {AEROPORTOS.map((a) => (
                  <option key={a.codigo} value={rotuloDoAeroporto(a)} />
                ))}
              </datalist>
            </div>
          ) : null}

          {aba === "hoteis" ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Campo id="hotel-destino" rotulo="Destino" icone={MapPin}>
                <input
                  id="hotel-destino"
                  autoComplete="off"
                  placeholder="Ex.: Lisboa"
                  value={hotel.destino}
                  onChange={(e) => setHotel({ ...hotel, destino: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
              <Campo id="hotel-entrada" rotulo="Entrada" icone={CalendarDays}>
                <input id="hotel-entrada" type="date" value={hotel.entrada} onChange={(e) => setHotel({ ...hotel, entrada: e.target.value })} className={ENTRADA} />
              </Campo>
              <Campo id="hotel-saida" rotulo="Saída" icone={CalendarDays}>
                <input id="hotel-saida" type="date" value={hotel.saida} onChange={(e) => setHotel({ ...hotel, saida: e.target.value })} className={ENTRADA} />
              </Campo>
              <Campo id="hotel-hospedes" rotulo="Hóspedes" icone={Users}>
                <input
                  id="hotel-hospedes"
                  type="number"
                  min={1}
                  max={9}
                  inputMode="numeric"
                  value={hotel.adultos}
                  onChange={(e) => setHotel({ ...hotel, adultos: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
              <Campo id="hotel-quartos" rotulo="Quartos" icone={BedDouble}>
                <input
                  id="hotel-quartos"
                  type="number"
                  min={1}
                  max={9}
                  inputMode="numeric"
                  value={hotel.quartos}
                  onChange={(e) => setHotel({ ...hotel, quartos: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
            </div>
          ) : null}

          {aba === "restaurantes" ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Campo id="restaurante-destino" rotulo="Destino" icone={MapPin}>
                <input
                  id="restaurante-destino"
                  autoComplete="off"
                  placeholder="Ex.: Lisboa"
                  value={restaurante.destino}
                  onChange={(e) => setRestaurante({ ...restaurante, destino: e.target.value })}
                  className={ENTRADA}
                />
              </Campo>
              <Campo id="restaurante-tipo" rotulo="Tipo de restaurante" icone={Utensils}>
                <select
                  id="restaurante-tipo"
                  value={restaurante.tipo}
                  onChange={(e) => setRestaurante({ ...restaurante, tipo: e.target.value })}
                  className={ENTRADA}
                >
                  {TIPOS_DE_COZINHA.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.rotulo}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
          ) : null}

          {aba === "voos" && !resultado.erro ? (
            <PrecosDeVoos voo={voo} linkGoogle={resultado.links.find((l) => l.id === "google-voos")?.url} />
          ) : null}
          {aba === "hoteis" && !resultado.erro ? <PrecosDeHoteis hotel={hotel} /> : null}
          {aba === "restaurantes" ? <RestaurantesGoogle destino={restaurante.destino} tipo={restaurante.tipo} /> : null}

          <div role="region" aria-label={titulo} className="space-y-3 rounded-2xl bg-card p-4 text-foreground md:p-5">
            <h3 className="text-base font-semibold">{titulo}</h3>
            {resultado.erro ? (
              <p role="status" className="text-sm text-muted-foreground">
                {resultado.erro}
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {resultado.links.map((l) => (
                  <li key={l.id}>
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${l.nome}, ${l.detalhe} (abre em nova aba)`}
                      className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{l.nome}</span>
                        <span className="block text-xs text-muted-foreground">{l.detalhe}</span>
                      </span>
                      <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {resultado.dica ? <p className="text-sm text-muted-foreground">{resultado.dica}</p> : null}
            <p className="text-xs text-muted-foreground">{rodape}</p>
          </div>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- arte estática da marca */}
      <img src="/brand/avori-grafismo-floresta.svg" alt="" className="hidden w-72 shrink-0 object-cover xl:block" />
    </section>
  )
}
