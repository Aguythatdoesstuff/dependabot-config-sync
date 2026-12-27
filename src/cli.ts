#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { loadSyncConfig, readCliVersion } from "./config.js";
import { syncDependabotConfig } from "./dependabotSync.js";
import { getErrorMessage, printHelp } from "./helpers.js";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Main CLI entry point. Parses flags and runs the default sync pipeline.
 */
function main(argv: string[], cwd: string): number {
  if (argv.length > 1) {
    console.error(`Unexpected arguments: ${argv.slice(1).join(" ")}`);
    printHelp();
    return 1;
  }

  const flag = argv[0];
  if (flag === "-h" || flag === "--help") {
    printHelp();
    return 0;
  }

  if (flag === "-v" || flag === "--version") {
    try {
      console.log(readCliVersion(PACKAGE_ROOT));
      return 0;
    } catch (err) {
      console.error(`Version check failed: ${getErrorMessage(err)}`);
      return 1;
    }
  }

  if (flag !== undefined) {
    console.error(`Unknown option: ${flag}`);
    printHelp();
    return 1;
  }

  try {
    const config = loadSyncConfig(cwd);
    const report = syncDependabotConfig(cwd, config);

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