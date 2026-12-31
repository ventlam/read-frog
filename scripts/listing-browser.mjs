import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import { setTimeout as delay } from "node:timers/promises"
import { chromium } from "playwright-core"
import { dashboard, item, readNotes, syncListings } from "./store-listing.mjs"

const profile = join(homedir(), ".skim-ai", "release-chrome")
const url = `${dashboard}/edit/listing?hl=en`
const languages = {
  zh: /(?:\bzh[-_]CN\b|Chinese \(China\)|Chinese \(Simplified\)|简体中文)/i,
  en: /^English\s*[-–—]\s*en(?:\s|$)|^English(?:\s*\(default\))?$|^英语\s*[-–—]\s*en(?:\s|$)/i,
}

async function until(check, message, timeout = 20000) {
  const deadline = Date.now() + timeout
  do {
    if (await check())
      return
    await delay(250)
  } while (Date.now() < deadline)
  throw new Error(message)
}

function checkTarget(page) {
  const current = new URL(page.url())
  if (!["/edit", "/edit/listing", "/edit/package"].some(path => current.origin + current.pathname === dashboard + path))
    throw new Error("Expected the Skim AI editor in DraftAI. Run pnpm release:login if Google needs verification.")
}

function checkLogin(page) {
  const current = new URL(page.url())
  if (current.origin === "https://accounts.google.com")
    throw new Error("Google sign-in required in the dedicated Chrome profile. Run pnpm release:login.")
  if (current.origin === "https://chrome.google.com" && current.pathname === "/webstore/devconsole/register")
    throw new Error("This Google account cannot manage DraftAI. Run pnpm release:login and choose the existing DraftAI account.")
}

export function dashboardEditor(page) {
  const field = page.getByRole("textbox", { name: /^(?:Detailed )?Description\s*\*?$|^详细说明|^说明|^详细描述/i }).filter({ visible: true }).or(page.locator("textarea[maxlength=\"16000\"]:visible"))
  const save = page.getByRole("button", { name: /^(?:Save draft|保存草稿)$/i })
  const picker = page.getByRole("combobox", { name: /^(?:Language|语言)$/i })

  async function openListing() {
    await page.goto(url, { waitUntil: "domcontentloaded" })
    await until(async () => {
      checkLogin(page)
      return page.url().startsWith(`${dashboard}/edit`)
        && await page.getByText(item, { exact: false }).first().isVisible()
    }, "Cannot open DraftAI / Skim AI. Run pnpm release:login, complete verification and quit the dedicated Chrome instance.", 90000)
    checkTarget(page)
    await field.waitFor({ state: "visible" })
    await picker.waitFor({ state: "visible" })
    checkTarget(page)
  }

  async function select(locale) {
    checkTarget(page)
    const language = languages[locale]
    const selected = () => picker.evaluate((element) => {
      if (element instanceof HTMLSelectElement)
        return element.selectedOptions[0]?.text ?? ""
      return element.querySelector("[aria-selected=\"true\"]")?.textContent || element.value || element.getAttribute("aria-valuetext") || element.textContent || ""
    })
    if (!language.test((await selected()).trim())) {
      if (await picker.evaluate(element => element instanceof HTMLSelectElement)) {
        const label = await picker.locator("option").filter({ hasText: language }).textContent()
        await picker.selectOption({ label })
      }
      else {
        await picker.click()
        await page.getByRole("option", { name: language }).filter({ visible: true }).click()
      }
    }
    await until(async () => language.test((await selected()).trim()) && await field.count() === 1
      && await field.inputValue().then(text => text.includes("Skim AI") && /\p{Script=Han}/u.test(text) === (locale === "zh")),
    `No matching Skim AI description for ${locale}`)
    checkTarget(page)
  }

  async function verifyPackage(version) {
    await page.goto(`${dashboard}/edit/package?hl=en`, { waitUntil: "domcontentloaded" })
    checkLogin(page)
    await page.getByText(item, { exact: false }).first().waitFor()
    checkTarget(page)
    const cell = page.getByRole("table", { name: /^(?:Draft|草稿)$/i })
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /^(?:Version|版本)$/i }) })
      .getByRole("cell", { name: version, exact: true })
    await cell.waitFor({ state: "visible" })
    checkTarget(page)
  }

  return {
    reload: openListing,
    verifyPackage,
    async read(locale) {
      await select(locale)
      return field.inputValue()
    },
    async save(locale, next) {
      await select(locale)
      await field.fill(next)
      checkTarget(page)
      if (await field.inputValue() !== next)
        throw new Error("Description changed before save")
      await save.click()
      await until(async () => page.getByText(/^(?:Item saved|Draft saved|Saved draft|Changes saved|草稿已保存|已保存草稿)[.!。]?$/i).first().isVisible(),
        `No confirmation after saving ${locale}`)
      await openListing()
      await select(locale)
      if (await field.inputValue() !== next)
        throw new Error(`Could not read back the saved ${locale} description`)
    },
  }
}

async function withChrome(fn) {
  if (process.env.CI)
    throw new Error("Run the listing editor locally")
  mkdirSync(profile, { recursive: true, mode: 0o700 })
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chrome", headless: false, locale: "en-US", viewport: { width: 1440, height: 1000 },
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    return await fn(page)
  }
  finally {
    await context.close()
  }
}

export async function checkListings(version, notes, preview) {
  return withChrome(async (page) => {
    const editor = dashboardEditor(page)
    if (!preview)
      await editor.verifyPackage(version)
    await editor.reload()
    const updates = await syncListings(editor, version, notes, preview)
    for (const { locale, original, next } of updates)
      console.log(locale, original.length, "→", next.length, preview ? "preview only" : "saved and verified")
  })
}

// Local Chrome translation only. A paired .en.md file or --en bypasses model downloads.
export async function translateNotes(lines) {
  return withChrome(async (page) => {
    const origin = "http://localhost/skim-release"
    await page.route(origin, route => route.fulfill({ contentType: "text/html", body: "<button>Translate release notes on device</button>" }))
    await page.goto(origin)
    await page.evaluate((input) => {
      document.querySelector("button").onclick = () => {
        window.translation = (async () => {
          const translator = await Translator.create({ sourceLanguage: "zh", targetLanguage: "en" })
          try {
            return await Promise.all(input.map(text => translator.translate(text)))
          }
          finally {
            translator.destroy()
          }
        })()
      }
    }, lines)
    await page.getByRole("button").click()
    return page.evaluate(() => window.translation)
  }).catch((cause) => {
    throw new Error("Local translation unavailable. Add releases/<version>.en.md or pass --en followed by English notes.", { cause })
  })
}

if (import.meta.main) {
  const login = process.argv[2] === "login"
  const current = JSON.parse(readFileSync("package.json", "utf8")).version
  const version = login ? current : (process.argv[2] ?? current)
  const notes = readNotes(version)
  if (login) {
    if (process.env.CI)
      throw new Error("Sign in on the release Mac")
    mkdirSync(profile, { recursive: true, mode: 0o700 })
    console.log("Sign in to the Google account managing DraftAI. Once Skim AI opens, quit this dedicated Chrome with Cmd+Q. The bilingual preview will start automatically.")
    execFileSync("open", ["-n", "-W", "-a", "Google Chrome", "--args", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", url])
  }
  await checkListings(version, notes, true)
  console.log("Verified DraftAI / Skim AI in the dedicated Chrome profile. Both descriptions are readable. No changes saved.")
}
