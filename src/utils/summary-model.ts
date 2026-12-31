import type { Config } from "@/types/config/config"
import { getLLMProvidersConfig } from "@/utils/config/helpers"
import { resolveModelId } from "@/utils/providers/model-id"
import { getProviderOptionsWithOverride } from "@/utils/providers/options"

export const SUMMARY_FEATURES = { videoSummary: "YouTube 视频摘要", searchSummary: "搜索摘要" } as const
export type SummaryFeature = keyof typeof SUMMARY_FEATURES

export function getAssignedSummaries(config: Config, providerId: string) {
  return (Object.keys(SUMMARY_FEATURES) as SummaryFeature[])
    .filter(key => config[key].providerId === providerId)
    .map(key => SUMMARY_FEATURES[key])
}

export function resolveSummaryModel(config: Config, feature: SummaryFeature) {
  const { providerId, modelId } = config[feature]
  const enabled = getLLMProvidersConfig(config.providersConfig).filter(p => p.enabled)
  // Never send content to a different service when the user pinned a provider.
  const provider = providerId
    ? enabled.find(p => p.id === providerId)
    : enabled.find(p => p.id === config.translate.providerId) ?? enabled[0]
  if (!provider)
    return null
  const selected = modelId ?? resolveModelId(provider.model)
  if (!selected)
    return null
  return {
    provider,
    request: {
      providerId: provider.id,
      modelId: selected,
      providerOptions: getProviderOptionsWithOverride(selected, provider.provider, provider.providerOptions),
    },
  }
}
