// the dhaka pull request checks, run locally from the repository root:
//
//   EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs [--skip-build]
//
// every step runs, in order, and stops at the first failure. logs, screenshots
// and summary.json go to target/ci/dhaka; the build stays in
// target/cache/build/dhaka-drive/target/web-dist. nothing is pushed or deployed.
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { createWriteStream, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const EXACT_PIN = "e1d19108811792027266e7184f8c1d5321cf5aea";
const PORT = 8815;
const repo = resolve(import.meta.dir, "../..");
process.chdir(repo);
const skipBuild = process.argv.includes("--skip-build");
const artifacts = resolve(process.env.ARTIFACTS || join(repo, "target/ci/dhaka"));
const builds = resolve(process.env.DRIVE_BUILDS || join(repo, "target/cache/build"));
const dir = join(builds, "dhaka-drive");
const site = join(dir, "target/web-dist");
const exact = resolve(process.env.EXACT || join(repo, ".exact/checkout"));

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
};

const summary = { started: new Date().toISOString(), exact, exactPin: EXACT_PIN, site, steps: [] };
const save = () => writeFile(join(artifacts, "summary.json"), JSON.stringify(summary, null, 2));

async function run(name, command, { cwd = repo, expect } = {}) {
  const log = join(artifacts, "logs", String(summary.steps.length + 1).padStart(2, "0") + "-" + name + ".log");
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

async function git(args, cwd) {
  const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const text = (await new Response(child.stdout).text()).trim();
  return (await child.exited) === 0 ? text : null;
}

let server;
try {
  summary.commit = await git(["rev-parse", "HEAD"], repo);
  summary.dirty = Boolean(await git(["status", "--porcelain"], repo));
  // the engine revision the web build is tested against, see README.md.
  summary.exactCommit = await git(["rev-parse", "HEAD"], exact);
  if (summary.exactCommit !== EXACT_PIN)
    throw Error(`EXACT=${exact} is at ${summary.exactCommit ?? "no git checkout"}, expected ${EXACT_PIN}`);
  for (const tool of ["uv", "rustup", "cargo", "git"])
    if (!Bun.which(tool, { PATH: env.PATH })) throw Error(tool + " is required on PATH");
  if (!existsSync(join(exact, "node_modules/playwright-core/index.mjs")))
    throw Error("install the exact checkout's node modules so playwright-core is available");
  if (await fetch(`http://127.0.0.1:${PORT}/`).then(() => true, () => false))
    throw Error(`port ${PORT} is already in use; stop ./play-city dhaka before running the checks`);

  await run("launcher", ["bun", "exact.mjs", "--help"]);
  await run("detector", ["bun", "scene/dhaka/check.mjs", "--self-test", "--out", join(artifacts, "detector")]);
  if (skipBuild) {
    summary.steps.push({ name: "build", skipped: true });
    if (!existsSync(join(site, "index.html"))) throw Error("--skip-build needs an existing build at " + site);
  } else await run("build", ["./play-city", "dhaka", "--rebuild", "--build-only"]);
  await run("unit", ["bun", "test", "--timeout", "60000", "scene/dhaka/", "scene/dhaka-streets.test.mjs", "scene/editions/", "scene/traffic.test.mjs", "scene/traffic-contact.test.mjs", "scene/road-arrival.test.mjs", "scene/weather.test.mjs"]);
  await run("rust", ["bun", "exact.mjs", "test-rust"], { cwd: dir });
  await run("contract", ["bun", "exact.mjs", "contract", "build", "app.contract", "--json"], {
    cwd: dir,
    expect: (out) => (out.trim().split("\n").at(-1).trim() === "[]" ? null : "diagnostics were reported"),
  });
  await run("contract-web", ["bun", "exact.mjs", "test", "web"], { cwd: dir });
  await run("arrivals", ["bun", "scene/editions/pins.mjs", site]);

  console.log(`\n=== serve ${site} on ${PORT}`);
  server = Bun.spawn([process.execPath, join(exact, "host/web/serve.mjs"), site, "--port", String(PORT), "--loopback"], {
    cwd: dir,
    env,
    stdout: Bun.file(join(artifacts, "logs/serve.log")),
    stderr: Bun.file(join(artifacts, "logs/serve.err.log")),
  });
  const url = `http://127.0.0.1:${PORT}/`;
  for (let i = 0; ; i++) {
    const ok = await fetch(url + "exact.json").then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 120 || server.exitCode !== null) throw Error("the local server did not start, see logs/serve*.log");
    await Bun.sleep(250);
  }
  await run("browser", ["bun", "scene/dhaka/check.mjs", url, "--out", join(artifacts, "browser")]);
  await run("transit", ["bun", "scene/dhaka/check-transit.mjs", url, "--out", join(artifacts, "transit")]);
  await run("gameplay", ["bun", "scene/dhaka/gameplay-check.mjs", url, "--out", join(artifacts, "gameplay")]);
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
