import { execFileSync } from "node:child_process"
import process from "node:process"
import { setTimeout as delay } from "node:timers/promises"
import { checkListings } from "./listing-browser.mjs"
import { api, checkReleaseAccount, gate } from "./listing-gate.mjs"
import { readNotes } from "./store-listing.mjs"

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim()
}

export async function finishRelease(runId) {
  checkReleaseAccount()
  const sha = git("rev-parse", "HEAD")
  const read = path => git("show", `${sha}:${path}`)
  const { version } = JSON.parse(read("package.json"))
  const notes = readNotes(version, read)
  const tag = `v${version}`
  if (runId && !/^\d+$/.test(runId))
    throw new Error("Expected a numeric release run ID")
  const deadline = Date.now() + 65 * 60 * 1000
  let verified = false
  let reported = false
  while (Date.now() < deadline) {
    if (!runId) {
      const runs = api(`actions/workflows/release.yml/runs?event=push&head_sha=${sha}`).workflow_runs
      runId = runs.find(run => run.head_branch === tag)?.id
      if (!runId) {
        await delay(8000)
        continue
      }
    }
    const run = api(`actions/runs/${runId}`)
    if (run.path !== ".github/workflows/release.yml" || run.head_sha !== sha
      || (run.head_branch !== tag && !(run.event === "workflow_dispatch" && run.head_branch === "main"))) {
      throw new Error("Expected the Skim AI release run for this exact commit")
    }
    if (!reported) {
      console.log(`Watching ${run.html_url}`)
      reported = true
    }
    if (run.status === "completed") {
      if (run.conclusion !== "success")
        throw new Error(`Check the release run ${run.html_url}`)
      console.log(`Completed ${run.html_url}`)
      return
    }
    if (run.status === "in_progress" && !verified) {
      const approval = gate(run, sha)
      const state = approval.read()
      if (state?.state === "pending" && state.creator?.login === "github-actions[bot]") {
        await checkListings(version, notes, false)
        const current = api(`actions/runs/${runId}`)
        if (current.run_attempt !== run.run_attempt || current.status !== "in_progress" || approval.read()?.id !== state.id)
          throw new Error("Release changed during verification. No approval sent.")
        approval.write("success", "Verified the draft version and both saved descriptions")
        verified = true
      }
    }
    await delay(10000)
  }
  throw new Error("Timed out waiting for the release workflow")
}

if (import.meta.main)
  await finishRelease(process.argv[2])
