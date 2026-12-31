import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { awaitListing } from "./listing-gate.mjs"
import { makeListing, readNotes, releaseLines, syncListings } from "./store-listing.mjs"

const notes = { zh: ["保留关键数字", "预览章节"], en: ["Keep key figures", "Preview chapters"] }
const drafts = {
  zh: readFileSync("assets/skimai/商店描述-简体中文.txt", "utf8"),
  en: readFileSync("assets/skimai/商店描述-English.txt", "utf8"),
}

function editor() {
  const state = { ...drafts }
  return {
    read: vi.fn(async locale => state[locale]),
    save: vi.fn(async (locale, text) => { state[locale] = text }),
    reload: vi.fn(),
    verifyPackage: vi.fn(),
    state,
  }
}

describe("chrome Web Store release notes", () => {
  it("requires paired notes with one bullet per update", () => {
    expect(readNotes("0.1.4").en).toHaveLength(3)
    expect(() => releaseLines("Update")).toThrow()
    expect(() => readNotes("0.1.5", () => "- 中文")).toThrow()
    expect(() => readNotes("0.1.5", path => path.endsWith(".en.md") ? "- Fixed" : "- 一\n- 二")).toThrow()
  })

  it.each(["en", "zh"])("preserves the live %s description, including its footer", (locale) => {
    const before = drafts[locale].replace("Skim AI", "Skim AI 2026")
    const after = makeListing(before, locale, "0.1.5", notes)
    expect(after.startsWith(before.split(/最近更新|What's new/)[0])).toBe(true)
    expect(after).toContain(notes[locale].map(line => `• ${line}`).join("\n"))
    expect(after.endsWith(before.slice(before.lastIndexOf("\n\n")))).toBe(true)
    expect(after).not.toContain("v0.1.4")
    expect(makeListing(after, locale, "0.1.5", notes)).toBe(after)
  })

  it("handles missing versions and stops on unrecognized, newer or oversized text", () => {
    expect(makeListing("Skim AI\n\nWelcome!", "en", "0.1.5", notes)).toContain("What's new (v0.1.5)")
    for (const text of [drafts.zh, drafts.en.repeat(2), drafts.en.replace("v0.1.4", "v0.2.0"),
      drafts.en.replace("• Fixed", "Keep this: Fixed"), `Skim AI${"a".repeat(16000)}`])
      expect(() => makeListing(text, "en", "0.1.5", notes)).toThrow()
  })

  it("previews both languages without saving or approving", async () => {
    const page = editor()
    await syncListings(page, "0.1.5", notes, true)
    expect(page.read).toHaveBeenCalledTimes(2)
    expect(page.save).not.toHaveBeenCalled()
    expect(page.verifyPackage).not.toHaveBeenCalled()
  })

  it("checks both before saving and rejects concurrent edits", async () => {
    const page = editor()
    page.state.en = ""
    await expect(syncListings(page, "0.1.5", notes)).rejects.toThrow()
    expect(page.save).not.toHaveBeenCalled()
    page.read.mockResolvedValueOnce(drafts.zh).mockResolvedValueOnce(drafts.en).mockResolvedValueOnce("changed")
    await expect(syncListings(page, "0.1.5", notes)).rejects.toThrow("changed")
    expect(page.save).not.toHaveBeenCalled()
  })

  it("rechecks both saved languages after reload and only retries missing changes", async () => {
    const page = editor()
    page.reload.mockImplementationOnce(() => {
      page.state.en = drafts.en
    })
    await expect(syncListings(page, "0.1.5", notes)).rejects.toThrow("did not match")
    expect(page.verifyPackage).not.toHaveBeenCalled()
    await syncListings(page, "0.1.5", notes)
    expect(page.save.mock.calls.map(([locale]) => locale)).toEqual(["zh", "en", "en"])
    expect(page.verifyPackage).toHaveBeenCalledWith("0.1.5")
  })

  it("accepts only a verified owner status and times out safely", async () => {
    const approval = { write: vi.fn(), read: vi.fn().mockReturnValueOnce({ state: "success", creator: { login: "other" } }) }
    const tick = async () => {}
    await expect(awaitListing(approval, tick)).rejects.toThrow("Unrecognized")
    await expect(awaitListing(approval, tick)).rejects.toThrow("20 minutes")
    approval.read.mockReturnValueOnce({ state: "success", creator: { login: "ventlam" } })
    await expect(awaitListing(approval, tick)).resolves.toBeUndefined()
  })
})
