/**
 * Links para pesquisar voos, hotéis e restaurantes nos sites das empresas.
 *
 * A Avori não vende passagem nem hospedagem e não consulta preço: monta o
 * endereço de busca público de cada empresa, já preenchido com o trecho e as
 * datas, e a pessoa vê preço e compra no site de destino. São endereços de
 * navegação: sem chave, sem custo e sem nada passando pelo nosso servidor.
 *
 * Funções puras, sem I/O: rodam no navegador (painel de Reservas) e nos testes.
 * Todo valor digitado entra no endereço por `encodeURIComponent` ou
 * `URLSearchParams`; sigla de aeroporto só com três letras A–Z e data só no
 * formato AAAA-MM-DD que existe no calendário.
 *
 * @RF07.8 abrir a busca de voos e hotéis nos sites das empresas
 * @RF08.7 abrir recomendações de restaurantes do destino
 */

export type LinkExterno = {
  id: string
  nome: string
  url: string
  /** Uma linha que diz o que a pessoa encontra no site. */
  detalhe: string
}

export type LinksDaBusca = {
  links: LinkExterno[]
  /** Por que não há links: o que falta ou está errado na busca. */
  erro: string | null
  /** Aviso que não impede os links, mas explica por que há poucos. */
  dica: string | null
}

export type BuscaVoo = { origem: string; destino: string; ida: string; volta?: string; adultos: number }
export type BuscaHotel = { destino: string; entrada: string; saida: string; adultos: number; quartos: number }
export type BuscaRestaurante = { destino: string; tipo: string }

/** "São Paulo" e "sao paulo" contam como o mesmo texto. */
const comparavel = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim()

// --- Aeroportos ------------------------------------------------------------

export type Aeroporto = { codigo: string; cidade: string }

/** Os aeroportos mais procurados; o principal de cada cidade vem primeiro. */
export const AEROPORTOS: Aeroporto[] = [
  { codigo: "GRU", cidade: "São Paulo" },
  { codigo: "CGH", cidade: "São Paulo" },
  { codigo: "VCP", cidade: "Campinas" },
  { codigo: "GIG", cidade: "Rio de Janeiro" },
  { codigo: "SDU", cidade: "Rio de Janeiro" },
  { codigo: "BSB", cidade: "Brasília" },
  { codigo: "CNF", cidade: "Belo Horizonte" },
  { codigo: "SSA", cidade: "Salvador" },
  { codigo: "REC", cidade: "Recife" },
  { codigo: "FOR", cidade: "Fortaleza" },
  { codigo: "POA", cidade: "Porto Alegre" },
  { codigo: "CWB", cidade: "Curitiba" },
  { codigo: "FLN", cidade: "Florianópolis" },
  { codigo: "BEL", cidade: "Belém" },
  { codigo: "MAO", cidade: "Manaus" },
  { codigo: "GYN", cidade: "Goiânia" },
  { codigo: "VIX", cidade: "Vitória" },
  { codigo: "NAT", cidade: "Natal" },
  { codigo: "MCZ", cidade: "Maceió" },
  { codigo: "SLZ", cidade: "São Luís" },
  { codigo: "THE", cidade: "Teresina" },
  { codigo: "CGB", cidade: "Cuiabá" },
  { codigo: "CGR", cidade: "Campo Grande" },
  { codigo: "JPA", cidade: "João Pessoa" },
  { codigo: "AJU", cidade: "Aracaju" },
  { codigo: "IGU", cidade: "Foz do Iguaçu" },
  { codigo: "NVT", cidade: "Navegantes" },
  { codigo: "UDI", cidade: "Uberlândia" },
  { codigo: "PMW", cidade: "Palmas" },
  { codigo: "LIS", cidade: "Lisboa" },
  { codigo: "OPO", cidade: "Porto" },
  { codigo: "MAD", cidade: "Madri" },
  { codigo: "BCN", cidade: "Barcelona" },
  { codigo: "CDG", cidade: "Paris" },
  { codigo: "LHR", cidade: "Londres" },
  { codigo: "FCO", cidade: "Roma" },
  { codigo: "MXP", cidade: "Milão" },
  { codigo: "AMS", cidade: "Amsterdã" },
  { codigo: "FRA", cidade: "Frankfurt" },
  { codigo: "ZRH", cidade: "Zurique" },
  { codigo: "MIA", cidade: "Miami" },
  { codigo: "MCO", cidade: "Orlando" },
  { codigo: "JFK", cidade: "Nova York" },
  { codigo: "LAX", cidade: "Los Angeles" },
  { codigo: "EZE", cidade: "Buenos Aires" },
  { codigo: "SCL", cidade: "Santiago" },
  { codigo: "MVD", cidade: "Montevidéu" },
  { codigo: "ASU", cidade: "Assunção" },
  { codigo: "LIM", cidade: "Lima" },
  { codigo: "BOG", cidade: "Bogotá" },
  { codigo: "CUN", cidade: "Cancún" },
  { codigo: "PTY", cidade: "Cidade do Panamá" },
  { codigo: "DXB", cidade: "Dubai" },
]

const CODIGOS_CONHECIDOS = new Set(AEROPORTOS.map((a) => a.codigo))

/** Texto que a lista de sugestões devolve ao campo: "São Paulo (GRU)". */
export const rotuloDoAeroporto = (a: Aeroporto) => `${a.cidade} (${a.codigo})`

/**
 * Descobre a sigla do aeroporto no que a pessoa digitou: "São Paulo (GRU)",
 * "GRU" em maiúsculas, "gru" (só se a sigla está na lista) ou o nome da cidade.
 * "Rio" não vira sigla: nome em minúsculas ou misto só vale se a cidade está
 * na lista. Devolve `null` quando não há como saber.
 */
export function codigoDoAeroporto(texto: string): string | null {
  const t = texto.trim()
  const entreParenteses = /\(([A-Za-z]{3})\)\s*$/.exec(t)
  if (entreParenteses) return entreParenteses[1].toUpperCase()
  if (/^[A-Z]{3}$/.test(t)) return t
  if (/^[A-Za-z]{3}$/.test(t) && CODIGOS_CONHECIDOS.has(t.toUpperCase())) return t.toUpperCase()
  const cidade = comparavel(t)
  return AEROPORTOS.find((a) => comparavel(a.cidade) === cidade)?.codigo ?? null
}

// --- Validação -------------------------------------------------------------

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/

/** AAAA-MM-DD que existe no calendário: 2026-02-30 não passa. */
export function dataValida(texto: string): boolean {
  const m = ISO.exec(texto)
  if (!m) return false
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const d = new Date(Date.UTC(ano, mes - 1, dia))
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia
}

const inteiroDe1a9 = (n: number) => Number.isInteger(n) && n >= 1 && n <= 9

const semLinks = (erro: string): LinksDaBusca => ({ links: [], erro, dica: null })
const yymmdd = (iso: string) => iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10)
const mmddaaaa = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`
const consulta = (parametros: Record<string, string | number>) =>
  new URLSearchParams(Object.entries(parametros).map(([k, v]) => [k, String(v)])).toString()

// --- Voos ------------------------------------------------------------------

/**
 * Links de busca de passagem. O Google Flights entende nome de cidade; os
 * demais pedem sigla de aeroporto, então só aparecem quando as duas pontas têm
 * sigla (digitada, escolhida na lista ou deduzida do nome da cidade).
 */
export function linksDeVoo({ origem, destino, ida, volta, adultos }: BuscaVoo): LinksDaBusca {
  const de = origem.trim()
  const para = destino.trim()
  if (!de) return semLinks("Informe de onde você sai.")
  if (!para) return semLinks("Informe para onde você vai.")
  if (!dataValida(ida)) return semLinks("Escolha a data de ida.")
  const temVolta = Boolean(volta?.trim())
  if (temVolta && !dataValida(volta!)) return semLinks("A data de volta não é válida.")
  if (temVolta && volta! < ida) return semLinks("A volta não pode ser antes da ida.")
  if (!inteiroDe1a9(adultos)) return semLinks("Informe de 1 a 9 passageiros.")

  const o = codigoDoAeroporto(de)
  const d = codigoDoAeroporto(para)
  if (comparavel(de) === comparavel(para) || (o && o === d)) return semLinks("A origem e o destino são o mesmo lugar.")

  const trecho = `${o ?? de} to ${d ?? para} on ${ida}${temVolta ? ` through ${volta}` : ""}`
  const links: LinkExterno[] = [
    {
      id: "google-voos",
      nome: "Google Flights",
      detalhe: "Compara várias companhias",
      url: `https://www.google.com/travel/flights?${consulta({ q: `Flights from ${trecho}`, hl: "pt-BR", curr: "BRL" })}`,
    },
  ]
  if (!o || !d) {
    return {
      links,
      erro: null,
      dica: "Escolha o aeroporto na lista de sugestões, como “São Paulo (GRU)”, para ver também Skyscanner, Decolar, Azul e LATAM.",
    }
  }

  links.push(
    {
      id: "skyscanner",
      nome: "Skyscanner",
      detalhe: "Compara companhias e agências",
      url:
        `https://www.skyscanner.com.br/transporte/passagens-aereas/${o.toLowerCase()}/${d.toLowerCase()}/${yymmdd(ida)}/` +
        `${temVolta ? `${yymmdd(volta!)}/` : ""}?${consulta({ adultsv2: adultos, cabinclass: "economy", rtn: temVolta ? 1 : 0 })}`,
    },
    {
      id: "decolar",
      nome: "Decolar",
      detalhe: "Agência de viagens",
      url: `https://www.decolar.com/shop/flights/results/${temVolta ? "roundtrip" : "oneway"}/${o}/${d}/${ida}/${temVolta ? `${volta}/` : ""}${adultos}/0/0`,
    },
    {
      id: "azul",
      nome: "Azul",
      detalhe: "Site da companhia",
      url:
        "https://www.voeazul.com.br/br/pt/home/selecao-voo?" +
        consulta({
          "c[0].ds": o,
          "c[0].std": mmddaaaa(ida),
          "c[0].as": d,
          ...(temVolta ? { "c[1].ds": d, "c[1].std": mmddaaaa(volta!), "c[1].as": o } : {}),
          "p[0].t": "ADT",
          "p[0].c": adultos,
          "f.dl": 3,
          "f.dr": 3,
        }),
    },
    {
      id: "latam",
      nome: "LATAM",
      detalhe: "Site da companhia",
      url:
        "https://www.latamairlines.com/br/pt/oferta-voos?" +
        consulta({
          origin: o,
          destination: d,
          outbound: `${ida}T12:00:00.000Z`,
          ...(temVolta ? { inbound: `${volta}T12:00:00.000Z` } : {}),
          adt: adultos,
          chd: 0,
          inf: 0,
          trip: temVolta ? "RT" : "OW",
          cabin: "Economy",
          redemption: "false",
          sort: "RECOMMENDED",
        }),
    },
  )
  return { links, erro: null, dica: null }
}

// --- Hotéis ----------------------------------------------------------------

export function linksDeHotel({ destino, entrada, saida, adultos, quartos }: BuscaHotel): LinksDaBusca {
  const lugar = destino.trim()
  if (!lugar) return semLinks("Informe o destino.")
  if (!dataValida(entrada)) return semLinks("Escolha a data de entrada.")
  if (!dataValida(saida)) return semLinks("Escolha a data de saída.")
  if (saida <= entrada) return semLinks("A saída precisa ser depois da entrada.")
  if (!inteiroDe1a9(adultos)) return semLinks("Informe de 1 a 9 hóspedes.")
  if (!inteiroDe1a9(quartos)) return semLinks("Informe de 1 a 9 quartos.")

  return {
    erro: null,
    dica: null,
    links: [
      {
        id: "booking",
        nome: "Booking.com",
        detalhe: "Hotéis e pousadas",
        url:
          "https://www.booking.com/searchresults.pt-br.html?" +
          consulta({ ss: lugar, checkin: entrada, checkout: saida, group_adults: adultos, no_rooms: quartos, group_children: 0, selected_currency: "BRL" }),
      },
      {
        id: "airbnb",
        nome: "Airbnb",
        detalhe: "Casas e apartamentos",
        url: `https://www.airbnb.com.br/s/${encodeURIComponent(lugar)}/homes?${consulta({ checkin: entrada, checkout: saida, adults: adultos })}`,
      },
      {
        id: "expedia",
        nome: "Expedia",
        detalhe: "Hotéis e pacotes",
        url: `https://www.expedia.com.br/Hotel-Search?${consulta({ destination: lugar, startDate: entrada, endDate: saida, adults: adultos, rooms: quartos })}`,
      },
    ],
  }
}

// --- Restaurantes ----------------------------------------------------------

export type TipoDeCozinha = { id: string; rotulo: string; frase: (destino: string) => string }

export const TIPOS_DE_COZINHA: TipoDeCozinha[] = [
  { id: "melhores", rotulo: "Os mais bem avaliados", frase: (d) => `melhores restaurantes em ${d}` },
  { id: "tipica", rotulo: "Comida típica", frase: (d) => `restaurantes de comida típica em ${d}` },
  { id: "frutos-do-mar", rotulo: "Frutos do mar", frase: (d) => `restaurantes de frutos do mar em ${d}` },
  { id: "vegetariano", rotulo: "Vegetariano", frase: (d) => `restaurantes vegetarianos em ${d}` },
  { id: "barato", rotulo: "Bom e barato", frase: (d) => `restaurantes bons e baratos em ${d}` },
  { id: "romantico", rotulo: "Romântico", frase: (d) => `restaurantes românticos em ${d}` },
  { id: "grupos", rotulo: "Para grupos grandes", frase: (d) => `restaurantes para grupos em ${d}` },
  { id: "cafe", rotulo: "Café da manhã", frase: (d) => `café da manhã em ${d}` },
]

export function linksDeRestaurante({ destino, tipo }: BuscaRestaurante): LinksDaBusca {
  const lugar = destino.trim()
  if (!lugar) return semLinks("Informe o destino.")
  const cozinha = TIPOS_DE_COZINHA.find((t) => t.id === tipo)
  if (!cozinha) return semLinks("Escolha um tipo de restaurante da lista.")
  const frase = cozinha.frase(lugar)

  return {
    erro: null,
    dica: null,
    links: [
      {
        id: "google-maps",
        nome: "Google Maps",
        detalhe: "Mapa, fotos e avaliações",
        url: `https://www.google.com/maps/search/?${consulta({ api: 1, query: frase })}`,
      },
      {
        id: "tripadvisor",
        nome: "TripAdvisor",
        detalhe: "Avaliações de viajantes",
        url: `https://www.tripadvisor.com.br/Search?${consulta({ q: frase })}`,
      },
      {
        id: "google-busca",
        nome: "Google",
        detalhe: "Pesquisa na web, com guias e listas",
        url: `https://www.google.com/search?${consulta({ q: frase, hl: "pt-BR" })}`,
      },
    ],
  }
}
