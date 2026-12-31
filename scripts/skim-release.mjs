import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import process from "node:process"

export function versionParts(version) {
  if (!/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(version))
    throw new Error("Expected a three-part version such as 0.1.5")
  const parts = version.split(".").map(Number)
  if (parts.some(part => part > 65535) || !parts.some(Boolean))
    throw new Error("Invalid Chrome extension version")
  return parts
}

export function compareVersions(left, right) {
  const a = versionParts(left)
  const b = versionParts(right)
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

export function checkRelease(version, tag) {
  versionParts(version)
  if (tag && tag !== `v${version}`)
    throw new Error("Tag must match package.json")
  if (!readFileSync(`releases/${version}.md`, "utf8").trim())
    throw new Error("Missing release notes")
}

export function verifyPackage(version) {
  const zip = `.output/skim-aiextension-${version}-chrome.zip`
  const manifest = JSON.parse(execFileSync("unzip", ["-p", zip, "manifest.json"], { encoding: "utf8" }))
  if (manifest.version !== version || manifest.manifest_version !== 3 || manifest.name !== "__MSG_extName__")
    throw new Error("Unexpected Skim AI ZIP manifest or version")
  return zip
}

if (import.meta.main) {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"))
  checkRelease(version, process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined)
  verifyPackage(version)
  console.log(`Verified Skim AI v${version} ZIP and release notes`)
}
