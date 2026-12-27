import fs from "node:fs";

/**
 * Normalizes unknown thrown values into a readable error message.
 */
export function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === "string") {
    return err;
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/**
 * Reads and parses a JSON file as an object, or returns undefined when missing
 * and `optional` is true.
 */
export function readJsonObject(
  filePath: string,
  optional = false,
): Record<string, unknown> | undefined {
  if (optional && !fs.existsSync(filePath)) {
    return undefined;
  }

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw new Error(`Failed to read ${filePath}: ${getErrorMessage(err)}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${filePath}: ${getErrorMessage(err)}`);
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${filePath} must contain a JSON object.`);
  }

  return parsed as Record<string, unknown>;
}

export function printHelp(): void {
  console.log(
    [
      "dependabot-config-sync (alias: dcs)",
      "",
      "Sync package.json dependency ranges into .github/dependabot.yml while",
      "preserving YAML comments and layout. Applies .dependabot-sync.json",
      "automatically when present.",
      "",
      "Usage:",
      "  dependabot-config-sync [options]",
      "  dcs [options]",
      "",
      "Options:",
      "  -h, --help     Show help and exit",
      "  -v, --version  Show CLI version and exit",
      "",
      "Default behavior:",
      "  Running with no arguments syncs .github/dependabot.yml in the current",
      "  working directory, creating an ignore list if one is missing.",
    ].join("\n"),
  );
}