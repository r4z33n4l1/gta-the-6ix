// the dhaka pull request checks, run locally from the repository root:
//
//   EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs [--skip-build] [--steps a,b] [--reuse-geometry] [--part name]
//
// with no flags every step runs, in order, and stops at the first failure.
// --steps runs a subset, in the same order: launcher, detector, geometry, build,
// stage, unit, rust, contract, contract-web, arrivals, browser, transit, bridges, gameplay, water, noka. geometry stages
// the blender meshes on their own; stage stages the game without the wasm build,
// for the rust and contract checks. --reuse-geometry keeps staged meshes that are
// already in the build folder instead of rebuilding them. --part names this
// slice in its summary file, summary-<part>.json, so the github jobs can merge.
// logs, screenshots and summary.json go to target/ci/dhaka; the build stays in
// target/cache/build/dhaka-drive/target/web-dist. nothing is pushed or deployed.
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { createWriteStream, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const EXACT_PIN = "e1d19108811792027266e7184f8c1d5321cf5aea";
const PORT = 8815;
const STEPS = ["launcher", "detector", "geometry", "build", "stage", "unit", "rust", "contract", "contract-web", "arrivals", "browser", "transit", "bridges", "gameplay", "water", "noka"];
const repo = resolve(import.meta.dir, "../..");
process.chdir(repo);
const argv = process.argv.slice(2);
const option = (name) => {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  if (!value || value.startsWith("--")) throw Error(name + " needs a value");
  return value;
};
const skipBuild = argv.includes("--skip-build");
const reuseGeometry = argv.includes("--reuse-geometry");
const part = option("--part");
if (part && !/^[a-z0-9-]+$/.test(part)) throw Error("--part takes lower case letters, digits and dashes");
const asked = option("--steps")?.split(",").map((step) => step.trim()).filter(Boolean);
for (const step of asked ?? []) if (!STEPS.includes(step)) throw Error(`unknown step ${step}; the steps are ${STEPS.join(", ")}`);
// the full sequence builds (geometry and staging included) unless told not to.
const steps = new Set(asked ?? STEPS.filter((step) => !["geometry", "stage"].includes(step)));
if (skipBuild) steps.delete("build");
if (steps.has("build")) steps.delete("stage");
const wants = (...names) => names.some((name) => steps.has(name));
const artifacts = resolve(process.env.ARTIFACTS || join(repo, "target/ci/dhaka"));
const builds = resolve(process.env.DRIVE_BUILDS || join(repo, "target/cache/build"));
const dir = join(builds, "dhaka-drive");
const site = join(dir, "target/web-dist");
const exact = resolve(process.env.EXACT || join(repo, ".exact/checkout"));
// the meshes the geometry phase leaves behind; play-city checks the same two.
const geometryStaged = () => ["deck/footways.json", "deck/bremner.glb"].every((file) => existsSync(join(dir, file)));

await mkdir(join(artifacts, "logs"), { recursive: true });
// child scripts call `bun` by name. use the bun running this script.
const shim = join(artifacts, "bin");
await mkdir(shim, { recursive: true });
await rm(join(shim, "bun"), { force: true });
await symlink(process.execPath, join(shim, "bun"));
// exact runs `cargo +<toolchain>`, which needs the rustup proxy. a homebrew
// cargo earlier on PATH breaks that, so prefer rustup's bin directory.
const rustup = join(homedir(), ".cargo/bin");
const env = {
  ...process.env,
  PATH: [shim, ...(existsSync(join(rustup, "rustup")) ? [rustup] : []), process.env.PATH].join(":"),
  EXACT: exact,
  DRIVE_BUILDS: builds,
  DHAKA_OUTPUT: dir,
  EXACT_FEEDBACK: "0",
  CI_ARTIFACTS: artifacts,
  CARGO_INCREMENTAL: "0",
};

const summary = { started: new Date().toISOString(), part, exact, exactPin: EXACT_PIN, site, steps: [] };
const summaryFile = join(artifacts, part ? `summary-${part}.json` : "summary.json");
const save = () => writeFile(summaryFile, JSON.stringify(summary, null, 2));

// logs are numbered by the step's place in the full sequence, so slices run on
// separate machines merge into the same listing a local run writes.
const logName = (name) => {
  const [step, sub] = name.split(":");
  const index = String(STEPS.indexOf(step) + 1).padStart(2, "0");
  return `${index}-${step}${sub ? "-" + sub : ""}.log`;
};

async function run(name, command, { cwd = repo, expect } = {}) {
  const log = join(artifacts, "logs", logName(name));
  const step = { name, command: command.join(" "), cwd, log };
  summary.steps.push(step);
  console.log(`\n=== ${name}: ${step.command}${cwd === repo ? "" : "  (in " + cwd + ")"}`);
  const file = createWriteStream(log);
  const started = Date.now();
  const child = Bun.spawn(command, { cwd, env, stdout: "pipe", stderr: "pipe" });
  let output = "";
  const pump = async (stream, sink) => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      const text = decoder.decode(chunk, { stream: true });
      output += text;
      sink.write(text);
      file.write(text);
    }
  };
  await Promise.all([pump(child.stdout, process.stdout), pump(child.stderr, process.stderr), child.exited]);
  file.end();
  step.exitCode = child.exitCode;
  step.seconds = Math.round((Date.now() - started) / 100) / 10;
  let problem = child.exitCode === 0 ? null : "exit code " + child.exitCode;
  if (!problem && expect) problem = expect(output);
  step.ok = !problem;
  await save();
  if (problem) throw Error(`${name} failed: ${problem} (log: ${log})`);
  return output;
}

const skip = (name, reason) => {
  summary.steps.push({ name, skipped: true, reason });
  console.log(`\n=== ${name}: skipped, ${reason}`);
};

async function git(args, cwd) {
  const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const text = (await new Response(child.stdout).text()).trim();
  return (await child.exited) === 0 ? text : null;
}

// the geometry phase of play-city: staged python, then the blender meshes and footways.
async function geometry() {
  if (reuseGeometry && geometryStaged()) return skip("geometry", "reusing the staged meshes in " + join(dir, "deck"));
  await run("geometry:stage", ["bun", "scene/editions/stage.mjs", "dhaka", "geometry"]);
  await run("geometry:meshes", ["uv", "run", "scene/build.py"], { cwd: dir });
  await run("geometry:footways", ["uv", "run", "scene/footways.py"], { cwd: dir });
}

let server;
try {
  summary.selected = STEPS.filter((step) => steps.has(step));
  summary.commit = await git(["rev-parse", "HEAD"], repo);
  summary.dirty = Boolean(await git(["status", "--porcelain"], repo));
  // the engine revision the web build is tested against, see README.md.
  summary.exactCommit = await git(["rev-parse", "HEAD"], exact);
  if (summary.exactCommit !== EXACT_PIN)
    throw Error(`EXACT=${exact} is at ${summary.exactCommit ?? "no git checkout"}, expected ${EXACT_PIN}`);
  const needsGeometry = wants("geometry") || (wants("build", "stage") && !(reuseGeometry && geometryStaged()));
  const tools = ["git", ...(needsGeometry ? ["uv"] : []), ...(wants("build", "stage", "rust", "contract-web") ? ["rustup", "cargo"] : [])];
  for (const tool of tools) if (!Bun.which(tool, { PATH: env.PATH })) throw Error(tool + " is required on PATH");
  if (wants("detector", "contract-web", "browser", "transit", "bridges", "gameplay", "water", "noka") && !existsSync(join(exact, "node_modules/playwright-core/index.mjs")))
    throw Error("install the exact checkout's node modules so playwright-core is available");
  if (wants("browser", "transit", "bridges", "gameplay", "water", "noka") && (await fetch(`http://127.0.0.1:${PORT}/`).then(() => true, () => false)))
    throw Error(`port ${PORT} is already in use; stop ./play-city dhaka before running the checks`);

  if (wants("launcher")) await run("launcher", ["bun", "exact.mjs", "--help"]);
  if (wants("detector"))
    await run("detector", ["bun", "scene/dhaka/check.mjs", "--self-test", "--out", join(artifacts, "detector")]);
  if (wants("geometry")) await geometry();
  if (wants("build")) {
    // --refresh keeps staged meshes; play-city rebuilds them when they are missing.
    const mode = reuseGeometry && geometryStaged() ? "--refresh" : "--rebuild";
    await run("build", ["./play-city", "dhaka", mode, "--build-only"]);
  } else if (wants("arrivals", "browser", "transit", "bridges", "gameplay", "water", "noka") && !existsSync(join(site, "index.html")))
    throw Error("the arrivals and browser checks need an existing build at " + site);
  if (wants("stage")) {
    if (!(reuseGeometry && geometryStaged())) await geometry();
    await run("stage", ["bun", "scene/editions/stage.mjs", "dhaka", "app"]);
    await run("stage:collisions", ["bun", "scene/collisions.mjs"], { cwd: dir });
  }
  if (wants("unit"))
    await run("unit", ["bun", "test", "--timeout", "60000", "scene/dhaka/", "scene/dhaka-streets.test.mjs", "scene/editions/", "scene/traffic.test.mjs", "scene/traffic-contact.test.mjs", "scene/road-arrival.test.mjs", "scene/weather.test.mjs"]);
  if (wants("rust", "contract", "contract-web") && !existsSync(join(dir, "app.contract")))
    throw Error("the rust and contract checks need a staged game at " + dir + "; add the build or stage step");
  if (wants("rust")) await run("rust", ["bun", "exact.mjs", "test-rust"], { cwd: dir });
  if (wants("contract"))
    await run("contract", ["bun", "exact.mjs", "contract", "build", "app.contract", "--json"], {
      cwd: dir,
      expect: (out) => (out.trim().split("\n").at(-1).trim() === "[]" ? null : "diagnostics were reported"),
    });
  if (wants("contract-web")) await run("contract-web", ["bun", "exact.mjs", "test", "web"], { cwd: dir });
  if (wants("arrivals")) await run("arrivals", ["bun", "scene/editions/pins.mjs", site]);

  if (wants("browser", "transit", "bridges", "gameplay", "water", "noka")) {
    console.log(`\n=== serve ${site} on ${PORT}`);
    server = Bun.spawn([process.execPath, join(exact, "host/web/serve.mjs"), site, "--port", String(PORT), "--loopback"], {
      cwd: existsSync(dir) ? dir : repo,
      env,
      stdout: Bun.file(join(artifacts, "logs/serve.log")),
      stderr: Bun.file(join(artifacts, "logs/serve.err.log")),
    });
    const url = `http://127.0.0.1:${PORT}/`;
    for (let i = 0; ; i++) {
      const ok = await fetch(url + "exact.json").then((r) => r.ok, () => false);
      if (ok) break;
      // two minutes: a fresh exact checkout builds its filesystem helper first.
      if (i > 480 || server.exitCode !== null) throw Error("the local server did not start, see logs/serve*.log");
      await Bun.sleep(250);
    }
    if (wants("browser")) await run("browser", ["bun", "scene/dhaka/check.mjs", url, "--out", join(artifacts, "browser")]);
    if (wants("transit"))
      await run("transit", ["bun", "scene/dhaka/check-transit.mjs", url, "--out", join(artifacts, "transit")]);
    // the water taxi under each raised hatirjheel deck, the decks from the
    // street, traffic on them and the car driven up onto each.
    if (wants("bridges"))
      await run("bridges", ["bun", "scene/dhaka/bridge-shots.mjs", url, "--out", join(artifacts, "bridges")]);
    if (wants("gameplay"))
      await run("gameplay", ["bun", "scene/dhaka/gameplay-check.mjs", url, "--out", join(artifacts, "gameplay")]);
    // the chase camera keeps its distance among the street furniture (rides with the gameplay step).
    if (wants("gameplay"))
      await run("camera", ["bun", "scene/dhaka/camera-check.mjs", url, "--out", join(artifacts, "camera")]);
    // a car into the gulshan lake, a swim to the jetty and the daytime swimmers.
    if (wants("water"))
      await run("water", ["bun", "scene/dhaka/water-check.mjs", url, "--out", join(artifacts, "water")]);
    // hire a noka at police plaza, run it under a raised deck, dive, surface and dock.
    if (wants("noka")) await run("noka", ["bun", "scene/dhaka/noka-check.mjs", url, "--out", join(artifacts, "noka")]);
  }
  summary.ok = true;
} catch (error) {
  summary.ok = false;
  summary.error = error.message;
  console.error("\n" + error.message);
} finally {
  server?.kill();
  await server?.exited;
  summary.finished = new Date().toISOString();
  await save();
  console.log(`\n${summary.ok ? "PASSED" : "FAILED"}. Artifacts: ${artifacts}  Build: ${site}`);
}
process.exit(summary.ok ? 0 : 1);
