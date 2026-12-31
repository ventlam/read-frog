import { Buffer } from "node:buffer"
import { afterEach, describe, expect, it, vi } from "vitest"
import { publish } from "./publish-cws.mjs"
import { checkRelease, compareVersions, versionParts } from "./skim-release.mjs"

const item = "peiomhlldhfamdimabodlicfaegkldmh"
const name = `publishers/35ab238d-9584-4536-854d-bea0e41d8ceb/items/${item}`
const options = { token: "mock", version: "0.1.5", zip: Buffer.from("test"), mode: "publish", wait: async () => {}, verifyListing: async () => {} }
const success = { uploadState: "SUCCEEDED", crxVersion: "0.1.5" }
const pending = { state: "PENDING_REVIEW" }

function status(published, submitted, state = "PENDING_REVIEW") {
  return {
    publishedItemRevisionStatus: { state: "PUBLISHED", distributionChannels: [{ crxVersion: published }] },
    submittedItemRevisionStatus: submitted ? { state, distributionChannels: [{ crxVersion: submitted }] } : undefined,
  }
}

function mockStore(...responses) {
  const calls = []
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    const method = url.split(":").pop()
    const path = method === "upload" ? "/upload/v2" : "/v2"
    expect(url).toBe(`https://chromewebstore.googleapis.com${path}/${name}:${method}`)
    expect(init.method).toBe(method === "fetchStatus" ? "GET" : "POST")
    if (method === "upload")
      expect(init.body).toBe(options.zip)
    if (method === "publish")
      expect(JSON.parse(init.body)).toEqual({ publishType: "DEFAULT_PUBLISH", skipReview: false, blockOnWarnings: true })
    calls.push(method)
    const response = responses.shift()
    if (!response)
      throw new Error("Unexpected request")
    if (response instanceof Response)
      return response
    return Response.json({ name, itemId: item, ...response })
  }))
  return calls
}

afterEach(() => vi.unstubAllGlobals())

describe("skim AI release", () => {
  it("checks Chrome version ranges and rejects unrelated tags", () => {
    expect(compareVersions("0.1.10", "0.1.9")).toBeGreaterThan(0)
    for (const version of ["0.1.04", "v0.1.5", "0.0.0", "1.65536.0", "1.0.0-beta"])
      expect(() => versionParts(version)).toThrow()
    expect(() => checkRelease("0.1.4", "v0.1.3")).toThrow("Tag")
  })

  it("only fetches status on a dry run", async () => {
    const calls = mockStore(status("0.1.4"))
    await expect(publish({ ...options, mode: "dryRun" })).resolves.toBe("DRY_RUN")
    expect(calls).toEqual(["fetchStatus"])
  })

  it("uploads a draft without submitting it", async () => {
    const calls = mockStore(status("0.1.4"), success)
    await expect(publish({ ...options, mode: "uploadOnly" })).resolves.toBe("UPLOADED")
    expect(calls).toEqual(["fetchStatus", "upload"])
  })

  it("waits for asynchronous processing and verifies the submitted version", async () => {
    const calls = mockStore(status("0.1.4"), { uploadState: "IN_PROGRESS" }, { lastAsyncUploadState: "IN_PROGRESS" },
      { lastAsyncUploadState: "SUCCEEDED" }, status("0.1.4"), pending, status("0.1.4"), status("0.1.4", "0.1.5"))
    await expect(publish(options)).resolves.toBe("PENDING_REVIEW")
    expect(calls).toEqual(["fetchStatus", "upload", "fetchStatus", "fetchStatus", "fetchStatus", "publish", "fetchStatus", "fetchStatus"])
  })

  it.each([
    [status("0.1.5"), "ALREADY_PUBLISHED"],
    [status("0.1.4", "0.1.5"), "ALREADY_SUBMITTED"],
  ])("skips duplicate releases", async (current, result) => {
    const calls = mockStore(current)
    await expect(publish(options)).resolves.toBe(result)
    expect(calls).toEqual(["fetchStatus"])
  })

  it.each([
    [status("0.1.6"), ""],
    [status("0.1.3", "0.1.4"), ""],
    [status("0.1.3", "0.1.4"), "0.1.2"],
    [status("0.1.3", "0.1.6"), "0.1.6"],
    [status("0.1.3", "0.1.4", "STAGED"), "0.1.4"],
    [{ name: "wrong-item" }, ""],
    [{ lastAsyncUploadState: "IN_PROGRESS" }, ""],
  ])("protects other releases and items", async (current, cancelPending) => {
    const calls = mockStore(current)
    await expect(publish({ ...options, cancelPending })).rejects.toThrow()
    expect(calls).toEqual(["fetchStatus"])
  })

  it("only replaces the requested older submission after cancellation completes", async () => {
    const current = status("0.1.3", "0.1.4")
    const calls = mockStore(current, new Response(null, { status: 204 }), current, status("0.1.3", "0.1.4", "CANCELLED"),
      success, status("0.1.3", "0.1.4", "CANCELLED"), pending, status("0.1.3", "0.1.5"))
    await expect(publish({ ...options, cancelPending: "0.1.4" })).resolves.toBe("PENDING_REVIEW")
    expect(calls).toEqual(["fetchStatus", "cancelSubmission", "fetchStatus", "fetchStatus", "upload", "fetchStatus", "publish", "fetchStatus"])
  })

  it.each([
    [{ ...success, crxVersion: "0.1.3" }],
    [{ uploadState: "FAILED" }],
    [{ uploadState: "IN_PROGRESS" }, { lastAsyncUploadState: "FAILED" }],
  ])("never publishes failed or mismatched uploads", async (...responses) => {
    const calls = mockStore(status("0.1.4"), ...responses)
    await expect(publish(options)).rejects.toThrow()
    expect(calls).not.toContain("publish")
  })

  it("keeps the draft if either description cannot be verified", async () => {
    const calls = mockStore(status("0.1.4"), success)
    const verifyListing = vi.fn().mockRejectedValue(new Error("listing mismatch"))
    await expect(publish({ ...options, verifyListing })).rejects.toThrow("listing mismatch")
    expect(calls).toEqual(["fetchStatus", "upload"])
  })

  it("stops if another submission arrived during the listing edit", async () => {
    const calls = mockStore(status("0.1.4"), success, status("0.1.4", "0.1.6"))
    await expect(publish(options)).rejects.toThrow("store changed")
    expect(calls).toEqual(["fetchStatus", "upload", "fetchStatus"])
  })

  it("does not repeat a POST after a store error or include response details in logs", async () => {
    const calls = mockStore(status("0.1.4"), success, status("0.1.4"), Response.json({ error: { message: "private" } }, { status: 403 }))
    await expect(publish(options)).rejects.toThrow(/^publish HTTP 403 \(Check the developer dashboard\)$/)
    expect(calls).toEqual(["fetchStatus", "upload", "fetchStatus", "publish"])
  })
})
