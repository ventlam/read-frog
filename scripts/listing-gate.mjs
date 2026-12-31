import { execFileSync } from "node:child_process"
import process from "node:process"
import { setTimeout as delay } from "node:timers/promises"

const repositoryId = "1248759189"
let repo

// Keep intermittent failures on read requests from interrupting an uploaded draft.
// Writes are never retried automatically.
function github(args, readOnly = true) {
  for (let attempt = 1; ; attempt++) {
    try {
      return execFileSync("gh", ["api", ...args], {
        encoding: "utf8",
        stdio: "pipe",
        timeout: 30000,
        maxBuffer: 4 * 1024 * 1024,
      }).trim()
    }
    catch (error) {
      if (!readOnly || attempt >= 3 || !/EOF|timed? ?out|ECONNRESET|HTTP 50[0234]|ETIMEDOUT/i.test(error.message))
        throw error
    }
  }
}

function repository() {
  repo ??= github([`repositories/${repositoryId}`, "--jq", ".full_name"])
  if (!repo.startsWith("ventlam/"))
    throw new Error("Unexpected repository owner")
  return repo
}

export function api(path, ...args) {
  return JSON.parse(github([`repos/${repository()}/${path}`, ...args], !args.length))
}

export function checkReleaseAccount() {
  if (github(["user", "--jq", ".login"]) !== "ventlam")
    throw new Error("Sign in to GitHub CLI as ventlam before checking the listing")
  const origin = execFileSync("git", ["remote", "get-url", "--push", "origin"], { encoding: "utf8" }).trim()
  const name = origin.replace(/^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)/, "").replace(/\.git$/, "")
  if (name !== repository())
    throw new Error("Expected the Skim AI origin")
}

export function verifyWorkflowAccess() {
  if (process.env.GITHUB_REPOSITORY_ID !== repositoryId || process.env.GITHUB_REPOSITORY !== repository())
    throw new Error("Wrong GitHub repository")
  return gate({ id: process.env.GITHUB_RUN_ID, run_attempt: process.env.GITHUB_RUN_ATTEMPT }, process.env.GITHUB_SHA)
}

export function gate(run, sha) {
  if (!/^\d+$/.test(String(run.id)) || !/^\d+$/.test(String(run.run_attempt)) || !/^[0-9a-f]{40}$/.test(sha))
    throw new Error("Missing GitHub run identity")
  const context = `Skim AI / listing ${run.id}.${run.run_attempt}`
  const url = `https://github.com/${repository()}/actions/runs/${run.id}/attempts/${run.run_attempt}`
  return {
    read() {
      const statuses = api(`commits/${sha}/statuses?per_page=100`)
      return statuses.find(status => status.context === context && status.target_url === url)
    },
    write(state, description) {
      api(`statuses/${sha}`, "-f", `context=${context}`, "-f", `target_url=${url}`, "-f", `state=${state}`, "-f", `description=${description}`)
    },
  }
}

export async function awaitListing(approval, wait = delay) {
  approval.write("pending", "Waiting for the local Chrome listing check")
  try {
    for (let i = 0; i < 120; i++) {
      await wait(10000)
      const latest = approval.read()
      if (latest?.state === "success" && latest.creator?.login === "ventlam")
        return
      if (latest && latest.state !== "pending")
        throw new Error("Unrecognized listing approval")
    }
    throw new Error("No verified Chrome listing within 20 minutes. The draft was not submitted.")
  }
  catch (error) {
    approval.write("failure", "Listing verification incomplete. No submission.")
    throw error
  }
}

export function waitForLocalChrome() {
  console.log("Draft uploaded. Waiting for both descriptions to be saved and verified on the release Mac.")
  return awaitListing(verifyWorkflowAccess())
}
