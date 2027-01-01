// Disable search summary by default; Google AI Overview already covers most searches.
export function migrate(oldConfig: any): any {
  return {
    ...oldConfig,
    searchSummary: {
      enabled: false,
      providerId: null,
      modelId: null,
      ...oldConfig?.searchSummary,
    },
  }
}
