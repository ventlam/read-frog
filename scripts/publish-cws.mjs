import { Buffer } from "node:buffer"
import { sign } from "node:crypto"
import { readFileSync } from "node:fs"
import process from "node:process"
import { setTimeout as delay } from "node:timers/promises"
import { verifyWorkflowAccess, waitForLocalChrome } from "./listing-gate.mjs"
import { checkRelease, compareVersions, verifyPackage } from "./skim-release.mjs"
import { item, publisher, readNotes } from "./store-listing.mjs"

const tokenUrl = "https://oauth2.googleapis.com/token"
const storeUrl = "https://chromewebstore.googleapis.com"
const resource = `publishers/${publisher}/items/${item}`

async function request(url, options) {
  const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(120000) })
  // Never log token responses, raw request bodies, or arbitrary server messages.
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const code = data.error?.status ?? data.error
    const reason = typeof code === "string" && /^[\w-]{1,60}$/.test(code) ? code : "Check the developer dashboard"
    throw new Error(`${url === tokenUrl ? "Google OAuth" : url.split(":").pop()} HTTP ${response.status} (${reason})`)
  }
  return data
}

export async function authenticate(credentials) {
  let account
  try {
    account = JSON.parse(credentials)
  }
  catch {
    throw new Error("Missing or invalid CWS_SERVICE_ACCOUNT_JSON")
  }
  if (account?.type !== "service_account" || !account.client_email?.endsWith(".iam.gserviceaccount.com") || !account.private_key)
    throw new Error("Expected a Google service account key")
  const iat = Math.floor(Date.now() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url")
  const header = encode({ alg: "RS256", typ: "JWT", kid: account.private_key_id })
  const claims = encode({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/chromewebstore",
    aud: tokenUrl,
    iat,
    exp: iat + 3600,
  })
  const message = `${header}.${claims}`
  const signature = sign("RSA-SHA256", Buffer.from(message), account.private_key)
  const token = await request(tokenUrl, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${message}.${signature.toString("base64url")}`,
    }),
  })
  if (!token.access_token)
    throw new Error("Google OAuth returned no access token")
  return token.access_token
}

function versions(revision) {
  return revision?.distributionChannels?.map(channel => channel.crxVersion) ?? []
}

async function poll(read, ready, wait) {
  for (let attempt = 0; attempt < 30; attempt++) {
    await wait(4000)
    const status = await read()
    if (ready(status))
      return status
  }
  throw new Error("Store status did not settle within two minutes. Check the dashboard before retrying.")
}

export async function publish({ token, version, zip, mode, cancelPending = "", wait = delay, verifyListing = waitForLocalChrome }) {
  if (!["dryRun", "uploadOnly", "publish"].includes(mode) || (cancelPending && mode !== "publish"))
    throw new Error("Invalid release mode or cancellation request")
  async function call(method, body) {
    const upload = method === "upload"
    const result = await request(`${storeUrl}${upload ? "/upload" : ""}/v2/${resource}:${method}`, {
      method: method === "fetchStatus" ? "GET" : "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": upload ? "application/zip" : "application/json",
      },
      body,
    })
    if (method !== "cancelSubmission" && (result.name !== resource || (result.itemId && result.itemId !== item)))
      throw new Error("Unexpected Chrome Web Store item")
    return result
  }

  const read = () => call("fetchStatus")
  const status = await read()
  const live = versions(status.publishedItemRevisionStatus)
  const pending = status.submittedItemRevisionStatus
  const queued = versions(pending)
  const state = pending?.state
  console.log(`DraftAI / Skim AI — published ${live.join(", ") || "none"}, submission ${state ?? "none"} ${queued.join(", ")}`)
  if (mode === "dryRun")
    return "DRY_RUN"
  if (status.takenDown || status.warned || status.lastAsyncUploadState === "IN_PROGRESS" || state === "STAGED")
    throw new Error("Check the dashboard for policy issues, an ongoing upload or a staged release")
  if (live.some(v => compareVersions(v, version) > 0))
    throw new Error("A newer version is already published")
  if (live.includes(version))
    return "ALREADY_PUBLISHED"
  if (state === "PENDING_REVIEW") {
    if (queued.includes(version))
      return "ALREADY_SUBMITTED"
    if (!cancelPending || queued.length !== 1 || queued[0] !== cancelPending || compareVersions(cancelPending, version) >= 0)
      throw new Error("Another version is in review. Leave it in place or manually specify its exact version to replace it.")
    await call("cancelSubmission")
    await poll(read, (current) => {
      const revision = current.submittedItemRevisionStatus
      if (revision?.state === "PENDING_REVIEW")
        return false
      if ((revision && revision.state !== "CANCELLED") || versions(current.publishedItemRevisionStatus).join() !== live.join())
        throw new Error("Unexpected state after cancellation")
      return true
    }, wait)
  }
  else if (cancelPending || (state && !["CANCELLED", "REJECTED"].includes(state))) {
    throw new Error("Unexpected submission state. Check the developer dashboard.")
  }

  const upload = await call("upload", zip)
  if (upload.uploadState === "IN_PROGRESS") {
    await poll(read, ({ lastAsyncUploadState: value }) => {
      if (value === "FAILED" || value === "NOT_FOUND")
        throw new Error("Asynchronous upload failed")
      return value === "SUCCEEDED"
    }, wait)
  }
  else if (upload.uploadState !== "SUCCEEDED" || upload.crxVersion !== version) {
    throw new Error("Upload failed or the uploaded version differs from package.json")
  }
  if (mode === "uploadOnly")
    return "UPLOADED"

  await verifyListing()
  const current = await read()
  if (current.warned || current.takenDown || current.lastAsyncUploadState === "IN_PROGRESS"
    || versions(current.publishedItemRevisionStatus).join() !== live.join()
    || (current.submittedItemRevisionStatus && !["CANCELLED", "REJECTED"].includes(current.submittedItemRevisionStatus.state))) {
    throw new Error("The store changed during listing verification. Check the draft before submitting.")
  }

  const submission = await call("publish", JSON.stringify({ publishType: "DEFAULT_PUBLISH", skipReview: false, blockOnWarnings: true }))
  if (!["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS"].includes(submission.state))
    throw new Error("Unexpected response to submission. Check the developer dashboard.")
  await poll(read, current => [current.submittedItemRevisionStatus, current.publishedItemRevisionStatus]
    .some(revision => ["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS"].includes(revision?.state) && versions(revision).includes(version)), wait)
  return submission.state
}

async function main() {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"))
  checkRelease(version, process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined)
  readNotes(version)
  if (process.env.CWS_PUBLISHER_ID !== publisher || process.env.CWS_EXTENSION_ID !== item)
    throw new Error("Configure the DraftAI publisher ID and Skim AI extension ID in chrome-web-store")
  const zip = readFileSync(verifyPackage(version))
  if (process.env.GITHUB_ACTIONS === "true") {
    verifyWorkflowAccess().read()
    console.log("Verified repository and commit status access.")
  }
  const token = await authenticate(process.env.CWS_SERVICE_ACCOUNT_JSON)
  const result = await publish({ token, version, zip, mode: process.env.CWS_MODE || "dryRun", cancelPending: process.env.CWS_CANCEL_PENDING })
  console.log(`Skim AI v${version} — ${result}`)
}

if (import.meta.main)
  await main()
