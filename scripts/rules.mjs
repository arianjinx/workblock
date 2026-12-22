import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const LINE = "//";
const BLOCK = "/*";
const DIRECTIVES = [
  "eslint-disable",
  "@ts-expect-error",
  "@ts-ignore",
  "@ts-nocheck",
  "<reference",
  "@jsx",
  "@astro",
];

const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8",
})
  .stdout.split("\n")
  .filter((file) => file && existsSync(join(root, file)));

function stripStrings(line) {
  let out = "";
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      continue;
    }
    if (c === "\\") {
      i++;
      continue;
    }
    out += c;
  }
  return out;
}

function directive(line) {
  let body = line.trim();
  if (body.startsWith(LINE)) body = body.slice(LINE.length).trim();
  else if (body.startsWith(BLOCK)) body = body.slice(BLOCK.length).trim();
  else if (body.startsWith("*")) body = body.slice(1).trim();
  else return false;
  return DIRECTIVES.some((name) => body.startsWith(name));
}

function license(line) {
  return /SPDX-License-Identifier|\bCopyright\b|All rights reserved/.test(line);
}

function codeComment(line) {
  if (directive(line) || license(line)) return false;
  const trimmed = line.trim();
  if (trimmed.startsWith(LINE) || trimmed.startsWith(BLOCK)) return true;
  const bare = stripStrings(line);
  return (
    bare.includes(LINE) ||
    bare.includes(BLOCK) ||
    bare.includes("*/") ||
    bare.includes("<!--") ||
    bare.includes("-->")
  );
}

function shellComment(line, index) {
  const trimmed = line.trim();
  if (index === 0 && trimmed.startsWith("#!")) return false;
  if (trimmed.startsWith("#")) return true;
  return stripStrings(line).includes(" # ");
}

function kind(file, text) {
  if (/\.(mjs|js|html|css)$/.test(file)) return "code";
  if (
    file.endsWith(".sh") ||
    file.endsWith(".yml") ||
    file.endsWith(".yaml") ||
    file.endsWith(".toml") ||
    text.startsWith("#!")
  ) {
    return "shell";
  }
  return "";
}

const ALLOWED_MARKDOWN = new Set([
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "GOAL.md",
  "LAUNCH.md",
  "docs/DEVIATIONS.md",
]);
const BANNED_PATH = [
  [/^docs\/.*\.md$/, "no docs; the commit message is the record"],
  [/(^|\/)SKILL\.md$/, "no skills; scripts/verify.sh is the gate"],
  [/^\.agents\/skills\//, "no skills; scripts/verify.sh is the gate"],
  [/^\.claude\/skills\//, "no skills; scripts/verify.sh is the gate"],
  [/^\.cursor\/skills\//, "no skills; scripts/verify.sh is the gate"],
  [/(^|\/)DESIGN\.md$/, "no DESIGN.md; the commit message is the record"],
];

const KEPT_TEST = new Set(["prune.test.mjs"]);
const UNIT_TEST =
  /(?:^|\/)test\.[cm]?[jt]sx?$|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_.+\.py$|_test\.py$/;

const broken = [];
for (const file of files) {
  if (UNIT_TEST.test(file) && !KEPT_TEST.has(file)) {
    broken.push(
      `${file}: a unit test; scripts/score checks schedule.js, and e2e.mjs checks the browser`,
    );
  }
  for (const [pattern, why] of BANNED_PATH) {
    if (pattern.test(file) && !ALLOWED_MARKDOWN.has(file))
      broken.push(`${file}: ${why}`);
  }
  if (file.endsWith(".md") && !ALLOWED_MARKDOWN.has(file))
    broken.push(`${file}: no docs; the commit message is the record`);

  const path = join(root, file);
  if (!statSync(path).isFile()) continue;
  const text = readFileSync(path, "utf8");
  const mode = kind(file, text);
  if (!mode) continue;
  text.split("\n").forEach((line, index) => {
    const hit =
      mode === "shell" ? shellComment(line, index) : codeComment(line);
    if (hit) broken.push(`${file}:${index + 1}: comment; say it with a name`);
  });
}

const EXACT = /^\d+\.\d+\.\d+(-[\w.]+)?$/;
const SHA = /^[0-9a-f]{40}$/;

function exactDependencies() {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    const group = pkg[field];
    if (!group || typeof group !== "object") continue;
    for (const [name, spec] of Object.entries(group)) {
      if (!EXACT.test(spec))
        broken.push(
          `package.json: ${name} is ${JSON.stringify(spec)}, not an exact version`,
        );
    }
  }
  if (
    Array.isArray(pkg.trustedDependencies) &&
    pkg.trustedDependencies.length
  ) {
    broken.push(
      `package.json: trustedDependencies lets ${pkg.trustedDependencies.join(", ")} run install scripts`,
    );
  }
}

function installPolicy() {
  for (const npmFile of ["package-lock.json", ".npmrc"]) {
    if (existsSync(join(root, npmFile)))
      broken.push(`${npmFile}: Bun only; bun.lock and bunfig.toml replace it`);
  }
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (!/^bun@\d+\.\d+\.\d+$/.test(pkg.packageManager ?? "")) {
    broken.push('package.json: packageManager must be "bun@<exact version>"');
  }
  if (!Array.isArray(pkg.trustedDependencies)) {
    broken.push(
      "package.json: trustedDependencies must be an array, [] when nothing needs an install script",
    );
  }
  const bunfigPath = join(root, "bunfig.toml");
  const bunfig = existsSync(bunfigPath) ? readFileSync(bunfigPath, "utf8") : "";
  for (const setting of ["exact = true", "minimumReleaseAge = 259200"]) {
    if (!bunfig.split("\n").some((line) => line.trim() === setting))
      broken.push(`bunfig.toml: [install] needs ${setting}`);
  }
  const verify = readFileSync(join(root, "scripts/verify.sh"), "utf8");
  if (!verify.includes("bun install --frozen-lockfile --offline")) {
    broken.push(
      "scripts/verify.sh: install with bun install --frozen-lockfile --offline",
    );
  }
}

function actionPins() {
  const dir = join(root, ".github/workflows");
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (!/\.ya?ml$/.test(name)) continue;
    const file = join(".github/workflows", name);
    readFileSync(join(root, file), "utf8")
      .split("\n")
      .forEach((line, index) => {
        const uses = line.match(/^\s*-?\s*uses:\s*(\S+)/)?.[1];
        if (!uses || uses.startsWith("./")) return;
        const ref = uses.split("@")[1] ?? "";
        if (!SHA.test(ref))
          broken.push(`${file}:${index + 1}: ${uses} is not a commit SHA`);
      });
  }
}

function runnerPins() {
  for (const file of files) {
    if (
      !/\.(mjs|js|sh|ya?ml)$/.test(file) &&
      file !== ".agents/setup" &&
      file !== "package.json"
    )
      continue;
    const text = readFileSync(join(root, file), "utf8");
    for (const match of text.matchAll(
      /\b(?:bunx|bun\s+x|npx(?:\s+-y)?)\s+(?:--\S+\s+)*["']?([@\w./$-]+)/g,
    )) {
      const name = match[1];
      const at = name.lastIndexOf("@");
      const version = at > 0 ? name.slice(at + 1) : "";
      if (version && EXACT.test(version)) continue;
      broken.push(`${file}: runs ${name}, which is not an exact version`);
    }
  }
}

function installerPins() {
  for (const file of files) {
    if (!/\.(sh|ya?ml)$/.test(file) && file !== ".agents/setup") continue;
    readFileSync(join(root, file), "utf8")
      .split("\n")
      .forEach((line, index) => {
        const where = `${file}:${index + 1}`;
        if (
          /\b(?:curl|wget)\b.*\|\s*(?:sudo\s+(?:\S+=\S+\s+|env\s+)*)?(?:ba|z)?sh\b/.test(
            line,
          )
        )
          broken.push(
            `${where}: pipes a download into a shell; download a pinned release and check its SHA-256`,
          );
        if (/https?:\/\/\S*\/latest(?:[/-]|\b)/.test(line))
          broken.push(
            `${where}: downloads a moving "latest" URL; pin the version and its SHA-256`,
          );
      });
  }
}

function claudeFiles() {
  for (const file of files) {
    if (!/(^|\/)CLAUDE\.md$/.test(file)) continue;
    if (!files.includes(join(dirname(file), "AGENTS.md")))
      broken.push(`${file}: no AGENTS.md beside it`);
  }
  for (const file of files) {
    if (!/(^|\/)AGENTS\.md$/.test(file)) continue;
    const claude = join(dirname(file), "CLAUDE.md");
    const path = join(root, claude);
    const why = `${claude}: must be a regular file holding only the line @AGENTS.md`;
    if (
      !existsSync(path) ||
      lstatSync(path).isSymbolicLink() ||
      readFileSync(path, "utf8") !== "@AGENTS.md\n"
    )
      broken.push(why);
  }
}

function agentSetup() {
  const setup = "bash .agents/setup";
  const cursor = join(root, ".cursor/environment.json");
  if (
    !existsSync(cursor) ||
    JSON.parse(readFileSync(cursor, "utf8")).install !== setup
  ) {
    broken.push(`.cursor/environment.json: install must be "${setup}"`);
  }
  const claude = join(root, ".claude/settings.json");
  const remote =
    "[ \"$CLAUDE_CODE_REMOTE\" != true ] || { git -C \"$CLAUDE_PROJECT_DIR\" fetch -q --unshallow 2>/dev/null; bash \"$CLAUDE_PROJECT_DIR/.agents/setup\"; s=$?; grep '^export PATH=' \"$HOME/.bashrc\" >>\"${CLAUDE_ENV_FILE:-/dev/null}\"; exit $s; } >&2";
  const hooks = existsSync(claude)
    ? (JSON.parse(readFileSync(claude, "utf8")).hooks?.SessionStart ?? [])
    : [];
  if (
    !hooks.some((entry) => entry.hooks?.some((hook) => hook.command === remote))
  ) {
    broken.push(
      ".claude/settings.json: a SessionStart hook must run .agents/setup on a remote session",
    );
  }
}

exactDependencies();
installPolicy();
claudeFiles();
agentSetup();
actionPins();
runnerPins();
installerPins();

if (broken.length) {
  console.log(broken.join("\n"));
  process.exit(1);
}
