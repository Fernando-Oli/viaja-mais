import Link from "next/link"
import { CalendarDays, ChevronRight, MapPin, MessageCircle } from "lucide-react"
import { CapaViagem } from "@/components/brand/capa-viagem"
import { BotaoCurtir } from "./curtir"
import { AvatarDaPessoa } from "./marcar-pessoas"
import { PostCarrossel } from "./post-carrossel"
import { dataDaPublicacao, nomeDe, periodoDaViagem, type PostVisto } from "./post-detalhe-modelo"

/**
 * Uma publicação no feed (S07-M-feed), no visual do detalhe
 * (components/social/post-detalhe.tsx): autora com foto e link ao perfil,
 * carrossel das fotos (ou o grafismo `CapaViagem` no post de viagem sem foto),
 * título e destino da viagem, legenda em até três linhas e a data. Abaixo da
 * foto, o coração (curtir, S08) e o balão com o total de comentários, que
 * leva ao detalhe na seção "Comentários".
 *
 * O resto — roteiro, lugares, quem foi marcado, editar e excluir — fica no
 * detalhe, aberto por "Ver publicação" (/feed/<id>).
 *
 * @RF09.8 feed de quem segue · @RF09.11 sugestões do feed · @RF10.1 curtir · @RF10.3 comentar
 */
export function PostNoFeed({ post }: { post: PostVisto }) {
  const { autor, viagem } = post
  const nome = nomeDe(autor)
  const quando = dataDaPublicacao(post.created_at)
  const total = post.fotos.length
  const fotos = post.fotos.map((src, i) => ({
    src,
    alt: total > 1 ? `Foto ${i + 1} de ${total} da publicação de @${autor.username}` : `Foto da publicação de @${autor.username}`,
  }))
  const detalhe = `/feed/${encodeURIComponent(post.id)}`

  return (
    <article
      aria-label={`Publicação de @${autor.username}`}
      className="space-y-3.5 rounded-2xl border border-border bg-card p-4 md:p-5"
    >
      <header className="flex items-center gap-3">
        <Link
          href={`/u/${encodeURIComponent(autor.username)}`}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg hover:underline focus-visible:underline"
        >
          <AvatarDaPessoa pessoa={autor} className="h-11 w-11" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold text-foreground">{nome}</span>
            <span className="block truncate text-xs font-medium text-muted-foreground">@{autor.username}</span>
          </span>
        </Link>
        {quando && (
          <time dateTime={post.created_at} className="shrink-0 text-xs font-medium text-muted-foreground">
            {quando}
          </time>
        )}
      </header>

      {total > 0 ? (
        <PostCarrossel
          fotos={fotos}
          rotulo={`Fotos da publicação de @${autor.username}`}
          className="aspect-square w-full rounded-2xl md:aspect-[4/5]"
        />
      ) : viagem ? (
        <CapaViagem semente={post.id} className="h-64 rounded-2xl md:h-80">
          <div className="absolute inset-x-0 bottom-0 bg-primary px-5 py-4 text-primary-foreground">
            <p className="break-words text-3xl leading-tight font-semibold">{viagem.destination}</p>
            <p className="text-sm font-medium">{periodoDaViagem(viagem.start_date, viagem.end_date)}</p>
          </div>
        </CapaViagem>
      ) : null}

      <div className="-my-1 flex items-center gap-1">
        <BotaoCurtir postId={post.id} inicial={{ curtidas: post.interacoes.curtidas, curti: post.interacoes.curti }} />
        <Link
          href={`${detalhe}#comentarios`}
          aria-label={`Ver ${post.interacoes.comentarios} ${post.interacoes.comentarios === 1 ? "comentário" : "comentários"}`}
          className="inline-flex h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MessageCircle className="h-[22px] w-[22px]" aria-hidden />
          {post.interacoes.comentarios}
        </Link>
      </div>

      {viagem && (
        <div className="space-y-1">
          <h3 className="text-lg leading-tight font-semibold break-words">{viagem.title}</h3>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-4 w-4" aria-hidden />
              {viagem.destination}
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-4 w-4" aria-hidden />
              {periodoDaViagem(viagem.start_date, viagem.end_date)}
            </span>
          </p>
        </div>
      )}

      {post.caption && (
        <p className="line-clamp-3 text-sm break-words whitespace-pre-line">
          <strong className="font-semibold">{nome}</strong> {post.caption}
        </p>
      )}

      <Link
        href={detalhe}
        aria-label={`Ver publicação de @${autor.username}`}
        className="inline-flex h-11 items-center gap-1 rounded-xl px-1 text-sm font-medium text-primary hover:underline focus-visible:underline"
      >
        Ver publicação
        <ChevronRight className="h-4 w-4" aria-hidden />
      </Link>
    </article>
  )
}
