# dependabot-config-sync

A lightweight CLI utility that syncs `package.json` dependency ranges and optional `.dependabot-sync.json` rules into `.github/dependabot.yml` while preserving YAML comments and formatting.

## Installation

You can run `dependabot-config-sync` directly with `npx` or install it as a development dependency from npm:

```
# Run directly without installing
npx dependabot-config-sync

# Or install as a devDependency
npm install --save-dev dependabot-config-sync

```

Both `dependabot-config-sync` and the shorter alias `dcs` are available.

## Usage

Run the CLI from the root of a repository that contains `package.json` and `.github/dependabot.yml`:

```
dependabot-config-sync
# or
dcs
# or via npx
npx dependabot-config-sync

```

### Options

* `-h`, `--help` — Show help message and exit

* `-v`, `--version` — Show the CLI version and exit

### Default Behavior

When run with no arguments, `dependabot-config-sync`:

1. Reads declared dependency ranges from `package.json` (`dependencies`, `devDependencies`, `resolutions`, and `overrides`).

2. Loads optional rules from `.dependabot-sync.json` if present.

3. Translates caret ranges (e.g., `^2.8.0`) into explicit lower/upper bounds (`>=2.8.0 <3.0.0`). Non-caret ranges are kept as-is.

4. Replaces the `ignore:` block inside each `updates` entry in `.github/dependabot.yml` while preserving comments and surrounding layout. If an `updates` entry has no `ignore:` block yet, one is created.

## Optional Configuration (`.dependabot-sync.json`)

Place a `.dependabot-sync.json` file in your repository root to customize the synced `ignore:` rules without modifying `package.json`:

```
{
  "dependencies": {
    "ignores": {
      "yaml": "^2.8.0"
    },
    "overrides": {
      "typescript": "^4.9.3"
    },
    "extras": {
      "my-other-dependency": "^41.9.3"
    }
  }
}

```

* **`overrides`**: Replaces the version range from `package.json` for that dependency before translating it into the Dependabot `ignore` entry.

* **`ignores`**: Explicitly sets the version range to ignore for that dependency.

* **`extras`**: Adds additional dependency ignore entries that are not listed in `package.json`.

### Example Output

Given the `.dependabot-sync.json` above and a `.github/dependabot.yml` containing an `updates` entry, running `dcs` produces:

```
version: 2
updates:
  - package-ecosystem: "npm" # See documentation for possible values
    directory: "/" # Location of package manifests
    schedule:
      interval: "weekly"
    ignore:
      - dependency-name: yaml
        versions:
          - ">=2.8.0 <3.0.0"
      - dependency-name: "@types/node"
        versions:
          - ">=22.20.8 <23.0.0"
      - dependency-name: typescript
        versions:
          - ">=4.9.3 <5.0.0"
      - dependency-name: my-other-dependency
        versions:
          - ">=41.9.3 <42.0.0"

```

## License

See the [LICENSE](https://github.com/Aguythatdoesstuff/dependabot-config-sync/blob/main/LICENSE) file for details.