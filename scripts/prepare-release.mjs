import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import process from "node:process"
import { checkRelease, compareVersions, verifyPackage, versionParts } from "./skim-release.mjs"

const [, , version, ...changes] = process.argv
versionParts(version)
const tag = `v${version}`
const notes = `releases/${version}.md`
const unpacked = "frog-ai-extension"
const env = { ...process.env, SKIP_FREE_API: "true", WXT_SKIP_ENV_VALIDATION: "true" }
const run = (command, ...args) => execFileSync(command, args, { env, stdio: "inherit" })
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
const original = readFileSync("package.json", "utf8")
const pkg = JSON.parse(original)

if (git("branch", "--show-current") !== "main" || compareVersions(version, pkg.version) <= 0)
  throw new Error("Run on main with a version newer than package.json")
const inputs = ["src", "public", "scripts", "package.json", "pnpm-lock.yaml", "wxt.config.ts", "tsconfig.json", unpacked]
if (git("diff", "--cached", "--name-only") || git("status", "--porcelain", "--", ...inputs) || git("ls-files", "--others", "--", unpacked))
  throw new Error("Commit staged files and changes to build inputs first. Check the unpacked directory for local files.")
if (git("tag", "--list", tag) || git("ls-remote", "origin", `refs/tags/${tag}`))
  throw new Error(`${tag} already exists`)
if (changes.length) {
  if (changes.some(change => !change.trim()))
    throw new Error("Provide one short release note per argument")
  writeFileSync(notes, changes.map(change => `- ${change.trim()}\n`).join(""), { flag: "wx" })
}
checkRelease(version)

const backup = `assets/skimai/skim-ai-v${version}.zip`
if (existsSync(backup))
  throw new Error(`Backup already exists at ${backup}`)

try {
  writeFileSync("package.json", original.replace(`"version": "${pkg.version}"`, `"version": "${version}"`))
  run("pnpm", "type-check")
  run("pnpm", "test")
  run("pnpm", "zip")
  const zip = verifyPackage(version)
  mkdirSync("assets/skimai", { recursive: true })
  copyFileSync(zip, backup)
}
catch (error) {
  writeFileSync("package.json", original)
  throw error
}

// Only replace the clean, tracked unpacked files after the ZIP has passed validation.
for (const file of git("ls-files", "-z", "--", unpacked).split("\0").filter(Boolean))
  rmSync(file)
cpSync(".output/chrome-mv3", unpacked, { recursive: true })
run("git", "add", "-A", "--", "package.json", notes, unpacked)
run("git", "commit", "-m", `chore(release): ${tag}`, "--", "package.json", notes, unpacked)
run("git", "tag", tag)
run("git", "push", "--atomic", "origin", "HEAD:refs/heads/main", `refs/tags/${tag}`)
