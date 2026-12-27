import path from "node:path";
import { readJsonObject } from "./helpers.js";

export interface SyncConfig {
  version: string;
  /** Effective dependency ranges from package.json, with overrides applied. */
  dependencyRanges: Map<string, string>;
  /** Package names to exclude from syncing into .github/dependabot.yml. */
  ignoreRules: Set<string>;
  /** Extra ignore entries keyed by package name. */
  extraRules: Map<string, string>;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((v) => typeof v === "string");
}

function collectRanges(
  source: unknown,
  target: Map<string, string>,
  sourceLabel: string,
): void {
  if (source === undefined) {
    return;
  }

  if (!isStringRecord(source)) {
    throw new Error(`${sourceLabel} must be an object mapping package names to strings.`);
  }

  for (const [pkgName, range] of Object.entries(source)) {
    const trimmed = range.trim();
    if (trimmed.length === 0) {
      throw new Error(`${sourceLabel} entry for "${pkgName}" cannot be empty.`);
    }
    target.set(pkgName, trimmed);
  }
}

function collectPackageNames(
  source: unknown,
  target: Set<string>,
  sourceLabel: string,
): void {
  if (source === undefined) {
    return;
  }

  if (!Array.isArray(source)) {
    throw new Error(`${sourceLabel} must be an array of package name strings.`);
  }

  for (const entry of source) {
    if (typeof entry !== "string") {
      throw new Error(`${sourceLabel} entries must be strings.`);
    }
    const trimmed = entry.trim();
    if (trimmed.length === 0) {
      throw new Error(`${sourceLabel} entries cannot be empty.`);
    }
    target.add(trimmed);
  }
}

/**
 * Reads the CLI package version from the installed package root.
 */
export function readCliVersion(packageRoot: string): string {
  const pkgPath = path.join(packageRoot, "package.json");
  const pkg = readJsonObject(pkgPath);
  if (!pkg) {
    throw new Error(`Missing or invalid ${pkgPath}.`);
  }

  if (typeof pkg.version !== "string" || pkg.version.trim().length === 0) {
    throw new Error(`${pkgPath} is missing a valid string "version".`);
  }

  return pkg.version.trim();
}

/**
 * Loads package.json dependency ranges and optional .dependabot-sync.json
 * rules (dependencies.ignores, dependencies.overrides, dependencies.extras).
 */
export function loadSyncConfig(cwd: string): SyncConfig {
  const pkgPath = path.join(cwd, "package.json");
  const pkg = readJsonObject(pkgPath);
  if (!pkg) {
    throw new Error(`Missing or invalid ${pkgPath}.`);
  }

  if (typeof pkg.version !== "string" || pkg.version.trim().length === 0) {
    throw new Error(`${pkgPath} is missing a valid string "version".`);
  }

  const dependencyRanges = new Map<string, string>();
  collectRanges(pkg.dependencies, dependencyRanges, `${pkgPath} "dependencies"`);
  collectRanges(pkg.devDependencies, dependencyRanges, `${pkgPath} "devDependencies"`);
  collectRanges(pkg.resolutions, dependencyRanges, `${pkgPath} "resolutions"`);
  collectRanges(pkg.overrides, dependencyRanges, `${pkgPath} "overrides"`);

  const overridePath = path.join(cwd, ".dependabot-sync.json");
  const overrideDoc = readJsonObject(overridePath, true);
  let depsSection: Record<string, unknown> = {};

  if (overrideDoc !== undefined) {
    const rawDeps = overrideDoc.dependencies;
    if (rawDeps !== undefined) {
      if (!rawDeps || typeof rawDeps !== "object" || Array.isArray(rawDeps)) {
        throw new Error(
          `${overridePath} "dependencies" must be an object when provided.`,
        );
      }
      depsSection = rawDeps as Record<string, unknown>;
    }
  }

  // Overrides replace package.json ranges before translation.
  collectRanges(
    depsSection.overrides,
    dependencyRanges,
    `${overridePath} "dependencies.overrides"`,
  );

  const ignoreRules = new Set<string>();
  const extraRules = new Map<string, string>();
  collectPackageNames(
    depsSection.ignores,
    ignoreRules,
    `${overridePath} "dependencies.ignores"`,
  );
  collectRanges(
    depsSection.extras,
    extraRules,
    `${overridePath} "dependencies.extras"`,
  );

  return {
    version: pkg.version.trim(),
    dependencyRanges,
    ignoreRules,
    extraRules,
  };
}