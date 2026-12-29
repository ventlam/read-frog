import { describe, expect, it } from "vitest"
import { parseDetectedLanguageCode } from "@/utils/prompts/language-detection"
import {
  detectChineseScript,
  isShortChineseTextInTargetLanguage,
  isTextAlreadyInTargetLanguage,
  SIMPLIFIED_CHAR_SET,
  TRADITIONAL_CHAR_SET,
} from "../translate-variants"

describe("target-language skip for Chinese and mixed-script text (real franc)", () => {
  it("keeps Simplified and Traditional discriminator sets strictly disjoint", () => {
    const overlap = [...SIMPLIFIED_CHAR_SET].filter(ch => TRADITIONAL_CHAR_SET.has(ch))
    expect(overlap).toEqual([])
  })

  it("skips short Simplified Chinese X tweet with embedded English brand and emoticon", async () => {
    const tweet = "DeepSeek 大佬写的年终总结，真实热血之士啊，敬佩 ;)"
    expect(tweet.length).toBeLessThan(50)
    await expect(isTextAlreadyInTargetLanguage(tweet, "cmn")).resolves.toBe(true)
  })

  it("does not misclassify short English-led attribution tag as Simplified Chinese", async () => {
    const tag = "From 📢 哨兵B哥"
    expect(isShortChineseTextInTargetLanguage(tag, "cmn")).toBe(false)
    await expect(isTextAlreadyInTargetLanguage(tag, "cmn")).resolves.toBe(false)
  })

  it("skips short pure Simplified Chinese comments (4+ Han chars) without skipping Japanese or Korean", async () => {
    await expect(isTextAlreadyInTargetLanguage("写得太好了！", "cmn")).resolves.toBe(true)
    await expect(isTextAlreadyInTargetLanguage("支持开源模型进步", "cmn")).resolves.toBe(true)

    // Japanese with Kana must never be skipped when target is Chinese
    await expect(isTextAlreadyInTargetLanguage("これは日本語のテストです。", "cmn")).resolves.toBe(false)
    await expect(
      isTextAlreadyInTargetLanguage(
        "これは日本語で書かれた十分に長い段落です。中国語への翻訳を選択したときは、日本語の文字を中国語と混同して翻訳を省略してはいけません。",
        "cmn",
      ),
    ).resolves.toBe(false)

    // Pure-Kanji Japanese UI heading marked with local lang="ja" OR root lang="ja" must not be skipped
    await expect(isTextAlreadyInTargetLanguage("個人情報保護方針", "cmn", "ja")).resolves.toBe(false)
    await expect(isTextAlreadyInTargetLanguage("新規登録", "cmn", undefined, "ja")).resolves.toBe(false)

    // Korean text (short AND long mixed Hangul+Hanja) must never be skipped
    await expect(isTextAlreadyInTargetLanguage("한국어 테스트 문장입니다.", "cmn")).resolves.toBe(false)
    const longKoreanHanja = "대법원 判決 最高法院 判例 民事訴訟 行政訴訟 刑事訴訟 判決要旨 原告 被告 上告 棄却 裁判 事件 審理"
    expect(longKoreanHanja.length).toBeGreaterThanOrEqual(50)
    await expect(isTextAlreadyInTargetLanguage(longKoreanHanja, "cmn")).resolves.toBe(false)
  })

  it("handles Simplified vs Traditional Chinese conversion accurately without false skips", async () => {
    const shortTradUi = "登錄密碼"
    const shortSimpUi = "登录密码"
    const shortTrad = "這是一個繁體中文短句測試，請確認繁簡區分。"
    const longTrad = "這是一個繁體中文的長段落測試，裡面包含許多繁體字與詞彙，用來驗證目標語言設為簡體中文時不會誤跳過，而設為繁體中文時能正確跳過翻譯。"
    const shortSimp = "这是一个简体中文短句测试，请确认繁简区分。"

    expect(detectChineseScript(shortTradUi)).toBe("cmn-Hant")
    expect(detectChineseScript(shortSimpUi)).toBe("cmn")
    expect(detectChineseScript(shortTrad)).toBe("cmn-Hant")
    expect(detectChineseScript(shortSimp)).toBe("cmn")

    // Target Simplified Chinese: skip Simplified, do NOT skip Traditional
    await expect(isTextAlreadyInTargetLanguage(shortSimpUi, "cmn")).resolves.toBe(true)
    await expect(isTextAlreadyInTargetLanguage(shortTradUi, "cmn")).resolves.toBe(false)
    await expect(isTextAlreadyInTargetLanguage(shortSimp, "cmn")).resolves.toBe(true)
    await expect(isTextAlreadyInTargetLanguage(shortTrad, "cmn")).resolves.toBe(false)
    await expect(isTextAlreadyInTargetLanguage(longTrad, "cmn")).resolves.toBe(false)

    // Target Traditional Chinese: skip Traditional (even when franc returns "cmn"), do NOT skip Simplified or ambiguous without Traditional hint
    await expect(isTextAlreadyInTargetLanguage(shortTradUi, "cmn-Hant")).resolves.toBe(true)
    await expect(isTextAlreadyInTargetLanguage(shortSimpUi, "cmn-Hant")).resolves.toBe(false)
    await expect(isTextAlreadyInTargetLanguage(shortTrad, "cmn-Hant")).resolves.toBe(true)
    await expect(isTextAlreadyInTargetLanguage(longTrad, "cmn-Hant")).resolves.toBe(true)
    await expect(isTextAlreadyInTargetLanguage(shortSimp, "cmn-Hant")).resolves.toBe(false)
    await expect(isTextAlreadyInTargetLanguage("人工智能", "cmn-Hant")).resolves.toBe(false)
  })

  it("parses case-sensitive ISO 639-3 code cmn-Hant from LLM language detection output", () => {
    expect(parseDetectedLanguageCode("cmn-Hant")).toBe("cmn-Hant")
    expect(parseDetectedLanguageCode("  CMN-HANT. ")).toBe("cmn-Hant")
    expect(parseDetectedLanguageCode("cmn")).toBe("cmn")
    expect(parseDetectedLanguageCode("und")).toBe("und")
    expect(parseDetectedLanguageCode("invalid-code")).toBeNull()
  })
})
