import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getErrorMessage, readJsonObject } from "../src/helpers.js";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcs-helpers-"));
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

describe("getErrorMessage", () => {
  it("returns Error.message directly", () => {
    expect(getErrorMessage(new Error("boom"))).toBe("boom");
  });

  it("returns string values as-is", () => {
    expect(getErrorMessage("plain failure")).toBe("plain failure");
  });

  it("serializes structured objects as JSON", () => {
    expect(getErrorMessage({ code: "ENOENT" })).toBe('{"code":"ENOENT"}');
  });

  it("falls back to String() on circular objects", () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(getErrorMessage(circular)).toBe("[object Object]");
  });
});

describe("readJsonObject", () => {
  it("returns undefined when optional and file is missing", () => {
    const dir = createTempDir();
    expect(readJsonObject(path.join(dir, "missing.json"), true)).toBeUndefined();
  });

  it("throws when required file is missing", () => {
    const dir = createTempDir();
    expect(() => readJsonObject(path.join(dir, "missing.json"), false)).toThrow(
      /Failed to read/,
    );
  });

  it("throws on malformed JSON", () => {
    const dir = createTempDir();
    const filePath = path.join(dir, "bad.json");
    fs.writeFileSync(filePath, "{ invalid", "utf8");
    expect(() => readJsonObject(filePath)).toThrow(/Invalid JSON/);
  });

  it("rejects arrays and non-objects", () => {
    const dir = createTempDir();
    const arrayPath = path.join(dir, "arr.json");
    fs.writeFileSync(arrayPath, '["yaml"]', "utf8");
    expect(() => readJsonObject(arrayPath)).toThrow(/must contain a JSON object/);
  });

  it("parses valid JSON objects", () => {
    const dir = createTempDir();
    const filePath = path.join(dir, "pkg.json");
    fs.writeFileSync(filePath, '{"name":"demo","version":"0.1.0"}', "utf8");
    expect(readJsonObject(filePath)).toEqual({ name: "demo", version: "0.1.0" });
  });
});