import { readFileSync } from "node:fs"
import { compareVersions, versionParts } from "./skim-release.mjs"

export const publisher = "35ab238d-9584-4536-854d-bea0e41d8ceb"
export const item = "peiomhlldhfamdimabodlicfaegkldmh"
export const dashboard = `https://chrome.google.com/webstore/devconsole/${publisher}/${item}`
export const locales = ["zh", "en"]

export function releaseLines(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (!lines.length || lines.some(line => !/^- \S/.test(line)))
    throw new Error("Use one plain Markdown bullet (- text) per release note")
  return lines.map(line => line.slice(2))
}

export function readNotes(version, read = path => readFileSync(path, "utf8")) {
  versionParts(version)
  const zh = releaseLines(read(`releases/${version}.md`))
  const en = releaseLines(read(`releases/${version}.en.md`))
  if (en.length !== zh.length || zh.some(line => !/\p{Script=Han}/u.test(line))
    || en.some(line => !/[a-z]/i.test(line) || /\p{Script=Han}/u.test(line))) {
    throw new Error("Provide paired Simplified Chinese and English release notes")
  }
  return { zh, en }
}

export function makeListing(original, locale, version, notes) {
  versionParts(version)
  const zh = locale === "zh"
  const text = original.replaceAll("\r\n", "\n")
  if (!locales.includes(locale) || !text.includes("Skim AI") || !text.trim()
    || (/\p{Script=Han}/u.test(text) !== zh)) {
    throw new Error("Wrong description or language. Nothing submitted.")
  }
  const heading = zh ? `最近更新（v${version}）` : `What's new (v${version})`
  const section = [heading, ...notes[locale].map(line => `• ${line}`)].join("\n")
  const markers = [...text.matchAll(/^(?:最近更新|What's new|What’s new)[^\n]*$/gim)]
  let result
  if (markers.length === 0) {
    const footer = text.search(/^Skim AI (?:基于 Read Frog|is built on Read Frog)/m)
    const offset = footer < 0 ? text.trimEnd().length : footer
    result = `${text.slice(0, offset).trimEnd()}\n\n${section}${footer < 0 ? "" : `\n\n${text.slice(offset)}`}`
  }
  else {
    const header = markers[0][0].trim()
    const previous = /^(?:最近更新|What['’]s new)\s*[（(]v(\d+\.\d+\.\d+)[）)]$/i.exec(header)
    if (markers.length !== 1 || !previous || header.startsWith("最近更新") !== zh || compareVersions(previous[1], version) > 0)
      throw new Error("Ambiguous or newer release notes. Nothing submitted.")
    const start = markers[0].index
    const sectionEnd = text.indexOf("\n\n", start)
    const end = sectionEnd < 0 ? text.trimEnd().length : sectionEnd
    const bullets = text.slice(start, end).split("\n").slice(1)
    if (!bullets.length || bullets.some(line => !/^[•*-]\s+\S/.test(line)))
      throw new Error("Unrecognized release section. Preserve the draft and check the dashboard.")
    result = text.slice(0, start) + section + text.slice(end)
  }
  if (result.length > 16000)
    throw new Error("Description exceeds the Chrome Web Store character limit")
  return result
}

// Read both languages first. Never save if one of the drafts cannot be safely updated.
export async function syncListings(editor, version, notes, preview = false) {
  const updates = []
  for (const locale of locales) {
    const original = await editor.read(locale)
    const next = makeListing(original, locale, version, notes)
    updates.push({ locale, original, next })
  }
  if (!preview) {
    for (const { locale, original, next } of updates) {
      if (original === next)
        continue
      if (await editor.read(locale) !== original)
        throw new Error(`The ${locale} draft changed while preparing the release`)
      await editor.save(locale, next)
    }
    await editor.reload()
    for (const { locale, next } of updates) {
      if (await editor.read(locale) !== next)
        throw new Error(`The saved ${locale} description did not match after reloading`)
    }
    await editor.verifyPackage(version)
  }
  return updates
}
