import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { migrate } from "../../migration-scripts/v073-to-v074"

describe("v073-to-v074", () => {
  it("disables search summary by default while preserving provider and model selection", () => {
    const previous = structuredClone(DEFAULT_CONFIG)
    const { enabled: _enabled, ...legacySearchSummary } = previous.searchSummary
    const v73Config = {
      ...previous,
      searchSummary: {
        ...legacySearchSummary,
        providerId: "openai-default",
        modelId: "gpt-5-mini",
      },
    }

    const upgraded = configSchema.parse(migrate(v73Config))
    expect(upgraded.searchSummary).toEqual({
      enabled: false,
      providerId: "openai-default",
      modelId: "gpt-5-mini",
    })
  })

  it("is idempotent and preserves an explicit enabled value", () => {
    const enabledConfig = {
      ...structuredClone(DEFAULT_CONFIG),
      searchSummary: {
        enabled: true,
        providerId: "openai-default",
        modelId: "gpt-5-mini",
      },
    }

    expect(migrate(enabledConfig)).toEqual(enabledConfig)
    expect(migrate(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG)
  })
})
