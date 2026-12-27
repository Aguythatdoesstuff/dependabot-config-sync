import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { syncDependabotConfig, translateRangeToBounds } from "../src/dependabotSync.js";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcs-sync-"));
  tempDirs.push(dir);
  return dir;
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

    const report = syncDependabotConfig(dir, {
      version: "0.2.0",
      dependencyRanges: new Map([
        ["yaml", "^2.8.0"],
        ["@types/node", "^22.20.8"],
      ]),
      ignoreRules: new Set<string>(),
      extraRules: new Map([["my-extra", "^4.0.0"]]),
    });

    expect(report.updated).toBe(true);
    expect(report.packages).toEqual(["yaml", "@types/node", "my-extra"]);

    const updatedYaml = fs.readFileSync(dependabotPath, "utf8");
    expect(updatedYaml).toContain("# Top-level header comment");
    expect(updatedYaml).toContain("# inline comment");
    expect(updatedYaml).toContain('">=2.8.0 <3.0.0"');
    expect(updatedYaml).toContain('">=22.20.8 <23.0.0"');
    expect(updatedYaml).toContain('">=4.0.0 <5.0.0"');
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

    const report = syncDependabotConfig(dir, {
      version: "0.2.0",
      dependencyRanges: new Map([
        ["yaml", "^2.8.0"],
        ["typescript", "^5.9.3"],
      ]),
      ignoreRules: new Set(["yaml", "my-extra"]),
      extraRules: new Map([
        ["my-extra", "^4.0.0"],
        ["vitest", "^5.1.2"],
      ]),
    });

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

    const report = syncDependabotConfig(dir, {
      version: "0.2.0",
      dependencyRanges: new Map([["yaml", "^2.8.0"]]),
      ignoreRules: new Set<string>(),
      extraRules: new Map(),
    });

    expect(report.updated).toBe(false);
    expect(report.packages).toEqual([]);
  });

  it("fails fast when updates is missing or not a sequence", () => {
    const dir = createTempDir();
    const ghDir = path.join(dir, ".github");
    fs.mkdirSync(ghDir, { recursive: true });
    fs.writeFileSync(path.join(ghDir, "dependabot.yml"), "version: 2\n", "utf8");

    expect(() =>
      syncDependabotConfig(dir, {
        version: "0.2.0",
        dependencyRanges: new Map([["yaml", "^2.8.0"]]),
        ignoreRules: new Set<string>(),
        extraRules: new Map(),
      }),
    ).toThrow(/missing a valid "updates" sequence/);
  });
});