import "@/utils/zod-config"
import type { SearchEngineConfig } from "./search-engines"
import type { Config } from "@/types/config/config"
import ReactDOM from "react-dom/client"
import { defineContentScript, storage } from "#imports"
import { getLocalConfig } from "@/utils/config/storage"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import App from "./app"
import { mountSearchSummaryHost } from "./layout"
import { getSearchEngineConfig } from "./search-engines"
import { searchSummaryStyles } from "./styles"
import { observeHostTheme } from "./theme"

function ensureSkimFonts() {
  if (document.getElementById("skim-ai-fonts"))
    return
  const link = document.createElement("link")
  link.id = "skim-ai-fonts"
  link.rel = "stylesheet"
  link.href = "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600&display=swap"
  document.head.appendChild(link)
}

function mountPanel(config: Config, engineConfig: SearchEngineConfig): () => void {
  const existing = document.getElementById("skim-ai-search-summary")
  existing?.remove()

  ensureSkimFonts()

  const host = document.createElement("div")
  host.id = "skim-ai-search-summary"
  host.classList.add("notranslate")
  host.setAttribute("translate", "no")
  host.hidden = true

  const shadow = host.attachShadow({ mode: "open" })

  const style = document.createElement("style")
  style.textContent = searchSummaryStyles
  shadow.appendChild(style)

  const container = document.createElement("div")
  shadow.appendChild(container)

  const stopTheme = observeHostTheme(host)
  const layout = mountSearchSummaryHost(host, engineConfig)
  const root = ReactDOM.createRoot(container)

  root.render(
    <App
      config={config}
      engineConfig={engineConfig}
      onVisibilityChange={(visible) => {
        host.hidden = !visible
        if (visible)
          layout.update()
      }}
    />,
  )

  return () => {
    root.unmount()
    stopTheme()
    layout.cleanup()
  }
}

export default defineContentScript({
  matches: [
    "*://www.google.com/search*",
    "*://www.google.co.uk/search*",
    "*://www.google.co.jp/search*",
    "*://www.google.com.sg/search*",
    "*://www.google.com.au/search*",
    "*://www.google.com.hk/search*",
    "*://www.bing.com/search*",
    "*://duckduckgo.com/*",
  ],
  runAt: "document_idle",
  async main(ctx) {
    const engineConfig = getSearchEngineConfig()
    if (!engineConfig)
      return

    let unmountPanel: (() => void) | null = null

    const syncEnabled = (config: Config | null | undefined) => {
      if (config?.searchSummary?.enabled) {
        if (!unmountPanel) {
          unmountPanel = mountPanel(config, engineConfig)
        }
      }
      else if (unmountPanel) {
        unmountPanel()
        unmountPanel = null
      }
    }

    const initialConfig = await getLocalConfig() ?? DEFAULT_CONFIG
    syncEnabled(initialConfig)

    const unwatch = storage.watch<Config>(`local:${CONFIG_STORAGE_KEY}`, (newConfig) => {
      syncEnabled(newConfig ?? DEFAULT_CONFIG)
    })

    ctx.onInvalidated(() => {
      unwatch()
      if (unmountPanel) {
        unmountPanel()
        unmountPanel = null
      }
    })
  },
})
