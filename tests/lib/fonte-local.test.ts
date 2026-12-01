import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * Regressão de S14-F-fonte-local: o build não pode depender de baixar fonte do
 * Google. Com `next/font/google`, o Next baixa a fonte de fonts.gstatic.com no
 * build; quando o download falha, o Turbopack não acha o módulo e o build cai
 * ("Can't resolve '@vercel/turbopack-next/internal/font/google/font'"), o que
 * derrubou o preview da Vercel do #96 em 01/12 e um shard do Playwright em 25/11.
 *
 * A fonte agora mora em app/fonts e é carregada por `next/font/local`.
 */

const RAIZ = path.resolve(__dirname, "../..")
const PASTAS = ["app", "components", "lib", "context", "hooks"]

function arquivosDeCodigo(pasta: string): string[] {
  const absoluta = path.join(RAIZ, pasta)
  if (!fs.existsSync(absoluta)) return []
  return fs.readdirSync(absoluta, { recursive: true, withFileTypes: true }).flatMap((entrada) => {
    if (!entrada.isFile() || !/\.(ts|tsx|js|jsx|mjs)$/.test(entrada.name)) return []
    return [path.join(entrada.parentPath, entrada.name)]
  })
}

describe("a fonte do app não depende de rede no build (S14-F-fonte-local)", () => {
  it("nenhum arquivo importa next/font/google", () => {
    const comGoogle = PASTAS.flatMap(arquivosDeCodigo)
      .filter((arquivo) => /from\s+["']next\/font\/google["']/.test(fs.readFileSync(arquivo, "utf8")))
      .map((arquivo) => path.relative(RAIZ, arquivo))
    expect(comGoogle).toEqual([])
  })

  it("o layout carrega a fonte local, que existe, é WOFF2 e vem com a licença OFL", () => {
    const layout = fs.readFileSync(path.join(RAIZ, "app/layout.tsx"), "utf8")
    expect(layout).toMatch(/from\s+["']next\/font\/local["']/)
    expect(layout).toMatch(/variable:\s*["']--font-instrument-sans["']/)

    const src = /src:\s*["'](\.\/fonts\/[^"']+\.woff2)["']/.exec(layout)?.[1]
    expect(src).toBeDefined()
    const fonte = path.join(RAIZ, "app", src!)
    expect(fs.existsSync(fonte)).toBe(true)
    // Assinatura do WOFF2: "wOF2".
    expect(fs.readFileSync(fonte).subarray(0, 4).toString("latin1")).toBe("wOF2")
    expect(fs.readFileSync(path.join(path.dirname(fonte), "OFL.txt"), "utf8")).toMatch(/SIL Open Font License/)
  })
})
