import fs from "node:fs";
import path from "node:path";
import { isMap, isSeq, parseDocument, YAMLMap, YAMLSeq } from "yaml";
import type { SyncConfig } from "./config.js";
import { getErrorMessage } from "./helpers.js";

export interface DependabotSyncReport {
  filePath: string;
  updated: boolean;
  packages: string[];
}

/**
 * Translates an npm caret range (e.g. ^2.8.0) into an explicit lower/upper
 * bound string (>=2.8.0 <3.0.0). Non-caret ranges are returned as-is.
 */
export function translateRangeToBounds(range: string): string {
  const trimmed = range.trim();
  const match = /^\^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  return `>=${major}.${minor}.${patch} <${major + 1}.0.0`;
}

function createVersionsSeq(
  doc: ReturnType<typeof parseDocument>,
  versions: string[],
): YAMLSeq {
  const seq = new YAMLSeq();
  for (const version of versions) {
    seq.add(doc.createNode(version));
  }
  return seq;
}

function createIgnoreEntry(
  doc: ReturnType<typeof parseDocument>,
  dependencyName: string,
  range: string,
): YAMLMap {
  const entry = new YAMLMap();
  entry.set("dependency-name", doc.createNode(dependencyName));
  entry.set("versions", createVersionsSeq(doc, [translateRangeToBounds(range)]));
  return entry;
}

function buildIgnoreEntries(
  doc: ReturnType<typeof parseDocument>,
  config: SyncConfig,
): { seq: YAMLSeq; packages: string[] } {
  const merged = new Map<string, string>();

  for (const [pkgName, range] of config.dependencyRanges) {
    merged.set(pkgName, range);
  }
  for (const [pkgName, range] of config.ignoreRules) {
    merged.set(pkgName, range);
  }
  for (const [pkgName, range] of config.extraRules) {
    merged.set(pkgName, range);
  }

  const seq = new YAMLSeq();
  const packages: string[] = [];
  for (const [pkgName, range] of merged) {
    seq.add(createIgnoreEntry(doc, pkgName, range));
    packages.push(pkgName);
  }

  return { seq, packages };
}

/**
 * Replaces ignore entries in .github/dependabot.yml using package.json ranges
 * and .dependabot-sync.json (ignores, overrides, extras) while preserving
 * comments and formatting.
 */
export function syncDependabotConfig(
  cwd: string,
  config: SyncConfig,
): DependabotSyncReport {
  const filePath = path.join(cwd, ".github", "dependabot.yml");

  let source: string;
  try {
    source = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw new Error(`Failed to read ${filePath}: ${getErrorMessage(err)}`);
  }

  const doc = parseDocument(source);
  if (doc.errors.length > 0) {
    throw new Error(`YAML parse error in ${filePath}: ${doc.errors[0].message}`);
  }

  const updatesNode = doc.get("updates");
  if (!isSeq(updatesNode)) {
    throw new Error(`${filePath} is missing a valid "updates" sequence.`);
  }

  const changedPackages = new Set<string>();
  let updateEntriesSeen = 0;

  for (const updateEntry of updatesNode.items) {
    if (!isMap(updateEntry)) {
      throw new Error(`${filePath} contains a non-mapping entry in "updates".`);
    }
    updateEntriesSeen += 1;

    const { seq, packages } = buildIgnoreEntries(doc, config);
    if (seq.items.length === 0) {
      continue;
    }

    updateEntry.set("ignore", seq);
    for (const pkgName of packages) {
      changedPackages.add(pkgName);
    }
  }

  if (updateEntriesSeen === 0) {
    return { filePath, updated: false, packages: [] };
  }

  const rendered = doc.toString({ indent: 2, lineWidth: 0 });
  if (rendered === source) {
    return { filePath, updated: false, packages: [] };
  }

  try {
    fs.writeFileSync(filePath, rendered, "utf8");
  } catch (err) {
    throw new Error(`Failed to write ${filePath}: ${getErrorMessage(err)}`);
  }

  return {
    filePath,
    updated: true,
    packages: Array.from(changedPackages),
  };
}