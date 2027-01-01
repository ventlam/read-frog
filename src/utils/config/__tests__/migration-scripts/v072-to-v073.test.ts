import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { getAssignedSummaries, resolveSummaryModel } from "@/utils/summary-model"
import { migrate } from "../../migration-scripts/v072-to-v073"

describe("v072-to-v073", () => {
  it("keeps earlier behavior and all existing providers when upgrading", () => {
    const previous = structuredClone(DEFAULT_CONFIG)
    previous.translate.providerId = "google-default"
    const { videoSummary, searchSummary, ...legacy } = previous
    const { enabled: _enabled, ...v73SearchSummary } = searchSummary
    const upgraded = migrate(legacy)
    expect(upgraded).toEqual({ ...legacy, videoSummary, searchSummary: v73SearchSummary })
    const validated = configSchema.parse({ ...upgraded, searchSummary })
    expect(resolveSummaryModel(validated, "videoSummary")?.request.providerId).toBe("google-default")
    expect(resolveSummaryModel(validated, "searchSummary")?.request.providerId).toBe("google-default")
    upgraded.videoSummary.prompt = "保留数字"
    expect(migrate(upgraded)).toEqual(upgraded)
  })

  it("rejects disabled and non-LLM providers without falling back to another account", () => {
    const config = structuredClone(DEFAULT_CONFIG)
    config.videoSummary.providerId = "openai-default"
    expect(getAssignedSummaries(config, "openai-default")).toEqual(["YouTube 视频摘要"])
    config.providersConfig.find(p => p.id === "openai-default")!.enabled = false
    expect(resolveSummaryModel(config, "videoSummary")).toBeNull()
    expect(configSchema.safeParse(config).success).toBe(false)
    config.videoSummary.providerId = "microsoft-translate-default"
    expect(resolveSummaryModel(config, "videoSummary")).toBeNull()
    expect(configSchema.safeParse(config).success).toBe(false)
  })
})
