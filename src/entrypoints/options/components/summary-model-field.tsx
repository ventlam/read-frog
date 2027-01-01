import type { SummaryFeature } from "@/utils/summary-model"
import { useAtomValue, useSetAtom } from "jotai"
import { useId, useState } from "react"
import { Switch } from "@/components/ui/base-ui/switch"
import { LLM_PROVIDER_MODELS } from "@/types/config/provider"
import { configAtom, configFieldsAtomMap } from "@/utils/atoms/config"
import { getEnabledLLMProvidersConfig } from "@/utils/config/helpers"
import { resolveModelId } from "@/utils/providers/model-id"
import { resolveSummaryModel, SUMMARY_FEATURES } from "@/utils/summary-model"

export function SummaryModelField({ feature }: { feature: SummaryFeature }) {
  const id = useId()
  const config = useAtomValue(configAtom)
  const setSelection = useSetAtom(configFieldsAtomMap[feature])
  const selection = config[feature]
  const isSearchSummary = feature === "searchSummary"
  const isEnabled = !isSearchSummary || config.searchSummary.enabled
  const providers = getEnabledLLMProvidersConfig(config.providersConfig)
  const active = resolveSummaryModel(config, feature)
  const selected = providers.find(p => p.id === selection.providerId)
  const [draft, setDraft] = useState<{ providerId: string, value: string } | null>(null)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const label = SUMMARY_FEATURES[feature]
  const value = draft?.providerId === selected?.id && draft ? draft.value : selection.modelId ?? ""
  const fieldStyle = "min-w-0 w-full rounded-lg border bg-background text-sm px-3 py-2"

  const save = async (providerId: string | null, modelId: string | null) => {
    setSaving(true)
    setError(false)
    try {
      await setSelection({ providerId, modelId })
      setDraft(null)
    }
    catch {
      setError(true)
    }
    finally {
      setSaving(false)
    }
  }

  const toggleSearchSummary = async (enabled: boolean) => {
    setSaving(true)
    setError(false)
    try {
      await setSelection({ enabled } as never)
    }
    catch {
      setError(true)
    }
    finally {
      setSaving(false)
    }
  }

  return (
    <fieldset className="space-y-2 min-w-0" disabled={saving}>
      {isSearchSummary
        ? (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium">{label}</div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  在 Google、Bing、DuckDuckGo 搜索结果页显示 AI 摘要（默认关闭）。
                </p>
              </div>
              <Switch
                aria-label="启用搜索摘要"
                checked={config.searchSummary.enabled}
                onCheckedChange={checked => void toggleSearchSummary(checked)}
              />
            </div>
          )
        : <legend className="text-sm font-medium mb-2">{label}</legend>}
      {isEnabled && (
        <>
          <select
            aria-label={`${label}提供商`}
            className={fieldStyle}
            value={selection.providerId ?? ""}
            onChange={e => void save(e.target.value || null, null)}
          >
            <option value="">
              自动选择
              {active && !selected ? ` · ${active.provider.name} / ${active.request.modelId}` : ""}
            </option>
            {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {selected
            ? (
                <>
                  <div className="flex gap-2">
                    <input
                      list={id}
                      className={fieldStyle}
                      aria-label={`${label}模型 ID`}
                      value={value}
                      placeholder={resolveModelId(selected.model) || "输入模型 ID"}
                      maxLength={256}
                      onChange={e => setDraft({ providerId: selected.id, value: e.target.value })}
                    />
                    <datalist id={id}>
                      {LLM_PROVIDER_MODELS[selected.provider].map(model => <option key={model} value={model} />)}
                    </datalist>
                    <button
                      type="button"
                      className="shrink-0 rounded-lg border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
                      disabled={(value.trim() || null) === selection.modelId}
                      onClick={() => void save(selected.id, value.trim() || null)}
                    >
                      保存模型
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">可选择或输入模型 ID。留空时使用此提供商的默认模型。</p>
                </>
              )
            : <p className="text-xs text-muted-foreground">优先用网页翻译所选的大模型，否则用首个已启用的大模型。</p>}
        </>
      )}
      {error && <p role="alert" className="text-xs text-destructive">保存失败，请检查提供商后重试。</p>}
    </fieldset>
  )
}
