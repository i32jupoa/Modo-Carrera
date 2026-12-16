#!/usr/bin/env node
/**
 * verify — comando único de verificación de Modo Carrera (fase M, P1-10).
 *
 * Uso:
 *   npm run verify                 # todo: typecheck + suite test:* + vitest completo
 *   npm run verify -- --list       # lista los pasos sin ejecutarlos
 *   npm run verify -- --fail-fast  # para en el primer fallo
 *   npm run verify -- --skip-typecheck | --skip-suite | --skip-vitest
 *   npm run verify -- --only=test:fase-l,test:flags
 *
 * Por qué existe: la suite `test:*` y el vitest completo contaban historias
 * distintas (la suite podía dar verde con vitest en rojo, porque hay tests
 * vitest que ningún `test:*` cubre). `verify` corre las tres cosas en orden
 * y sale con código != 0 si algo falla, listando todos los fallos al final.
 *
 * Workers acotados: el vitest completo corre con --maxWorkers=2 (o el valor
 * de VERIFY_VITEST_WORKERS) para evitar timeouts/OOM por contención de CPU.
 * Los `test:*` se ejecutan en el orden en que aparecen en package.json,
 * excluyendo `test:watch` (interactivo) y el propio `verify`.
 *
 * CI: el repo hoy no es un repositorio git ni tiene remoto (se entrega por
 * ZIP/Lovable), así que no hay CI activa. El workflow está preparado en
 * `.github/workflows/verify.yml`: en cuanto el proyecto se suba a GitHub,
 * correrá `npm run verify` en cada push/PR sin tocar nada más.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const onlyArg = args.find((a) => a.startsWith("--only="));
const only = onlyArg ? new Set(onlyArg.slice("--only=".length).split(",").filter(Boolean)) : null;

const workers = process.env.VERIFY_VITEST_WORKERS || "2";

const suiteScripts = Object.keys(pkg.scripts ?? {}).filter(
  (name) => name.startsWith("test:") && name !== "test:watch",
);

const steps = [];
if (!has("--skip-typecheck")) steps.push({ name: "typecheck", cmd: ["run", "typecheck"] });
if (!has("--skip-suite")) {
  for (const name of suiteScripts) steps.push({ name, cmd: ["run", name] });
}
if (!has("--skip-vitest")) {
  steps.push({
    name: `vitest (completo, --maxWorkers=${workers})`,
    cmd: ["exec", "--", "vitest", "run", `--maxWorkers=${workers}`],
  });
}

const selected = only ? steps.filter((s) => only.has(s.name)) : steps;
if (only && selected.length === 0) {
  console.error(`verify: ningún paso coincide con --only=${[...only].join(",")}`);
  console.error(`Pasos disponibles:\n  ${steps.map((s) => s.name).join("\n  ")}`);
  process.exit(2);
}

if (has("--list")) {
  console.log(`verify: ${selected.length} pasos`);
  for (const [i, s] of selected.entries()) console.log(`  ${i + 1}. ${s.name}`);
  process.exit(0);
}

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const env = { ...process.env };
if (!env.NODE_OPTIONS) env.NODE_OPTIONS = "--max-old-space-size=8192";

const failures = [];
const started = Date.now();
for (const [i, step] of selected.entries()) {
  console.log(`\n=== verify [${i + 1}/${selected.length}] ${step.name} ===`);
  const t0 = Date.now();
  const result = spawnSync(npmCmd, step.cmd, {
    cwd: root,
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
  });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (result.status === 0) {
    console.log(`--- OK ${step.name} (${secs}s)`);
  } else {
    const code = result.status ?? `señal ${result.signal}`;
    console.log(`--- FALLO ${step.name} (exit ${code}, ${secs}s)`);
    failures.push(step.name);
    if (has("--fail-fast")) break;
  }
}

const totalSecs = ((Date.now() - started) / 1000).toFixed(1);
if (failures.length > 0) {
  console.log(`\nverify: FALLO en ${failures.length}/${selected.length} pasos (${totalSecs}s):`);
  for (const name of failures) console.log(`  - ${name}`);
  process.exit(1);
}
console.log(`\nverify: OK, ${selected.length}/${selected.length} pasos en verde (${totalSecs}s)`);
