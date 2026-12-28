#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { loadSyncConfig, readCliVersion } from "./config.js";
import {
  syncDependabotConfig,
  validateDependabotConfig,
} from "./dependabotSync.js";
import { createUnifiedDiff, getErrorMessage, printHelp } from "./helpers.js";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface ParsedCliArgs {
  help: boolean;
  version: boolean;
  dryRun: boolean;
  validate: boolean;
  configPath?: string;
  order: Array<"dry-run" | "validate">;
}

function parseArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = {
    help: false,
    version: false,
    dryRun: false,
    validate: false,
    order: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "-h" || arg === "--help") {
      parsed.help = true;
      continue;
    }

    if (arg === "-v" || arg === "--version") {
      parsed.version = true;
      continue;
    }

    if (arg === "--dry-run") {
      parsed.dryRun = true;
      parsed.order.push("dry-run");
      continue;
    }

    if (arg === "--validate") {
      parsed.validate = true;
      parsed.order.push("validate");
      continue;
    }

    if (arg === "--config") {
      const nextValue = argv[i + 1];
      if (nextValue === undefined || nextValue.trim().length === 0) {
        throw new Error("--config requires a non-empty <path> argument.");
      }
      parsed.configPath = nextValue;
      i += 1;
      continue;
    }

    throw new Error(`Unknown option: ${arg}`);
  }

  return parsed;
}

function runDryRun(cwd: string, config: ReturnType<typeof loadSyncConfig>): void {
  const report = syncDependabotConfig(cwd, config, { write: false });
  const relativePath = path.relative(cwd, report.filePath) || ".github/dependabot.yml";
  const diff = createUnifiedDiff(
    relativePath.split(path.sep).join("/"),
    report.previousContent,
    report.content,
    3,
  );

  if (diff === null) {
    console.error("no diff available, no changes happened");
    return;
  }

  console.log(diff);
}

function runValidate(
  cwd: string,
  config: ReturnType<typeof loadSyncConfig>,
): boolean {
  const report = validateDependabotConfig(cwd, config);

  for (const warning of report.warnings) {
    console.warn(`Warning: ${warning}`);
  }

  for (const error of report.errors) {
    console.error(`Error: ${error}`);
  }

  if (report.valid) {
    if (report.warnings.length > 0) {
      console.log(
        `Validation passed with ${report.warnings.length} warning(s) for ${report.filePath}`,
      );
    } else {
      console.log(`Validation passed for ${report.filePath}`);
    }
  } else {
    console.error(
      `Validation failed for ${report.filePath} (${report.errors.length} error(s), ${report.warnings.length} warning(s))`,
    );
  }

  return report.valid;
}

/**
 * Main CLI entry point. Parses flags and runs sync, dry-run, or validation.
 */
function main(argv: string[], cwd: string): number {
  let args: ParsedCliArgs;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(getErrorMessage(err));
    printHelp();
    return 1;
  }

  if (args.help) {
    printHelp();
    return 0;
  }

  if (args.version) {
    try {
      console.log(readCliVersion(PACKAGE_ROOT));
      return 0;
    } catch (err) {
      console.error(`Version check failed: ${getErrorMessage(err)}`);
      return 1;
    }
  }

  let config: ReturnType<typeof loadSyncConfig>;
  try {
    config = loadSyncConfig(cwd, { configPath: args.configPath });
  } catch (err) {
    console.error(`Config load failed: ${getErrorMessage(err)}`);
    return 1;
  }

  if (args.dryRun && args.validate) {
    let validationPassed = true;

    for (const step of args.order) {
      if (step === "dry-run") {
        try {
          runDryRun(cwd, config);
        } catch (err) {
          console.error(`Dry-run failed: ${getErrorMessage(err)}`);
          return 1;
        }
      } else if (step === "validate") {
        const ok = runValidate(cwd, config);
        if (!ok) {
          validationPassed = false;
        }
      }
    }

    return validationPassed ? 0 : 1;
  }

  if (args.validate) {
    return runValidate(cwd, config) ? 0 : 1;
  }

  if (args.dryRun) {
    try {
      runDryRun(cwd, config);
      return 0;
    } catch (err) {
      console.error(`Dry-run failed: ${getErrorMessage(err)}`);
      return 1;
    }
  }

  try {
    const report = syncDependabotConfig(cwd, config, { write: true });
    if (report.updated) {
      console.log(`Updated ${report.filePath} (${report.packages.join(", ")})`);
    } else {
      console.log(`No changes needed for ${report.filePath}`);
    }
    return 0;
  } catch (err) {
    console.error(`Sync failed: ${getErrorMessage(err)}`);
    return 1;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  process.exitCode = main(process.argv.slice(2), process.cwd());
}