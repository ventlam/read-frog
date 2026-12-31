import { describe, expect, it } from "vitest"
import { CONFIG_SCHEMA_VERSION } from "@/utils/constants/config"
import { ConfigVersionTooNewError } from "../errors"
import { migrateConfig, registerMigrations } from "../migration"

describe("migrateConfig", () => {
  it("should throw ConfigVersionTooNewError when schema version is newer than current", async () => {
    const futureVersion = CONFIG_SCHEMA_VERSION + 1
    const config = {}

    await expect(migrateConfig(config, futureVersion))
      .rejects
      .toThrow(ConfigVersionTooNewError)
  })
})

describe("migration registration", () => {
  const fn = (input: unknown) => input
  it("rejects skipped steps, duplicate targets and incomplete chains", () => {
    expect(() => registerMigrations({ "./v001-to-v003.ts": fn }, 3)).toThrow("Invalid")
    expect(() => registerMigrations({ "./a/v001-to-v002.ts": fn, "./b/v001-to-v002.ts": fn }, 2)).toThrow("Duplicate")
    expect(() => registerMigrations({ "./v002-to-v003.ts": fn }, 3)).toThrow("Missing")
  })
})
