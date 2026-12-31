// v0.1.4 always used the target language, even when the old settings page showed "off".
export function migrate(oldConfig: any): any {
  return {
    ...oldConfig,
    videoSummary: {
      providerId: null,
      modelId: null,
      prompt: "",
      chapters: true,
      timestamps: true,
      highlights: true,
      translate: true,
      ...oldConfig?.videoSummary,
    },
    searchSummary: { providerId: null, modelId: null, ...oldConfig?.searchSummary },
  }
}
