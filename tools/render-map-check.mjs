import { build } from "vite";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { resolve, sep } from "node:path";
import fs from "node:fs";
const root = resolve("public"),
  dir = resolve(process.argv[2]),
  anchors = JSON.parse(fs.readFileSync(resolve(dir, "../anchors.json")));
const [buildResult] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  publicDir: false,
  plugins: [
    {
      name: "qa-export",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/Viewer3D.tsx")) return code + "\nexport {loadModel};";
      },
    },
  ],
  build: {
    write: false,
    lib: {
      entry: "tools/map-view-check.js",
      formats: ["es"],
      fileName: "probe",
    },
    minify: false,
  },
});
const code = buildResult.output.find((x) => x.isEntry).code;
for (const id of process.argv.length > 3
  ? process.argv.slice(3)
  : Object.keys(anchors)) {
  if (!Object.hasOwn(anchors, id) || !/^[a-z]+$/.test(id))
    throw Error("Unknown map ID");
  const out = resolve(dir, id);
  fs.mkdirSync(out, { recursive: true });
  if (fs.existsSync(out + "/done.json")) continue;
  const survey = process.env.STRATLAB_POINT_SURVEY === "1";
  const points = survey
    ? anchors[id]
    : anchors[id]
        .filter(
          (p) =>
            p.best &&
            / Site$|^Mid |Bath|Garage|Tunnel|Hall|Kitchen|Tower/.test(p.name),
        )
        .sort(
          (a, b) =>
            Number(b.name.endsWith(" Site")) - Number(a.name.endsWith(" Site")),
        )
        .slice(0, 6);
  let finish;
  const wait = new Promise((r) => (finish = r));
  const server = createServer(async (req, res) => {
    try {
      if (
        req.headers.host !== "127.0.0.1:" + server.address().port ||
        (req.method === "POST" &&
          req.headers.origin !== "http://" + req.headers.host)
      ) {
        res.writeHead(403);
        return res.end();
      }
      const path = new URL(req.url, "http://localhost").pathname;
      if (path === "/")
        return res.end('<script type="module" src="/probe.js"></script>');
      if (path === "/probe.js") {
        res.setHeader("Content-Type", "text/javascript");
        return res.end(code);
      }
      if (path === "/settings")
        return res.end(
          JSON.stringify({
            id,
            points,
            survey,
            panorama: process.env.STRATLAB_PANORAMA === "1",
            motion: process.env.STRATLAB_MAP_MOTION === "1",
          }),
        );
      if (
        req.method === "POST" &&
        /^\/report\/(done|error|materials|\d+-\d+)$/.test(path)
      ) {
        const key = path.split("/").pop();
        let text = "";
        for await (const chunk of req) text += chunk;
        const data = JSON.parse(text);
        if (data.img) {
          fs.writeFileSync(
            out + "/" + key + ".png",
            Buffer.from(data.img, "base64"),
          );
          delete data.img;
        }
        fs.writeFileSync(out + "/" + key + ".json", JSON.stringify(data));
        res.end("ok");
        if (["done", "error"].includes(key)) finish(key);
        return;
      }
      const file = resolve(root, "." + decodeURIComponent(path));
      if (
        !file.startsWith(root + sep) ||
        !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
      ) {
        res.writeHead(404);
        return res.end();
      }
      res.setHeader("Content-Length", fs.statSync(file).size);
      res.setHeader(
        "Content-Type",
        {
          png: "image/png",
          js: "text/javascript",
          wasm: "application/wasm",
          webp: "image/webp",
          jpg: "image/jpeg",
        }[file.split(".").pop()] || "application/octet-stream",
      );
      fs.createReadStream(file)
        .on("error", () => res.destroy())
        .pipe(res);
    } catch (e) {
      console.error(e);
      res.end();
      finish("error");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const profile = fs.mkdtempSync(resolve(dir, "chrome-"));
  console.log("start", id);
  const child = spawn(
    process.env.STRATLAB_BROWSER ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
      "--headless=new",
      ...(process.env.STRATLAB_WORKSPACE_SANDBOX === "1"
        ? ["--no-sandbox"]
        : []),
      "--disable-crash-reporter",
      "--disable-breakpad",
      "--disable-crashpad-for-testing",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--disable-background-networking",
      "--no-first-run",
      "--disable-extensions",
      "--no-default-browser-check",
      "--user-data-dir=" + profile,
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "http://127.0.0.1:" + server.address().port,
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );
  child.stderr.on("data", (d) => fs.appendFileSync(out + "/chrome.log", d));
  child.on("exit", (n) => finish("exit " + n));
  const timeout = setTimeout(() => finish("timeout"), survey ? 900000 : 300000);
  const result = await wait;
  clearTimeout(timeout);
  console.log(id, result);
  child.kill();
  server.close();
  server.closeAllConnections();
  await new Promise((r) => setTimeout(r, 500));
  if (profile.startsWith(dir + sep + "chrome-"))
    await fs.promises
      .rm(profile, { force: true, recursive: true, maxRetries: 3 })
      .catch(console.warn);
  if (result !== "done") {
    process.exitCode = 1;
    break;
  }
}
