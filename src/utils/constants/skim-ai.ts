const repo = "https://github.com/ventlam/skimai"
const guide = `${repo}/blob/main/README.zh-CN.md`

export const SKIM_AI_LINKS = {
  repo,
  issues: `${repo}/issues`,
  releases: `${repo}/releases`,
  privacy: `${repo}/blob/main/PRIVACY.md`,
  providerGuide: `${guide}#模型配置`,
  styleGuide: `${guide}#译文样式`,
  prompts: `${guide}#翻译提示词`,
  reviews: "https://chromewebstore.google.com/detail/peiomhlldhfamdimabodlicfaegkldmh/reviews",
} as const
