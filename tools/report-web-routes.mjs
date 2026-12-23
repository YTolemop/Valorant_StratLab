import fs from "node:fs";
import { resolve } from "node:path";
const [base, ...runs] = process.argv.slice(2);
const root = resolve(base);
const read = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const logs = [];
let complete = 0,
  basic = 0,
  review = 0;
const folders = runs.length ? runs : ["live"];
for (const f of fs
  .readdirSync(resolve(root, "live/routes"))
  .filter((v) => v.endsWith(".json"))
  .sort()) {
  const id = f.split(".")[0];
  const entry = read(resolve(root, "basic-" + id + ".log"))
    .split(/\r?\n/)
    .find((v) => v.startsWith("BROWSER_PASS "));
  const b = entry && JSON.parse(entry.slice(13));
  const ok =
    b &&
    b.map === id &&
    b.pointerLockMovementAndBoardSync &&
    b.rejectedVoidDrag;
  if (ok) basic++;
  const row = [id, ok ? "PASS" : "CHECK"];
  for (const { tag } of JSON.parse(read(resolve(root, "live/routes", f)))) {
    let value = "pending";
    for (const folder of folders) {
      const path = resolve(root, folder, id + "-" + tag);
      const log = read(path + ".log");
      if (!log) continue;
      const pass = log
        .split(/\r?\n/)
        .find((v) => v.startsWith("BROWSER_PASS "));
      const report = read(path + ".json");
      if (!report) {
        value = log.includes("Node.js v") ? "error" : "started";
        continue;
      }
      const data = JSON.parse(report);
      const images = ["start", "site", "return", "finish"].every((k) =>
        fs.existsSync(path + "-" + k + ".png"),
      );
      const legs = data.legs;
      const reached =
        legs.length === 2 &&
        legs.every((l) => l.reason === "arrived" && l.rows.length > 1);
      const abnormal = legs.some((l) =>
        l.rows.some(
          (r, i) =>
            i &&
            (Math.abs(r[2] - l.rows[i - 1][2]) > 1.5 ||
              Math.hypot(r[1] - l.rows[i - 1][1], r[3] - l.rows[i - 1][3]) >
                3.5),
        ),
      );
      const verified =
        pass &&
        JSON.parse(pass.slice(13)).roundTrip === tag &&
        data.gap <= 5 &&
        data.map === id &&
        reached &&
        images &&
        data.board?.returnDistance < 1.7;
      value = verified
        ? abnormal
          ? "check-trace"
          : "PASS"
        : legs.at(-1)?.reason === "arrived"
          ? log.includes("Node.js v")
            ? "error"
            : "started"
          : legs.at(-1)?.reason || "check";
    }
    if (value === "PASS") complete++;
    else if (!["pending", "started"].includes(value)) review++;
    row.push(tag + "=" + value);
  }
  logs.push(row.join(" "));
}
const body =
  logs.join("\n") +
  "\nBasic " +
  basic +
  "/13, round trips " +
  complete +
  "/56, review " +
  review +
  "\n";
console.log(body);
fs.writeFileSync(resolve(root, "progress.txt"), body);
