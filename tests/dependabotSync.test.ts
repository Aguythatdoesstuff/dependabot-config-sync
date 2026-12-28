import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SyncConfig } from "../src/config.js";
import {
  syncDependabotConfig,
  translateRangeToBounds,
  validateDependabotConfig,
} from "../src/dependabotSync.js";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcs-sync-"));
  tempDirs.push(dir);
  return dir;
}

function makeConfig(overrides: Partial<SyncConfig> = {}): SyncConfig {
  return {
    version: "0.2.0",
    dependencyRanges: new Map([["yaml", "^2.8.0"]]),
    packageDependencies: new Set(["yaml"]),
    ignoreRules: new Set<string>(),
    overrideRules: new Map<string, string>(),
    extraRules: new Map<string, string>(),
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("translateRangeToBounds", () => {
  it("translates caret ranges to explicit bounds", () => {
    expect(translateRangeToBounds("^2.8.0")).toBe(">=2.8.0 <3.0.0");
    expect(translateRangeToBounds("^1.0.0-beta.1")).toBe(">=1.0.0 <2.0.0");
  });

  it("leaves non-caret ranges unchanged", () => {
    expect(translateRangeToBounds(">=2.0.0 <3.0.0")).toBe(">=2.0.0 <3.0.0");
    expect(translateRangeToBounds("~2.8.0")).toBe("~2.8.0");
  });
});

describe("syncDependabotConfig", () => {
  it("updates ignore entries while preserving comments", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    const dependabotPath = path.join(ghDir, "dependabot.yml");

    const initialYaml = [
      "# Top-level header comment",
      "version: 2",
      "updates:",
      '  - package-ecosystem: "npm" # inline comment',
      '    directory: "/"',
      "    schedule:",
      '      interval: "weekly"',
      "",
    ].join("\n");
    fs.writeFileSync(dependabotPath, initialYaml, "utf8");

    const report = syncDependabotConfig(
      dir,
      makeConfig({
        dependencyRanges: new Map([
          ["yaml", "^2.8.0"],
          ["@types/node", "^22.20.8"],
        ]),
        packageDependencies: new Set(["yaml", "@types/node"]),
        extraRules: new Map([["my-extra", "^4.0.0"]]),
      }),
    );

    expect(report.updated).toBe(true);
    expect(report.packages).toEqual(["yaml", "@types/node", "my-extra"]);
    expect(report.previousContent).toBe(initialYaml);
    expect(report.content).toContain('">=2.8.0 <3.0.0"');

    const updatedYaml = fs.readFileSync(dependabotPath, "utf8");
    expect(updatedYaml).toContain("# Top-level header comment");
    expect(updatedYaml).toContain("# inline comment");
    expect(updatedYaml).toContain('">=2.8.0 <3.0.0"');
    expect(updatedYaml).toContain('">=22.20.8 <23.0.0"');
    expect(updatedYaml).toContain('">=4.0.0 <5.0.0"');
  });

  it("computes proposed content without writing when write is false", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    const dependabotPath = path.join(ghDir, "dependabot.yml");

    const initialYaml = [
      "version: 2",
      "updates:",
      '  - package-ecosystem: "npm"',
      '    directory: "/"',
      "",
    ].join("\n");
    fs.writeFileSync(dependabotPath, initialYaml, "utf8");

    const report = syncDependabotConfig(dir, makeConfig(), { write: false });

    expect(report.updated).toBe(true);
    expect(report.content).toContain("dependency-name: yaml");
    expect(fs.readFileSync(dependabotPath, "utf8")).toBe(initialYaml);
  });

  it("excludes packages listed in ignoreRules even if present in extras", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    const dependabotPath = path.join(ghDir, "dependabot.yml");

    const initialYaml = [
      "version: 2",
      "updates:",
      '  - package-ecosystem: "npm"',
      '    directory: "/"',
      "",
    ].join("\n");
    fs.writeFileSync(dependabotPath, initialYaml, "utf8");

    const report = syncDependabotConfig(
      dir,
      makeConfig({
        dependencyRanges: new Map([
          ["yaml", "^2.8.0"],
          ["typescript", "^5.9.3"],
        ]),
        packageDependencies: new Set(["yaml", "typescript"]),
        ignoreRules: new Set(["yaml", "my-extra"]),
        extraRules: new Map([
          ["my-extra", "^4.0.0"],
          ["vitest", "^5.1.2"],
        ]),
      }),
    );

    expect(report.updated).toBe(true);
    expect(report.packages).toEqual(["typescript", "vitest"]);

    const updatedYaml = fs.readFileSync(dependabotPath, "utf8");
    expect(updatedYaml).not.toContain("dependency-name: yaml");
    expect(updatedYaml).not.toContain("dependency-name: my-extra");
    expect(updatedYaml).toContain("dependency-name: typescript");
    expect(updatedYaml).toContain("dependency-name: vitest");
  });

  it("returns updated: false when rendered YAML is unchanged", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    const dependabotPath = path.join(ghDir, "dependabot.yml");

    const initialYaml = [
      "version: 2",
      "updates:",
      '  - package-ecosystem: "npm"',
      '    directory: "/"',
      "    ignore:",
      "      - dependency-name: yaml",
      "        versions:",
      '          - ">=2.8.0 <3.0.0"',
      "",
    ].join("\n");
    fs.writeFileSync(dependabotPath, initialYaml, "utf8");

    const report = syncDependabotConfig(dir, makeConfig());

    expect(report.updated).toBe(false);
    expect(report.packages).toEqual([]);
  });

  it("fails fast when updates is missing or not a sequence", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    fs.writeFileSync(path.join(ghDir, "dependabot.yml"), "version: 2\n", "utf8");

    expect(() => syncDependabotConfig(dir, makeConfig())).toThrow(
      /missing a valid "updates" sequence/,
    );
  });
});

describe("validateDependabotConfig", () => {
  it("passes when YAML is valid and target directories exist", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(path.join(dir, "packages", "web"), { recursive: true });
    fs.mkdirSync(ghDir, { recursive: true });
    fs.writeFileSync(
      path.join(ghDir, "dependabot.yml"),
      [
        "version: 2",
        "updates:",
        "  - package-ecosystem: npm",
        "    directory: /packages/web",
      ].join("\n"),
      "utf8",
    );

    const report = validateDependabotConfig(dir, makeConfig());
    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it("reports errors for missing file, invalid YAML, or missing target directory", () => {
    const dir = createTempDir();
    const missingReport = validateDependabotConfig(dir, makeConfig());
    expect(missingReport.valid).toBe(false);
    expect(missingReport.errors.length).toBe(1);

    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    const dependabotPath = path.join(ghDir, "dependabot.yml");
    fs.writeFileSync(dependabotPath, "updates: [broken", "utf8");

    const badYamlReport = validateDependabotConfig(dir, makeConfig());
    expect(badYamlReport.valid).toBe(false);

    fs.writeFileSync(
      dependabotPath,
      [
        "version: 2",
        "updates:",
        "  - package-ecosystem: npm",
        "    directory: /packages/does-not-exist",
      ].join("\n"),
      "utf8",
    );

    const missingDirReport = validateDependabotConfig(dir, makeConfig());
    expect(missingDirReport.valid).toBe(false);
    expect(missingDirReport.errors[0]).toContain("/packages/does-not-exist");
  });

  it("warns without failing when ignoreRules or overrideRules are absent from package.json", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    fs.writeFileSync(
      path.join(ghDir, "dependabot.yml"),
      [
        "version: 2",
        "updates:",
        "  - package-ecosystem: npm",
        "    directory: /",
      ].join("\n"),
      "utf8",
    );

    const report = validateDependabotConfig(
      dir,
      makeConfig({
        packageDependencies: new Set(["yaml"]),
        ignoreRules: new Set(["stale-pkg"]),
        overrideRules: new Map([["old-override", "^1.0.0"]]),
      }),
    );

    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toHaveLength(2);
    expect(report.warnings[0]).toContain("stale-pkg");
    expect(report.warnings[1]).toContain("old-override");
  });
});