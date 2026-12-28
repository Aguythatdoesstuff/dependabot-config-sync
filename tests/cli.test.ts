import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const CLI_PATH = path.resolve(process.cwd(), "dist", "cli.js");
const tempDirs: string[] = [];

function createRepoFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcs-cli-"));
  tempDirs.push(dir);

  fs.mkdirSync(path.join(dir, ".github"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "fixture",
      version: "0.2.0",
      dependencies: { yaml: "^2.8.0" },
    }),
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, ".github", "dependabot.yml"),
    [
      "version: 2",
      "updates:",
      '  - package-ecosystem: "npm"',
      '    directory: "/"',
      "    schedule:",
      '      interval: "weekly"',
      "",
    ].join("\n"),
    "utf8",
  );

  return dir;
}

function runCli(
  cwd: string,
  args: string[],
): { stdout: string; stderr: string; exitCode: number } {
  const result = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error) {
    throw result.error;
  }

  return {
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    exitCode: result.status ?? 1,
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

describe("cli end-to-end", () => {
  it("prints unified diff on --dry-run without modifying disk", () => {
    const dir = createRepoFixture();
    const dependabotPath = path.join(dir, ".github", "dependabot.yml");
    const before = fs.readFileSync(dependabotPath, "utf8");

    const res = runCli(dir, ["--dry-run"]);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("--- a/.github/dependabot.yml");
    expect(res.stdout).toContain("+++ b/.github/dependabot.yml");
    expect(res.stdout).toContain("+      - dependency-name: yaml");
    expect(fs.readFileSync(dependabotPath, "utf8")).toBe(before);
  });

  it("supports --config with spaces and fails on missing explicit config", () => {
    const dir = createRepoFixture();
    const configDir = path.join(dir, "my configs");
    fs.mkdirSync(configDir, { recursive: true });
    const customConfig = path.join(configDir, "sync rules.json");

    fs.writeFileSync(
      customConfig,
      JSON.stringify({
        dependencies: {
          ignores: ["yaml"],
          extras: { zod: "^3.23.0" },
        },
      }),
      "utf8",
    );

    const ok = runCli(dir, ["--config", customConfig, "--dry-run"]);
    expect(ok.exitCode).toBe(0);
    expect(ok.stdout).not.toContain("yaml");
    expect(ok.stdout).toContain("zod");

    const missing = runCli(dir, ["--config", path.join(dir, "nope.json")]);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("Config load failed:");
  });

  it("validates CI checks, emits warnings, and exits non-zero on missing target dir", () => {
    const dir = createRepoFixture();
    fs.writeFileSync(
      path.join(dir, ".dependabot-sync.json"),
      JSON.stringify({ dependencies: { ignores: ["missing-pkg"] } }),
      "utf8",
    );

    const warnPass = runCli(dir, ["--validate"]);
    expect(warnPass.exitCode).toBe(0);
    expect(warnPass.stderr).toContain("missing-pkg");
    expect(warnPass.stdout).toContain("Validation passed");

    fs.writeFileSync(
      path.join(dir, ".github", "dependabot.yml"),
      [
        "version: 2",
        "updates:",
        "  - package-ecosystem: npm",
        "    directory: /packages/missing",
      ].join("\n"),
      "utf8",
    );

    const fail = runCli(dir, ["--validate"]);
    expect(fail.exitCode).toBe(1);
    expect(fail.stderr).toContain("/packages/missing");
  });

  it("supports combined --dry-run and --validate in order", () => {
    const dir = createRepoFixture();
    const res = runCli(dir, ["--dry-run", "--validate"]);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("--- a/.github/dependabot.yml");
    expect(res.stdout).toContain("Validation passed");
  });
});