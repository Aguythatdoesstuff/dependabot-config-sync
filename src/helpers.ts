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

/**
 * Formats a contextual unified diff with 3 context lines and git-style a/ b/
 * headers. Returns null when the before and after contents are identical.
 */
export function createUnifiedDiff(
  relativePath: string,
  beforeText: string,
  afterText: string,
  contextLines = 3,
): string | null {
  if (beforeText === afterText) {
    return null;
  }

  const beforeLines = beforeText.split("\n");
  const afterLines = afterText.split("\n");
  const n = beforeLines.length;
  const m = afterLines.length;

  // LCS DP table for standard line-level unified diff generation.
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (beforeLines[i] === afterLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  type DiffOp =
    | { type: "equal"; line: string; oldLine: number; newLine: number }
    | { type: "delete"; line: string; oldLine: number }
    | { type: "insert"; line: string; newLine: number };

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;

  while (i < n && j < m) {
    if (beforeLines[i] === afterLines[j]) {
      ops.push({ type: "equal", line: beforeLines[i], oldLine, newLine });
      i += 1;
      j += 1;
      oldLine += 1;
      newLine += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "delete", line: beforeLines[i], oldLine });
      i += 1;
      oldLine += 1;
    } else {
      ops.push({ type: "insert", line: afterLines[j], newLine });
      j += 1;
      newLine += 1;
    }
  }

  while (i < n) {
    ops.push({ type: "delete", line: beforeLines[i], oldLine });
    i += 1;
    oldLine += 1;
  }

  while (j < m) {
    ops.push({ type: "insert", line: afterLines[j], newLine });
    j += 1;
    newLine += 1;
  }

  const changedIndexes: number[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx].type !== "equal") {
      changedIndexes.push(idx);
    }
  }

  if (changedIndexes.length === 0) {
    return null;
  }

  const ranges: Array<[number, number]> = [];
  for (const idx of changedIndexes) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  const output: string[] = [
    `--- a/${relativePath}`,
    `+++ b/${relativePath}`,
  ];

  for (const [start, end] of ranges) {
    let oldStart = 0;
    let oldCount = 0;
    let newStart = 0;
    let newCount = 0;

    for (let idx = start; idx <= end; idx += 1) {
      const op = ops[idx];
      if (op.type === "equal") {
        if (oldStart === 0) oldStart = op.oldLine;
        if (newStart === 0) newStart = op.newLine;
        oldCount += 1;
        newCount += 1;
      } else if (op.type === "delete") {
        if (oldStart === 0) oldStart = op.oldLine;
        if (newStart === 0) newStart = Math.max(1, newLine);
        oldCount += 1;
      } else {
        if (oldStart === 0) oldStart = Math.max(1, oldLine);
        if (newStart === 0) newStart = op.newLine;
        newCount += 1;
      }
    }

    output.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);

    for (let idx = start; idx <= end; idx += 1) {
      const op = ops[idx];
      if (op.type === "equal") {
        output.push(` ${op.line}`);
      } else if (op.type === "delete") {
        output.push(`-${op.line}`);
      } else {
        output.push(`+${op.line}`);
      }
    }
  }

  return output.join("\n");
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
      "  -h, --help             Show help and exit",
      "  -v, --version          Show CLI version and exit",
      "  --config <path>        Override config file path (required when specified)",
      "  --dry-run              Print unified diff to stdout without writing",
      "  --validate             Validate .github/dependabot.yml for CI",
      "",
      "Default behavior:",
      "  Running with no arguments syncs .github/dependabot.yml in the current",
      "  working directory, creating an ignore list if one is missing.",
    ].join("\n"),
  );
}