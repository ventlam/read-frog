import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium } from "playwright-core"
import { dashboardEditor } from "./listing-browser.mjs"
import { dashboard, item, readNotes, syncListings } from "./store-listing.mjs"

// Exercise real Chromium controls in a clean, offline context. Never contact the store.
for (const [redirect, expected] of [
  ["https://accounts.google.com/ServiceLogin", /Google sign-in required/],
  ["https://chrome.google.com/webstore/devconsole/register?hl=en", /cannot manage DraftAI/],
]) {
  const field = { filter: () => field, or: () => field }
  const login = dashboardEditor({
    goto: async () => {},
    url: () => redirect,
    getByRole: () => field,
    locator: () => field,
  })
  await assert.rejects(login.reload(), expected)
  await assert.rejects(login.verifyPackage("0.1.5"), expected)
}

const browser = await chromium.launch({ channel: "chrome", headless: true })
try {
  const page = await browser.newPage({ offline: true })
  const saved = {
    zh: readFileSync("assets/skimai/商店描述-简体中文.txt", "utf8"),
    en: readFileSync("assets/skimai/商店描述-English.txt", "utf8"),
  }
  const writes = []
  await page.exposeFunction("save", (lang, value) => {
    saved[lang] = value
    writes.push(lang)
  })
  const local = "https://localhost/test-store"
  await page.route("**/*", async (route) => {
    const url = route.request().url()
    if (!url.startsWith(`${local}/edit/`))
      return route.abort()
    const pkg = "<table aria-label=\"Draft\"><tr><th scope=\"row\">Version</th><td>0.1.5</td></tr></table>"
    const form = `<div role="combobox" aria-label="Language" aria-controls="languages">Chinese (China) – zh-CN (default)</div>`
      + `<div role="listbox" id="languages" hidden><div role="option" data-locale="zh">Chinese (China) – zh-CN (default)</div><div role="option" data-locale="en">English – en</div></div>`
      + `<textarea aria-label="Description*" maxlength="16000"></textarea><button>Save draft</button>`
      + `<script>const drafts = ${JSON.stringify(saved)};`
      + `const picker = document.querySelector("[role=combobox]"), field = document.querySelector("textarea");`
      + `let locale = "zh"; field.value = drafts.zh; picker.onclick = () => languages.hidden = false;`
      + `languages.onclick = ({target}) => {locale = target.dataset.locale; picker.textContent = target.textContent; languages.hidden = true; field.value = drafts[locale]};`
      + `document.querySelector("button").onclick = async () => { await window.save(locale,field.value);`
      + `document.body.insertAdjacentHTML("beforeend","<div>Item saved.</div>"); };</script>`
    await route.fulfill({ contentType: "text/html", body: `<meta charset=utf-8><p>ID: ${item}</p>${url.includes("/package?") ? pkg : form}` })
  })
  const editor = dashboardEditor({
    goto: (url, options) => page.goto(url.replace(dashboard, local), options),
    url: () => page.url().replace(local, dashboard),
    getByRole: page.getByRole.bind(page),
    getByText: page.getByText.bind(page),
    locator: page.locator.bind(page),
  })
  const notes = readNotes("0.1.4")
  await editor.verifyPackage("0.1.5")
  await editor.reload()
  await syncListings(editor, "0.1.5", notes, true)
  assert.equal(writes.length, 0)
  await syncListings(editor, "0.1.5", notes)
  assert.deepEqual(writes, ["zh", "en"])
  assert.ok(saved.zh.includes("最近更新（v0.1.5）") && saved.en.includes("What's new (v0.1.5)"))
  console.log("Offline Chrome verified both descriptions and the draft version.")
}
finally {
  await browser.close()
}
