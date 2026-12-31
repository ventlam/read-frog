import type { MigrationFunction } from "./migration-scripts/types"
import type { Config } from "@/types/config/config"
import { i18n } from "#imports"
import { configSchema } from "@/types/config/config"
import { CONFIG_SCHEMA_VERSION } from "../constants/config"
import { logger } from "../logger"
import { ConfigVersionTooNewError } from "./errors"

export const LATEST_SCHEMA_VERSION = CONFIG_SCHEMA_VERSION

const MIGRATION_FILENAME_RE = /\/v(\d+)-to-v(\d+)\.ts$/

export function registerMigrations(modules: Record<string, MigrationFunction>, latest: number) {
  const scripts: Record<number, MigrationFunction> = {}
  for (const [path, migrate] of Object.entries(modules)) {
    const match = path.match(MIGRATION_FILENAME_RE)
    if (!match || Number(match[1]) + 1 !== Number(match[2]) || Number(match[1]) < 1 || Number(match[2]) > latest)
      throw new Error(`Invalid migration step: ${path}`)
    const target = Number(match[2])
    if (scripts[target])
      throw new Error(`Duplicate migration to version ${target}`)
    scripts[target] = migrate
  }
  for (let target = 2; target <= latest; target++) {
    if (!scripts[target])
      throw new Error(`Missing migration to version ${target}`)
  }
  return scripts
}

const modules = import.meta.glob<MigrationFunction>(["./migration-scripts/v*-to-v*.ts"], { eager: true, import: "migrate" })
export const migrationScripts = registerMigrations(modules, CONFIG_SCHEMA_VERSION)

logger.log("Loaded migration modules:", migrationScripts)

export async function runMigration(version: number, config: any): Promise<any> {
  const migrationFn = migrationScripts[version]

  if (!migrationFn) {
    throw new Error(`Migration function for version ${version} not found`)
  }

  return migrationFn(config)
}

export async function migrateConfig(originalConfig: unknown, originalConfigSchemaVersion: number): Promise<Config> {
  if (originalConfigSchemaVersion > CONFIG_SCHEMA_VERSION) {
    throw new ConfigVersionTooNewError(i18n.t("options.config.sync.versionTooNew"))
  }

  if (originalConfigSchemaVersion < CONFIG_SCHEMA_VERSION) {
    let currentVersion = originalConfigSchemaVersion
    while (currentVersion < CONFIG_SCHEMA_VERSION) {
      const nextVersion = currentVersion + 1
      originalConfig = await runMigration(nextVersion, originalConfig)
      currentVersion = nextVersion
    }
  }

  const parseResult = configSchema.safeParse(originalConfig)
  if (!parseResult.success) {
    throw new Error(`${i18n.t("options.config.sync.validationError")}: ${parseResult.error.message}`)
  }

  return parseResult.data
}
