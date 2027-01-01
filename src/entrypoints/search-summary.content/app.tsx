import type { SearchEngineConfig, SearchResult } from "./search-engines"
import type { Config } from "@/types/config/config"
import { useEffect, useRef, useState } from "react"
import { SummaryPanel } from "./components/summary-panel"
import { extractSearchQuery, extractSearchResults } from "./search-engines"

interface AppProps {
  config: Config
  engineConfig: SearchEngineConfig
  onVisibilityChange?: (visible: boolean) => void
}

export default function App({ config, engineConfig, onVisibilityChange }: AppProps) {
  const [query, setQuery] = useState<string | null>(null)
  const [results, setResults] = useState<SearchResult[]>([])
  const onVisibilityChangeRef = useRef(onVisibilityChange)
  onVisibilityChangeRef.current = onVisibilityChange

  useEffect(() => {
    const q = extractSearchQuery(engineConfig)
    if (!q) {
      onVisibilityChangeRef.current?.(false)
      return
    }

    setQuery(q)

    const observer = new MutationObserver(() => {
      const extracted = extractSearchResults(engineConfig)
      if (extracted.length > 0) {
        setResults(extracted)
        observer.disconnect()
      }
    })

    const initial = extractSearchResults(engineConfig)
    if (initial.length > 0) {
      setResults(initial)
    }
    else {
      observer.observe(document.body, { childList: true, subtree: true })
    }

    return () => observer.disconnect()
  }, [engineConfig])

  const visible = Boolean(query && results.length > 0)

  useEffect(() => {
    onVisibilityChangeRef.current?.(visible)
  }, [visible])

  if (!visible || !query)
    return null

  return <SummaryPanel query={query} results={results} config={config} />
}
