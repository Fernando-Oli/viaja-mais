import { Feed } from "@/components/social/feed"
import { BotaoCriarPost } from "@/components/social/criar-post"

/**
 * O Início da aba Rede social: o feed (S07-M-feed). Primeiro as publicações
 * de quem a pessoa segue, depois as sugestões de perfis públicos que ela ainda
 * não segue (components/social/feed.tsx).
 *
 * O botão "Criar" do topo abre o fluxo de criar post (components/social/criar-post.tsx).
 *
 * @RF09.8 feed de quem segue · @RF09.11 sugestões do feed · @RF09.15 post com fotos
 */
export default function FeedPage() {
  return (
    <div className="space-y-6">
      <div className="mx-auto flex w-full max-w-[640px] flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Feed</h1>
        <BotaoCriarPost />
      </div>
      <Feed />
    </div>
  )
}
