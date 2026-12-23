import { spawn } from "node:child_process";
import fs from "node:fs";
import { resolve } from "node:path";
const [folder, end, ...filter] = process.argv.slice(2);
if (!folder || !Number.isFinite(Date.parse(end)))
  throw Error("Supply a run folder and ISO deadline");
const root = resolve(folder);
const jobs = [];
for (const file of fs
  .readdirSync(resolve(root, "routes"))
  .filter((s) => /^[a-z]+\.json$/.test(s))) {
  const id = file.split(".")[0];
  for (const { tag, gap, track } of JSON.parse(
    fs.readFileSync(resolve(root, "routes", file)),
  )) {
    const key = id + "-" + tag;
    if (filter.length && !filter.includes(id) && !filter.includes(key))
      continue;
    if (gap > 5 || track.length < 20) {
      console.log("REVIEW PLAN", key, gap);
      continue;
    }
    jobs.push({ key, id, tag, steps: track.length });
  }
}
const priority = ["DB", "DA", "AB", "AA", "AC", "DC"];
jobs.sort(
  (a, b) =>
    priority.indexOf(a.tag) - priority.indexOf(b.tag) || a.steps - b.steps,
);
for (const { key, id, tag } of jobs) {
  const base = resolve(root, key),
    remaining = Date.parse(end) - Date.now();
  if (remaining < 90000 || fs.existsSync(resolve(root, "stop"))) break;
  if (fs.existsSync(base + ".log")) continue;
  const log = fs.openSync(base + ".log", "wx");
  console.log(new Date().toISOString(), "START", key);
  const proc = spawn(
    process.execPath,
    ["--import", "tsx", "tools/probe-web-release.mjs", id],
    {
      windowsHide: true,
      stdio: ["ignore", log, log],
      env: {
        ...process.env,
        STRATLAB_OFFLINE_BUILD: "1",
        STRATLAB_PRODUCTION_ORIGIN: "",
        STRATLAB_MOVEMENT_AUDIT: "1",
        STRATLAB_ROUTE_DIR: root,
        STRATLAB_ROUTE_TAG: tag,
        STRATLAB_BROWSER_REPORT: "night-" + key + ".json",
      },
    },
  );
  const timeout = setTimeout(() => proc.kill(), Math.min(remaining, 900000));
  const code = await new Promise((done) => proc.once("exit", done));
  clearTimeout(timeout);
  fs.closeSync(log);
  const passed =
    code === 0 &&
    fs.readFileSync(base + ".log", "utf8").includes("BROWSER_PASS");
  console.log(new Date().toISOString(), key, passed ? "PASS" : "REVIEW");
}
