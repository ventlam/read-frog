import type { TestSeriesObject } from "./types"
import { testSeries as previous } from "./v073"

export const testSeries: TestSeriesObject = Object.fromEntries(
  Object.entries(previous).map(([id, { config }]) => [id, {
    description: "Adds searchSummary.enabled with default false",
    config: {
      ...config,
      searchSummary: {
        enabled: false,
        ...config.searchSummary,
      },
    },
  }]),
)
