/* eslint-disable @typescript-eslint/no-require-imports */
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, readdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

function discoverTests(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) return [];
    if (entry.isDirectory()) return discoverTests(path);
    return entry.isFile() && /\.test\.(mjs|cjs|js|ts)$/.test(entry.name) ? [path] : [];
  }).sort();
}
function main() {
const tests = discoverTests(resolve("tests"));
if (!tests.length) throw new Error("No tests found");
console.log("TEST_FILES=" + JSON.stringify(tests));
const outputDir = mkdtempSync(join(tmpdir(), "k-recipe-tests-"));
const tsc = resolve("node_modules/typescript/bin/tsc");
const sources = [
  "src/lib/meal-domain.ts",
  "src/lib/pantry-domain.ts",
  "src/lib/model.ts",
  "src/lib/recipe-catalog.ts",
  "src/lib/supabaseClient.ts",
  "src/lib/passcode-session.ts",
  "src/lib/http-input.ts",
  "src/lib/concurrency.ts",
  "src/lib/constants.ts",
  "src/lib/schema.ts",
  "src/lib/types.ts",
  "src/lib/storage.ts",
];

try {
  const compile = spawnSync(process.execPath, [
    tsc,
    "--target", "ES2022",
    "--module", "commonjs",
    "--moduleResolution", "node",
    "--types", "node",
    "--skipLibCheck",
    "--rootDir", "src/lib",
    "--outDir", outputDir,
    ...sources,
  ], { stdio: "inherit" });
  if (compile.status !== 0) process.exitCode = compile.status ?? 1;
  else {
    const result = spawnSync(process.execPath, ["--test", ...tests], {
      stdio: "inherit",
      env: { ...process.env, NODE_TEST_CONTEXT: undefined, NODE_PATH: resolve("node_modules"), K_RECIPE_TEST_BUILD_DIR: outputDir },
    });
    process.exitCode = result.status ?? 1;
  }
} finally {
  rmSync(outputDir, { recursive: true, force: true });
}

}
module.exports = { discoverTests };
if (require.main === module) main();
