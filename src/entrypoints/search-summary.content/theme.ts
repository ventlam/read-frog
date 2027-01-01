export type HostTheme = "light" | "dark"

export function parseRgbColor(value: string): { r: number, g: number, b: number, a: number } | null {
  const trimmed = value.trim().toLowerCase()
  if (!trimmed || trimmed === "transparent")
    return null

  const match = trimmed.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)(?:\s*,\s*|\s+)(\d+(?:\.\d+)?)(?:\s*,\s*|\s+)(\d+(?:\.\d+)?)(?:\s*[/,]\s*(\d+(?:\.\d+)?|\.\d+)(%)?)?\s*\)$/,
  )
  if (!match)
    return null

  const r = Number(match[1])
  const g = Number(match[2])
  const b = Number(match[3])
  const rawAlpha = match[4]
  const a = rawAlpha === undefined
    ? 1
    : match[5] === "%"
      ? Number(rawAlpha) / 100
      : Number(rawAlpha)

  if ([r, g, b, a].some(Number.isNaN))
    return null

  return { r, g, b, a }
}

export function detectHostTheme(doc: Document = document, win: Window = window): HostTheme {
  const candidates: Array<Element | null> = [
    doc.body,
    doc.documentElement,
    doc.querySelector("#rcnt"),
    doc.querySelector("main"),
  ]

  for (const el of candidates) {
    if (!el)
      continue
    const bg = win.getComputedStyle(el).backgroundColor
    const parsed = parseRgbColor(bg)
    if (parsed && parsed.a > 0.1) {
      const luminance = 0.2126 * parsed.r + 0.7152 * parsed.g + 0.0722 * parsed.b
      return luminance < 128 ? "dark" : "light"
    }
  }

  const root = doc.documentElement
  if (
    root.classList.contains("dark")
    || doc.body?.classList.contains("dark")
    || root.getAttribute("data-theme") === "dark"
    || doc.body?.getAttribute("data-theme") === "dark"
  ) {
    return "dark"
  }

  const colorScheme = doc.querySelector<HTMLMetaElement>("meta[name='color-scheme']")?.content?.trim().toLowerCase()
  if (colorScheme === "dark")
    return "dark"
  if (colorScheme === "light")
    return "light"

  return win.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light"
}

export function observeHostTheme(
  host: HTMLElement,
  doc: Document = document,
  win: Window = window,
): () => void {
  const apply = () => {
    host.dataset.theme = detectHostTheme(doc, win)
  }

  apply()

  const observer = new MutationObserver(apply)
  const attrFilter = ["class", "style", "data-theme", "data-color-scheme"]
  if (doc.documentElement) {
    observer.observe(doc.documentElement, { attributes: true, attributeFilter: attrFilter })
  }
  if (doc.body) {
    observer.observe(doc.body, { attributes: true, attributeFilter: attrFilter })
  }

  const mediaQuery = win.matchMedia?.("(prefers-color-scheme: dark)")
  const handleMediaChange = () => apply()
  mediaQuery?.addEventListener?.("change", handleMediaChange)

  return () => {
    observer.disconnect()
    mediaQuery?.removeEventListener?.("change", handleMediaChange)
  }
}
