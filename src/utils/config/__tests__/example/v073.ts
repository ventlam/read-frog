import type { TestSeriesObject } from "./types"
import { testSeries as previous } from "./v072"

export const testSeries: TestSeriesObject = Object.fromEntries(
  Object.entries(previous).map(([id, { config }]) => [id, {
    description: "Adds independent model selection and YouTube summary preferences",
    config: {
      ...config,
      videoSummary: { providerId: null, modelId: null, prompt: "", chapters: true, timestamps: true, highlights: true, translate: true },
      searchSummary: { providerId: null, modelId: null },
    },
  }]),
)
