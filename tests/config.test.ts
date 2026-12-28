import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSyncConfig, readCliVersion } from "../src/config.js";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcs-config-"));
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

describe("readCliVersion", () => {
  it("reads and trims a valid package version", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "dependabot-config-sync", version: " 0.1.0 \n" }),
      "utf8",
    );
    expect(readCliVersion(dir)).toBe("0.1.0");
  });

  it("throws when version is missing or blank", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "dependabot-config-sync", version: "   " }),
      "utf8",
    );
    expect(() => readCliVersion(dir)).toThrow(/missing a valid string "version"/);
  });
});

describe("loadSyncConfig", () => {
  it("collects dependency sections and applies overrides, ignores, and extras", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "demo",
        version: "0.2.0",
        dependencies: { yaml: "^2.8.0" },
        devDependencies: { typescript: "^5.9.3" },
        overrides: { typescript: "^5.8.0" },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, ".dependabot-sync.json"),
      JSON.stringify({
        dependencies: {
          overrides: { yaml: "^2.7.0" },
          ignores: [" @types/node ", "yaml"],
          extras: { "my-extra-pkg": "^1.0.0" },
        },
      }),
      "utf8",
    );

    const config = loadSyncConfig(dir);
    expect(config.version).toBe("0.2.0");
    expect(config.packageDependencies).toEqual(new Set(["yaml", "typescript"]));
    expect(config.dependencyRanges.get("yaml")).toBe("^2.7.0");
    expect(config.dependencyRanges.get("typescript")).toBe("^5.8.0");
    expect(config.overrideRules).toEqual(new Map([["yaml", "^2.7.0"]]));
    expect(config.ignoreRules).toEqual(new Set(["@types/node", "yaml"]));
    expect(config.extraRules.get("my-extra-pkg")).toBe("^1.0.0");
  });

  it("loads custom config via configPath and replaces default .dependabot-sync.json", () => {
    const dir = createTempDir();
    const customDir = path.join(dir, "custom configs");
    fs.mkdirSync(customDir, { recursive: true });
    const customConfigPath = path.join(customDir, "sync rules.json");

    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "demo",
        version: "0.2.0",
        dependencies: { yaml: "^2.8.0", zod: "^3.23.0" },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, ".dependabot-sync.json"),
      JSON.stringify({
        dependencies: {
          ignores: ["yaml"],
        },
      }),
      "utf8",
    );
    fs.writeFileSync(
      customConfigPath,
      JSON.stringify({
        dependencies: {
          ignores: ["zod"],
          extras: { vitest: "^5.0.0" },
        },
      }),
      "utf8",
    );

    const config = loadSyncConfig(dir, { configPath: customConfigPath });
    expect(config.ignoreRules).toEqual(new Set(["zod"]));
    expect(config.extraRules).toEqual(new Map([["vitest", "^5.0.0"]]));
  });

  it("fails fast when explicit configPath does not exist", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "demo", version: "0.2.0" }),
      "utf8",
    );

    expect(() =>
      loadSyncConfig(dir, { configPath: path.join(dir, "missing-config.json") }),
    ).toThrow(/Failed to read/);
  });

  it("fails fast on non-array or invalid entries in dependencies.ignores", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "demo", version: "0.2.0" }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, ".dependabot-sync.json"),
      JSON.stringify({ dependencies: { ignores: { yaml: "^2.8.0" } } }),
      "utf8",
    );

    expect(() => loadSyncConfig(dir)).toThrow(
      /"dependencies\.ignores" must be an array of package name strings/,
    );

    fs.writeFileSync(
      path.join(dir, ".dependabot-sync.json"),
      JSON.stringify({ dependencies: { ignores: ["   "] } }),
      "utf8",
    );

    expect(() => loadSyncConfig(dir)).toThrow(
      /"dependencies\.ignores" entries cannot be empty/,
    );
  });

  it("fails fast on malformed dependencies section in .dependabot-sync.json", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "demo", version: "0.1.0" }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, ".dependabot-sync.json"),
      JSON.stringify({ dependencies: [] }),
      "utf8",
    );

    expect(() => loadSyncConfig(dir)).toThrow(/"dependencies" must be an object/);
  });

  it("fails fast on empty range strings", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "demo",
        version: "0.1.0",
        dependencies: { yaml: "  " },
      }),
      "utf8",
    );

    expect(() => loadSyncConfig(dir)).toThrow(/entry for "yaml" cannot be empty/);
  });
});