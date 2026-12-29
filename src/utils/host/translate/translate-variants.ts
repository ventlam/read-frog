import type { LangCodeISO6393 } from "@read-frog/definitions"
import type { Config, InputTranslationLang } from "@/types/config/config"
import { isLLMProviderConfig } from "@/types/config/provider"
import { getDetectedCodeFromStorage, getFinalSourceCode } from "@/utils/config/languages"
import { resolveProviderConfig } from "@/utils/constants/feature-providers"
import { detectLanguage } from "@/utils/content/language"
import { logger } from "@/utils/logger"
import { getLocalConfig } from "../../config/storage"
import { prepareTranslationText } from "./text-preparation"
import { MIN_LENGTH_FOR_SKIP_LLM_DETECTION, shouldSkipByLanguage, translateTextCore } from "./translate-text"
import { getOrCreateWebPageContext } from "./webpage-context"
import { getOrGenerateWebPageSummary } from "./webpage-summary"

const MIN_LENGTH_FOR_TARGET_LANG_DETECTION = 50
const MIN_HAN_COUNT_FOR_SHORT_ZH_SKIP = 4
const MIN_HAN_RATIO_FOR_SHORT_ZH_SKIP = 0.6

const KANA_OR_HANGUL_PATTERN = /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\uFF66-\uFF9F\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/
const HAN_CHAR_PATTERN = /\p{Script=Han}/gu
const LETTER_CHAR_PATTERN = /\p{Letter}/gu

// Strictly disjoint high-frequency Simplified-only vs Traditional-only characters
// covering everyday, web UI, technical, and financial Chinese text.
export const SIMPLIFIED_CHAR_SET = new Set(
  "这为发时经们会国对来点长与么样说还实动过开进机学现问头当关给从产体电处区边号导认条达计总务运议标联构统确转传级类称听欢难选错读写结热汉见识观证变让应无书买卖画网车东马风龙鱼鸟门间语请话谢师资费际属极权检业习万专个录码软页线设账评视频载换显隐闭复贴储续误译阅历术讨据优测验项队场涨险响趋势报划准质价润环稳记忆协训练预滤异并执绪志调维护扩题组钮单签图讯暂赞邮货数范围规则状态户员审备迁试编删创启断补偿财税贷汇银债购销营亏损赢竞争胜败奖励罚诉讼弃释辩医药疗诊养卫龄岁梦爱恋亲邻乡县镇岛湾陆亚欧华侨厂矿农渔粮饮饭馆厅楼层铁钢铜铝铅钟镜灯炉烧汤饺饼盐酱鸡鸭鹅猪猫狮树叶麦枣樱苹蓝红绿黄宝钻桥舰轮轨辆驾驶赶跃迈脚脑脸齿颈肤泪脉脏肾肠胆气声乐戏剧诗赋册纸笔砚杂课讲绩毕硕仪装旧将虽纵尽于帮凭随连较颇蛮岂罢吗",
)
export const TRADITIONAL_CHAR_SET = new Set(
  "這為發時經們會國對來點長與麼樣說裡裏還實動過開進機學現問頭當關給從產體電處區邊號導認條達計總務運議標聯構統確轉傳級類稱聽歡難選錯讀寫結熱漢見識觀證變讓應無書買賣畫網車東馬風龍魚鳥門間語請話謝師資費際屬極權檢業習萬專個錄碼軟頁線設帳賬評視頻載換顯隱閉複貼儲續誤譯閱歷術討據優測驗項隊場漲險響趨勢報劃準質價潤環穩記憶協訓練預濾異並執緒誌調維護擴題組鈕單簽圖訊暫螢幕讚郵貨數範圍規則狀態戶員審備遷試編刪創啟斷補償財稅貸匯銀債購銷營虧損贏競爭勝敗獎勵罰訴訟棄卻釋辯醫藥療診養衛齡歲夢愛戀親鄰鄉縣鎮島灣陸亞歐華僑廠礦農漁糧飲飯館廳樓層鐵鋼銅鋁鉛鐘鏡燈爐燒湯麵餃餅鹽醬雞鴨鵝豬貓獅樹葉麥棗櫻蘋藍紅綠黃寶鑽橋艦輪軌輛駕駛趕躍邁腳腦臉齒頸膚髮淚脈臟腎腸膽氣聲樂戲劇詩詞賦冊紙筆硯雜課講績畢碩儀裝舊將雖縱盡於幫憑隨連較頗蠻豈罷嗎",
)

export interface PageTranslationDetectionOptions {
  /** Plain text for language detection when `text` contains HTML markup (e.g. translationOnly mode). */
  detectionText?: string
  /** Local element `lang` attribute(s) collected from actual text nodes (excluding document root `<html>`). */
  elementLang?: string
  /** Document root `<html lang="...">` attribute, used only as tie-breaker for ambiguous Han-only text. */
  rootLang?: string
}

async function getConfigOrThrow(): Promise<Config> {
  const config = await getLocalConfig()
  if (!config) {
    throw new Error("No global config when translate text")
  }
  return config
}

function getDetectionText(preparedText: string, detectionText?: string): string {
  if (detectionText !== undefined) {
    return prepareTranslationText(detectionText)
  }
  return preparedText
}

function isChineseTargetCode(targetCode: LangCodeISO6393): targetCode is "cmn" | "cmn-Hant" {
  return targetCode === "cmn" || targetCode === "cmn-Hant"
}

export function detectChineseScript(text: string): "cmn" | "cmn-Hant" | "ambiguous" {
  let simp = 0
  let trad = 0
  for (const ch of text) {
    if (SIMPLIFIED_CHAR_SET.has(ch)) {
      simp++
    }
    else if (TRADITIONAL_CHAR_SET.has(ch)) {
      trad++
    }
  }
  if (trad > 0 && simp === 0)
    return "cmn-Hant"
  if (simp > 0 && trad === 0)
    return "cmn"
  if (trad >= 2 && trad >= simp * 2)
    return "cmn-Hant"
  if (simp >= 2 && simp >= trad * 2)
    return "cmn"
  return "ambiguous"
}

function matchesChineseTarget(
  script: "cmn" | "cmn-Hant" | "ambiguous",
  targetCode: "cmn" | "cmn-Hant",
  langHint?: string,
): boolean {
  if (targetCode === "cmn") {
    return script !== "cmn-Hant"
  }
  // For Traditional Chinese target, require explicit Traditional script or explicit zh-Hant/TW/HK/MO hint
  // so ambiguous shared-Han phrases are not accidentally blocked when converting Simplified -> Traditional.
  if (script === "cmn-Hant") {
    return true
  }
  if (script === "ambiguous" && isExplicitTraditionalLang(langHint)) {
    return true
  }
  return false
}

function isExplicitTraditionalLang(lang?: string): boolean {
  if (!lang)
    return false
  const normalized = lang.trim().toLowerCase()
  return normalized.includes("hant") || normalized.includes("-tw") || normalized.includes("-hk") || normalized.includes("-mo")
}

function isExplicitSimplifiedLang(lang?: string): boolean {
  if (!lang)
    return false
  const normalized = lang.trim().toLowerCase()
  return normalized.includes("hans") || normalized.includes("-cn") || normalized.includes("-sg")
}

function langConflictsWithChineseTarget(lang: string | undefined, targetCode: "cmn" | "cmn-Hant"): boolean {
  if (!lang) {
    return false
  }
  const normalized = lang.trim().toLowerCase()
  if (!normalized) {
    return false
  }
  if (normalized.startsWith("ja") || normalized.startsWith("jp") || normalized.startsWith("ko")) {
    return true
  }
  if (targetCode === "cmn" && isExplicitTraditionalLang(normalized)) {
    return true
  }
  if (targetCode === "cmn-Hant" && isExplicitSimplifiedLang(normalized)) {
    return true
  }
  return false
}

export function isShortChineseTextInTargetLanguage(
  text: string,
  targetCode: LangCodeISO6393,
  elementLang?: string,
  rootLang?: string,
): boolean {
  if (!isChineseTargetCode(targetCode)) {
    return false
  }
  if (langConflictsWithChineseTarget(elementLang, targetCode)) {
    return false
  }
  if (KANA_OR_HANGUL_PATTERN.test(text)) {
    return false
  }
  const hanCount = text.match(HAN_CHAR_PATTERN)?.length ?? 0
  if (hanCount < MIN_HAN_COUNT_FOR_SHORT_ZH_SKIP) {
    return false
  }
  const letterCount = text.match(LETTER_CHAR_PATTERN)?.length ?? 0
  if (letterCount === 0 || hanCount / letterCount < MIN_HAN_RATIO_FOR_SHORT_ZH_SKIP) {
    return false
  }
  const script = detectChineseScript(text)
  // For pure shared-Han text with no local lang hint (e.g. Japanese UI label "新規登録" under <html lang="ja">),
  // respect root lang conflicts so Japanese/Korean/opposite-script pages are not skipped.
  if (script === "ambiguous" && !elementLang && langConflictsWithChineseTarget(rootLang, targetCode)) {
    return false
  }
  return matchesChineseTarget(script, targetCode, elementLang ?? rootLang)
}

export async function isTextAlreadyInTargetLanguage(
  text: string,
  targetCode: LangCodeISO6393,
  elementLang?: string,
  rootLang?: string,
): Promise<boolean> {
  if (isChineseTargetCode(targetCode) && KANA_OR_HANGUL_PATTERN.test(text)) {
    return false
  }

  if (text.length < MIN_LENGTH_FOR_TARGET_LANG_DETECTION) {
    return isShortChineseTextInTargetLanguage(text, targetCode, elementLang, rootLang)
  }

  const detected = await detectLanguage(text, { enableLLM: false })
  if (isChineseTargetCode(targetCode)) {
    if (detected === "cmn" || detected === "cmn-Hant") {
      if (langConflictsWithChineseTarget(elementLang, targetCode)) {
        return false
      }
      const script = detectChineseScript(text)
      if (script === "ambiguous" && !elementLang && langConflictsWithChineseTarget(rootLang, targetCode)) {
        return false
      }
      if (targetCode === "cmn-Hant") {
        // franc always reports Traditional Chinese as "cmn", so require Traditional script or explicit Traditional hint.
        return detected === "cmn-Hant" || matchesChineseTarget(script, "cmn-Hant", elementLang ?? rootLang)
      }
      return matchesChineseTarget(script, "cmn", elementLang ?? rootLang)
    }
    return false
  }

  return detected === targetCode
}

async function getWebPagePromptContext(
  providerConfig: ReturnType<typeof resolveProviderConfig>,
  enableAIContentAware: boolean,
  includeSummary: boolean,
): Promise<{ webTitle: string, webContent: string, webSummary?: string } | undefined> {
  if (!isLLMProviderConfig(providerConfig)) {
    return undefined
  }

  const webPageContext = await getOrCreateWebPageContext()
  if (!webPageContext) {
    return undefined
  }

  const webSummary = includeSummary
    ? await getOrGenerateWebPageSummary(webPageContext, providerConfig, enableAIContentAware)
    : undefined

  return {
    webTitle: webPageContext.webTitle,
    webContent: webPageContext.webContent,
    webSummary: webSummary ?? undefined,
  }
}

async function shouldSkipPageTranslation(
  config: Config,
  detectionText: string,
  elementLang?: string,
  rootLang?: string,
): Promise<boolean> {
  if (detectionText === "") {
    return false
  }

  // Respect explicit sourceCode selections (e.g. cmn-Hant -> cmn, cmn -> cmn-Hant, jpn -> cmn):
  // only run automatic target-language skip when source language is "auto".
  const allowAutoTargetSkip = config.language.sourceCode === "auto"

  if (
    allowAutoTargetSkip
    && config.translate.page.enableTargetLanguageSkip
    && await isTextAlreadyInTargetLanguage(detectionText, config.language.targetCode, elementLang, rootLang)
  ) {
    logger.info(`translateTextForPage: skipping translation because text is already in target language. text: ${detectionText}`)
    return true
  }

  // Skip translation if text is in skipLanguages list (page translation only)
  const { skipLanguages } = config.translate.page
  if (skipLanguages.length > 0 && detectionText.length >= MIN_LENGTH_FOR_SKIP_LLM_DETECTION) {
    const shouldSkip = await shouldSkipByLanguage(
      detectionText,
      skipLanguages,
      config.languageDetection.mode === "llm",
    )
    if (shouldSkip) {
      logger.info(`translateTextForPage: skipping translation because text is in skip language list. text: ${detectionText}`)
      return true
    }
  }

  return false
}

async function translateTextUsingPageConfig(
  config: Config,
  text: string,
  options: {
    extraHashTags?: string[]
    detectionText?: string
    elementLang?: string
    rootLang?: string
    resolveWebPageContext?: (
      providerConfig: ReturnType<typeof resolveProviderConfig>,
    ) => Promise<{ webTitle?: string | null, webContent?: string | null, webSummary?: string | null } | undefined>
  } = {},
): Promise<string> {
  const preparedText = prepareTranslationText(text)
  if (preparedText === "") {
    return ""
  }

  const detectionText = getDetectionText(preparedText, options.detectionText)
  if (await shouldSkipPageTranslation(config, detectionText, options.elementLang, options.rootLang)) {
    return ""
  }

  const providerConfig = resolveProviderConfig(config, "translate")
  const webPageContext = options.resolveWebPageContext
    ? await options.resolveWebPageContext(providerConfig)
    : undefined

  return translateTextCore({
    text: preparedText,
    langConfig: config.language,
    providerConfig,
    enableAIContentAware: config.translate.enableAIContentAware,
    extraHashTags: options.extraHashTags,
    webPageContext,
  })
}

/**
 * Page translation — uses FEATURE_PROVIDER_DEFS['translate'].
 * Includes skip-language logic (page translation only).
 */
export async function translateTextForPage(
  text: string,
  options?: PageTranslationDetectionOptions,
): Promise<string> {
  const config = await getConfigOrThrow()

  return translateTextUsingPageConfig(config, text, {
    detectionText: options?.detectionText,
    elementLang: options?.elementLang,
    rootLang: options?.rootLang,
    resolveWebPageContext: providerConfig =>
      getWebPagePromptContext(providerConfig, config.translate.enableAIContentAware, true),
  })
}

/**
 * Page title translation — uses page translation settings, but always treats the
 * current source title as the webpage title context.
 */
export async function translateTextForPageTitle(text: string): Promise<string> {
  const config = await getConfigOrThrow()
  const rootLang = typeof document !== "undefined" ? document.documentElement?.getAttribute("lang")?.trim() || undefined : undefined

  return translateTextUsingPageConfig(config, text, {
    extraHashTags: ["pageTitleTranslation"],
    rootLang,
    resolveWebPageContext: async (providerConfig) => {
      const webPageContext = config.translate.enableAIContentAware
        ? await getWebPagePromptContext(providerConfig, true, false)
        : undefined
      return {
        webTitle: text,
        webContent: webPageContext?.webContent,
        webSummary: webPageContext?.webSummary,
      }
    },
  })
}

async function resolveInputLang(
  lang: InputTranslationLang,
  globalLangConfig: Config["language"],
): Promise<LangCodeISO6393> {
  if (lang === "sourceCode") {
    const detectedCode = await getDetectedCodeFromStorage()
    return getFinalSourceCode(globalLangConfig.sourceCode, detectedCode)
  }
  if (lang === "targetCode") {
    return globalLangConfig.targetCode
  }
  return lang
}

/**
 * Input translation — uses FEATURE_PROVIDER_DEFS['inputTranslation'].
 */
export async function translateTextForInput(
  text: string,
  fromLang: InputTranslationLang,
  toLang: InputTranslationLang,
): Promise<string> {
  const config = await getConfigOrThrow()
  const providerConfig = resolveProviderConfig(config, "inputTranslation")

  const resolvedFromLang = await resolveInputLang(fromLang, config.language)
  const resolvedToLang = await resolveInputLang(toLang, config.language)

  if (resolvedFromLang === resolvedToLang) {
    return ""
  }

  const webPageContext = await getWebPagePromptContext(
    providerConfig,
    config.translate.enableAIContentAware,
    true,
  )

  return translateTextCore({
    text,
    langConfig: {
      sourceCode: resolvedFromLang,
      targetCode: resolvedToLang,
      level: config.language.level,
    },
    extraHashTags: [`inputTranslation:${fromLang}->${toLang}`],
    providerConfig,
    enableAIContentAware: config.translate.enableAIContentAware,
    webPageContext,
  })
}
