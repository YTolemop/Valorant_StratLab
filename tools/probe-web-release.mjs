import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";

const root = process.cwd();
const qa = resolve(root, "work/map-extraction/web-release-qa");
const staged = resolve(root, "work/map-extraction/web-release-staging");
const productionOrigin = process.env.STRATLAB_PRODUCTION_ORIGIN;
const offline = process.env.STRATLAB_OFFLINE_BUILD === "1";
const currentBuild = productionOrigin || offline;
if (productionOrigin && !/^http:\/\/127\.0\.0\.1:\d+$/.test(productionOrigin)) {
  throw new Error("The production browser check requires an IPv4 loopback URL");
}
const maps = JSON.parse(await readFile(resolve(currentBuild ? root : qa, "src/released-maps.json")));
const requested = process.argv.slice(2);
const movementAudit = process.env.STRATLAB_MOVEMENT_AUDIT === "1";
const folder = process.env.STRATLAB_ROUTE_DIR;
const routeTag = process.env.STRATLAB_ROUTE_TAG;
if (routeTag) assert(folder && movementAudit && requested.length === 1 && /^[AD][ABC]$/.test(routeTag));
const appearanceAudit = process.env.STRATLAB_APPEARANCE_AUDIT === "1";
const localizationAudit = process.env.STRATLAB_LOCALIZATION_AUDIT === "1";
const meshAudit = process.env.STRATLAB_MESH_AUDIT === "1";
const floorSweep = process.env.STRATLAB_FLOOR_SWEEP === "1";
const lowerFloorSweep = process.env.STRATLAB_FLOOR_SWEEP === "lower";
const siteSurvey = process.env.STRATLAB_SITE_SURVEY === "1";
const applyFloorCorrections = process.env.STRATLAB_APPLY_FLOOR_CORRECTIONS === "1"
  ? (await import("../src/placement.ts")).correctPlacementGrid
  : null;
const reportName = process.env.STRATLAB_BROWSER_REPORT ?? "browser-results.json";
assert(/^[a-z0-9-]+\.json$/i.test(reportName), reportName);
const heightReplay = process.env.STRATLAB_HEIGHT_REPLAY
  ? JSON.parse(await readFile(process.env.STRATLAB_HEIGHT_REPLAY, "utf8"))
  : {};
const clearanceReplay = process.env.STRATLAB_CLEARANCE_REPLAY
  ? JSON.parse(await readFile(process.env.STRATLAB_CLEARANCE_REPLAY, "utf8"))
  : {};
const referenceShots = process.env.STRATLAB_REFERENCE_SHOTS
  ? JSON.parse(await readFile(process.env.STRATLAB_REFERENCE_SHOTS, "utf8"))
  : {};
const authoredLabels = appearanceAudit
  ? JSON.parse(await readFile(resolve(root, "src/map-label-positions.json")))
  : {};
const ascentCallouts = JSON.parse(await readFile(resolve(root,"src/ascent-callouts.json"), "utf8"));
const effectMaps = appearanceAudit
  ? new Set(JSON.parse(await readFile(resolve(root, "diagnostics/web-map-render-audit.json"))).maps
      .filter((map) => map.material.flowMapsInBaseColor.length).map((map) => map.id))
  : new Set();
if (requested.includes("ascent")) {
  const { ASCENT } = await import("../src/maps.ts");
  maps.unshift(ASCENT);
}
const profileBase = resolve(process.env.STRATLAB_PROFILE_BASE || tmpdir());
const profile = await mkdtemp(resolve(profileBase, "stratlab-chrome-"));
function unusedLoopbackPort() {
  return new Promise((done) => {
    const portFinder = createServer();
    portFinder.listen(0, "127.0.0.1", () => {
      const { port } = portFinder.address();
      portFinder.close(() => done(port));
    });
  });
}
const port = currentBuild ? null : await unusedLoopbackPort();
const debugPort = offline ? null : await unusedLoopbackPort();
const server = currentBuild ? null : spawn(
  process.execPath,
  [resolve(root, "node_modules/tsx/dist/cli.mjs"), "server/index.ts"],
  {
    cwd: qa,
    env: {
      ...process.env,
      PORT: String(port),
      TACTICAL_ROOM_DIR: resolve(profile, "rooms"),
    },
    windowsHide: true,
    stdio: "inherit",
  },
);
const chrome = spawn(
  process.env.STRATLAB_BROWSER ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  [
    "--headless=new",
    ...(process.env.STRATLAB_WORKSPACE_SANDBOX === "1"
      ? [
          "--no-sandbox",
          "--use-angle=swiftshader",
          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
        ]
      : []),
    offline ? "--remote-debugging-pipe" : `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    routeTag ? "--window-size=960,700" : "--window-size=1200,900",
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ],
  { windowsHide: true, stdio: offline
      ? ["ignore", "ignore", "pipe", "pipe", "pipe"]
      : ["ignore", "ignore", "pipe"] },
);
chrome.stderr.on("data", (data) => process.stderr.write(data));
let socket;
let cdpSession;
let sequence = 0;
let report = [];
const messages = new Map();
const requestErrors = [];
const materialRequests = new Set();
const deviceError = [];
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(callback, name, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let error;
  while (Date.now() < deadline) {
    try {
      const value = await callback();
      if (value) return value;
    } catch (err) {
      error = err;
    }
    await delay(250);
  }
  throw new Error(`Timed out: ${name}${error ? ` (${error.message})` : ""}`);
}
function send(method, params = {}, timeout = 15000) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      messages.delete(id);
      reject(new Error(method));
    }, timeout);
    messages.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, sessionId: cdpSession }));
  });
}
async function evaluate(expression) {
  const response = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (response.exceptionDetails)
    throw new Error(
      response.exceptionDetails.exception?.description ||
        response.exceptionDetails.text,
    );
  return response.result.value;
}
async function mouse(type, point, extra) {
  await send("Input.dispatchMouseEvent", {
    type,
    x: point.x,
    y: point.y,
    ...extra,
  });
}
async function click(point) {
  await mouse("mouseMoved", point, {});
  await mouse("mousePressed", point, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await mouse("mouseReleased", point, { button: "left", clickCount: 1 });
}
async function drag(from, to) {
  await mouse("mouseMoved", from, {});
  await mouse("mousePressed", from, {
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  for (let i = 1; i <= 10; i++) {
    await mouse(
      "mouseMoved",
      {
        x: from.x + ((to.x - from.x) * i) / 10,
        y: from.y + ((to.y - from.y) * i) / 10,
      },
      { button: "left", buttons: 1 },
    );
  }
  await mouse("mouseReleased", to, { button: "left", clickCount: 1 });
}
async function turnInPov(viewport) {
  const { x, y, width, height } = viewport;
  const center = { x: x + width * 0.52, y: y + height * 0.5 };
  const marker = () => evaluate(
    "document.querySelector('.pov-minimap path')?.getAttribute('transform')",
  );
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.bringToFront");
  await evaluate(`(() => {
    window.movementProbeKeys = [];
    window.addEventListener('keydown', (event) =>
      window.movementProbeKeys.push([event.code, event.ctrlKey, event.altKey, event.metaKey]),
      {capture:true, once:true});
  })()`);
  await click(center);
  await until(async () => {
    if (await evaluate("!!document.querySelector('.pov-controls [role=status]')"))
      throw Error(await evaluate("document.querySelector('.pov-controls [role=status]').textContent"));
    return evaluate("document.pointerLockElement?.tagName === 'CANVAS' && /釋放滑鼠|Release mouse/.test(document.querySelector('.pov-controls button').textContent)");
  }, "POV pointer lock", 5000);
  const before = await marker();
  const turned = await until(async () => {
    // CDP absolute mouse coordinates do not produce relative deltas while locked.
    await evaluate("document.dispatchEvent(new MouseEvent('mousemove', {movementX:72, movementY:22, buttons:0}))");
    const current = await marker();
    return current && current !== before && current;
  }, "free mouse look without holding a button", 5000);
  return { marker, turned };
}
async function moveInPov(viewport, agent) {
  const { marker, turned } = await turnInPov(viewport);
  const eyeY = () => evaluate("Number(document.querySelector('.pov-minimap')?.dataset.eyeY)");
  const press = (type, key, code, windowsVirtualKeyCode) =>
    send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode });
  const standing = await eyeY();
  await press("keyDown", "Control", "ControlLeft", 17);
  try {
    await until(async () => await eyeY() < standing - 0.45, "crouch lowers the eye", 8000);
  } catch (error) {
    const observed = await evaluate(`({
      keys: window.movementProbeKeys,
      locked: !!document.pointerLockElement,
      focus: document.hasFocus(),
      eyeY: document.querySelector('.pov-minimap')?.dataset.eyeY,
    })`);
    throw new Error(`${error.message}: ${JSON.stringify({standing, ...observed})}`);
  }
  await press("keyUp", "Control", "ControlLeft", 17);
  await until(async () => Math.abs(await eyeY() - standing) < 0.03, "standing restores eye height");
  await evaluate(`(() => {
    const hud = document.querySelector('.pov-minimap');
    window.probeJumpPeak = Number(hud.dataset.eyeY);
    const observer = new MutationObserver(() => {
      window.probeJumpPeak = Math.max(window.probeJumpPeak, Number(hud.dataset.eyeY));
    });
    observer.observe(hud, { attributeFilter: ['data-eye-y'] });
  })()`);
  await press("keyDown", " ", "Space", 32);
  await press("keyUp", " ", "Space", 32);
  await until(async () => (await evaluate("window.probeJumpPeak")) > standing + 0.18, "Space raises the eye");
  await until(async () => Math.abs(await eyeY() - standing) < 0.04, "jump lands on the starting floor");
  await press("keyDown", "w", "KeyW", 87);
  const walked = await until(async () => {
    const current = await marker();
    return current?.split(" rotate")[0] !== turned.split(" rotate")[0] && current;
  }, "WASD moves the live 2D marker", 5000);
  await press("keyUp", "w", "KeyW", 87);
  await press("keyDown", "Escape", "Escape", 27);
  await press("keyUp", "Escape", "Escape", 27);
  await until(() => evaluate("!document.pointerLockElement"), "Escape releases pointer lock", 5000);
  const committed = await until(async () => {
    const updated = (await draft())?.objects.find(({ id }) => id === agent.id);
    return updated && Math.hypot(updated.u - agent.u, updated.v - agent.v) > 0.00001 && updated;
  }, "POV position committed to the 2D board");
  assert.notEqual(committed.heading, agent.heading);
  assert(walked);
  await leavePov();
  const sightMatches = await until(() => evaluate(`(() => {
    const board = window.Konva.stages.find(stage => stage.content.closest('.board-canvas'));
    const map = board.findOne('.map');
    const sight = board.findOne('.agent-vision');
    if (!map || !sight) return false;
    const expected = map.getAbsoluteTransform().point({x:${committed.u * 1000},y:${committed.v * 1000}});
    const actual = sight.getAbsolutePosition();
    return Math.hypot(expected.x - actual.x, expected.y - actual.y) < 0.1 && sight.points().length > 4;
  })()`), "saved position and eye-level sight cone rendered in the 2D board");
  assert(sightMatches);
}
function plane(grid, map, key) {
  const x = grid.x0 + (key % grid.width) * grid.step,
    z = grid.z0 + Math.floor(key / grid.width) * grid.step;
  return {
    u: z * map.xMultiplier + map.xOffset,
    v: x * map.zMultiplier + map.zOffset,
    x,
    z,
    y: grid.cells[key].at(-1) / 100,
  };
}
function stablePoints(grid, map, callouts) {
  const cells = grid.cells;
  const candidates = Object.keys(cells)
    .map(Number)
    .filter((key) => {
      if (siteSurvey && map.id === "ascent" && cells[key].length > 1) return false;
      const y = cells[key].at(-1);
      return [-1, 0, 1].every((dx) =>
        [-1, 0, 1].every((dz) => {
          const values = cells[key + dx + dz * grid.width];
          return values && Math.abs(values.at(-1) - y) <= 6;
        }),
      );
    })
    .map((key) => plane(grid, map, key))
    .filter((p) => Math.min(p.u, 1 - p.u, p.v, 1 - p.v) > (siteSurvey ? 0.05 : 0.13));
  candidates.sort(
    (a, b) =>
      Math.hypot(a.u - 0.55, a.v - 0.55) - Math.hypot(b.u - 0.55, b.v - 0.55),
  );
  const roomy = candidates.filter((point) => {
    const x = Math.round((point.x - grid.x0) / grid.step);
    const z = Math.round((point.z - grid.z0) / grid.step);
    return [-4, 0, 4].every((dx) =>
      [-4, 0, 4].every((dz) => {
        const floors = cells[(z + dz) * grid.width + x + dx];
        return floors && Math.abs(floors.at(-1) / 100 - point.y) <= 0.18;
      }),
    );
  });
  if (siteSurvey) {
    const sites = callouts.filter(({en}) => /^[ABC] Site$/.test(en)).sort((a,b) => a.en.localeCompare(b.en));
    if (sites.length >= 2) {
      const selected = sites.map(({en,x,y,z}) => {
        const dx=x/100, dz=y/100, dy=z/100;
        const distance = (p) => Math.hypot(p.x-dx,p.z-dz);
        const cost = (p) => distance(p) + Math.abs(p.y-dy)*.45;
        const points = candidates.filter(p=>distance(p)<=10);
        const point = points.reduce((best,p)=>!best || cost(p)<cost(best)?p:best,undefined);
        return point && {...point,site:en,anchorDistance:distance(point)};
      });
      if (selected.every(Boolean) && Math.hypot(selected[1].x-selected[0].x,selected[1].z-selected[0].z)>5) return selected;
    }
    throw Error(`No testable bomb-site placement found on ${map.id}`);
  }
  const first = roomy[0] ?? candidates[0];
  const wellSeparated = (p) => Math.hypot(p.x - first.x, p.z - first.z) > 5;
  const second = roomy.find(wellSeparated) ?? candidates.find(wellSeparated);
  assert(first && second);
  return [first, second];
}
function draft() {
  return evaluate(
    "JSON.parse(localStorage.getItem('tactical-lab-recovery') || 'null')",
  );
}
async function screen({ u, v }) {
  return evaluate(`(() => {
    const content=document.querySelector('.board-canvas .konvajs-content');
    const stage=window.Konva.stages.find((item) => item.content===content);
    const map=stage.findOne('.map');
    const rect=content.getBoundingClientRect();
    const point=map.getAbsoluteTransform().point({x:${u * 1000},y:${v * 1000}});
    return {x:rect.x+point.x*rect.width/stage.width(),y:rect.y+point.y*rect.height/stage.height()};
  })()`);
}
async function enterPov() {
  await evaluate(
    "document.querySelector('.view-tabs button:nth-child(2)').click()",
  );
  await until(
    () =>
      evaluate(
        "!!document.querySelector('.pov-frame canvas') && !document.querySelector('.pov-viewport .loading')",
      ),
    "rendering POV",
    90000,
  );
  await evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
  return JSON.parse(await evaluate(
    "JSON.stringify(document.querySelector('.pov-frame canvas').getBoundingClientRect())",
  ));
}
function capturePov({ x, y, width, height }) {
  return send(
    "Page.captureScreenshot",
    { format: "png", clip: { x, y, width, height, scale: 1 }, fromSurface: true, optimizeForSpeed: true },
    60000,
  );
}
async function leavePov() {
  await evaluate("document.querySelector('.view-tabs button:first-child').click()");
  await until(
    () => evaluate("!!document.querySelector('.board-canvas .konvajs-content')"),
    "returning from POV",
  );
  await evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
}
async function verifyLabels(map, language, flipped) {
  const references = map.callouts ?? ascentCallouts;
  const originals = authoredLabels[map.id];
  assert(originals && references.length === Object.keys(originals).length, map.id);
  const expected = references.map((row) => {
    const [x, z] = originals[row.en];
    const u = z / 100 * map.xMultiplier + map.xOffset;
    const v = x / 100 * map.zMultiplier + map.zOffset;
    const turns = (map.clockwiseTurns + (flipped ? 2 : 0)) % 4;
    const [screenU, screenV] = [[u,v],[1-v,u],[1-u,1-v],[v,1-u]][turns];
    return { name: row[language], u: screenU, v: screenV };
  });
  await until(async () => {
    const labels = await evaluate(`window.Konva?.stages.flatMap(stage => stage.find('.map-callout').map(node => ({
      name: node.text().replace(/\\n/g,' '), u: (node.x()+node.width()/2)/1000,
      v: (node.y()+8*node.text().split('\\n').length*node.width()/152)/1000,
    })))`);
    return labels?.length === expected.length && labels.every((seen,i) =>
      seen.name === expected[i].name && Math.hypot(seen.u-expected[i].u,seen.v-expected[i].v) < 1e-8);
  }, `${map.id} ${language} ${flipped ? "defense" : "attack"} authored labels`);
  return expected.length;
}
function setBoardLanguageAndSide(language, side) {
  return evaluate(`(() => {
    const menu = [...document.querySelectorAll('select')].find(node =>
      [...node.options].some(({value})=>value==='zh-TW'));
    menu.value = ${JSON.stringify(language)};
    menu.dispatchEvent(new Event('change',{ bubbles: true }));
    document.querySelector('.team-switch button:nth-child(${side})').click();
  })()`);
}

try {
  const origin = offline ? "http://localhost" : (productionOrigin ?? `http://127.0.0.1:${port}`);
  const dist = resolve(root, "dist");
  const contentTypes = {
    html: "text/html", js: "text/javascript", css: "text/css",
    json: "application/json", gltf: "model/gltf+json", glb: "model/gltf-binary",
    png: "image/png", jpg: "image/jpeg", webp: "image/webp", wasm: "application/wasm",
  };
  const offlineRequest = async ({ requestId, request }) => {
    const url = new URL(request.url);
    const file = resolve(dist, "." + (decodeURIComponent(url.pathname) === "/" ? "/index.html" : decodeURIComponent(url.pathname)));
    const body = url.origin === origin && file.startsWith(dist + sep)
      ? await readFile(file).catch(() => null)
      : null;
    await send("Fetch.fulfillRequest", {
      requestId,
      responseCode: body ? 200 : 404,
      responseHeaders: [{
        name: "Content-Type",
        value: contentTypes[file.split(".").at(-1)] ?? "application/octet-stream",
      }],
      body: body?.toString("base64"),
    }, 90000);
  };
  const onMessage = (message) => {
    const handle = messages.get(message.id);
    if (handle) {
      clearTimeout(handle.timer);
      messages.delete(message.id);
      if (message.error) handle.reject(new Error(message.error.message));
      else handle.resolve(message.result);
    } else if (message.method === "Fetch.requestPaused") {
      void offlineRequest(message.params).catch((error) => deviceError.push(error.message));
    } else if (message.method === "Network.responseReceived") {
      const response = message.params.response;
      if (response.url.startsWith(origin + "/map-materials/") && response.status < 400)
        materialRequests.add(response.url);
      if (response.status >= 400 && ["/maps/", "/map-materials/"].some((path) => response.url.startsWith(origin + path)))
        requestErrors.push(response.url);
    } else if (message.method === "Runtime.exceptionThrown") {
      deviceError.push(
        message.params.exceptionDetails.exception?.description ??
          message.params.exceptionDetails.text,
      );
    } else if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      const description = message.params.args.map((argument) => argument.value ?? argument.description ?? "").join(" ");
      if (/Shader Error|VALIDATE_STATUS|WebGLProgram.*(Error|error)|GL_INVALID_OPERATION/.test(description))
        deviceError.push(description);
    }
  };
  if (offline) {
    let incoming = "";
    chrome.stdio[4].setEncoding("utf8").on("data", (data) => {
      incoming += data;
      const messages = incoming.split("\0");
      incoming = messages.pop();
      for (const message of messages) onMessage(JSON.parse(message));
    });
    socket = {
      send: (data) => {
        chrome.stdio[3].write(data);
        chrome.stdio[3].write("\0");
      },
      close: () => chrome.stdio[3].end(),
    };
    const { targetInfos } = await send("Target.getTargets");
    ({ sessionId: cdpSession } = await send("Target.attachToTarget", {
      targetId: targetInfos.find(({ type }) => type === "page").targetId,
      flatten: true,
    }));
    await send("Fetch.enable", { patterns: [{ urlPattern: "http://localhost/*" }] });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `
      (() => {
        let asset;
        const originalFetch = window.fetch;
        window.loadProbeAsset = (path, chunk) => {
          if (!asset || asset.path !== path) asset = { path, chunks: [] };
          asset.chunks.push(Uint8Array.fromBase64(chunk));
        };
        window.fetch = (input, ...options) => {
          const url = new URL(input instanceof Request ? input.url : input, location.href);
          if (asset?.path !== url.pathname) return originalFetch(input, ...options);
          const body = new Blob(asset.chunks);
          asset = undefined;
          return Promise.resolve(new Response(body, { headers: { 'Content-Length': body.size } }));
        };
      })();
    ` });
  } else {
    await until(async () => (await fetch(origin + "/api/health")).ok, "QA server");
    const pages = await until(async () => {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      return response.ok ? await response.json() : null;
    }, "isolated Chrome");
    socket = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      socket.addEventListener("open", done, { once: true });
      socket.addEventListener("error", fail, { once: true });
    });
    socket.addEventListener("message", (event) => onMessage(JSON.parse(event.data)));
  }
  await Promise.all([
    send("Runtime.enable"),
    send("Page.enable"),
    send("Network.enable"),
  ]);
  if (appearanceAudit) {
    await send("Page.addScriptToEvaluateOnNewDocument", { source:
      `localStorage.setItem('stratlab-callouts','true'); localStorage.setItem('stratlab-language','en');` });
  }
  await send("Page.navigate", { url: origin });
  await until(
    () =>
      evaluate("document.querySelector('.map-picker select')?.options.length"),
    "map picker",
  );
  for (const map of maps.filter(
    (m) => !requested.length || requested.includes(m.id),
  )) {
    requestErrors.length = 0;
    materialRequests.clear();
    deviceError.length = 0;
    await evaluate(
      `(() => {const picker=document.querySelector('.map-picker select');picker.value=${JSON.stringify(map.id)};picker.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('.map-picker select')?.value===${JSON.stringify(map.id)} && !!document.querySelector('.board-canvas .konvajs-content')`,
        ),
      "map selected",
    );
    let checkedLabels = 0;
    if (appearanceAudit) {
      checkedLabels = await verifyLabels(map,"en",false);
      if (localizationAudit) {
        await setBoardLanguageAndSide("zh-TW",2);
        await verifyLabels(map,"zh-TW",true);
        await setBoardLanguageAndSide("en",1);
        await verifyLabels(map,"en",false);
      }
    }
    const sourceGrid = JSON.parse(
      await readFile(
        map.id === "ascent"
          ? resolve(root, "src/ascent-surfaces.json")
          : resolve(currentBuild ? resolve(root, "public/maps") : staged, map.id, "placement.json"),
      ),
    );
    const grid = applyFloorCorrections?.(map.id, sourceGrid) ?? sourceGrid;
    if (offline && map.id !== "ascent") {
      const path = `/maps/${map.id}/scene.glb`;
      const file = resolve(dist, "." + path);
      if ((await stat(file)).size > 60 * 1024 * 1024) {
        const geometry = await readFile(file);
        for (let i = 0; i < geometry.length; i += 8 * 1024 * 1024) {
          const chunk = geometry.subarray(i, i + 8 * 1024 * 1024).toString("base64");
          await evaluate(`window.loadProbeAsset(${JSON.stringify(path)},${JSON.stringify(chunk)})`);
        }
      }
    }
    const callouts = siteSurvey && (map.callouts ?? ascentCallouts);
    let [first, second, third] = stablePoints(grid, map, callouts);
    let route;
    if (routeTag) {
      route=JSON.parse(await readFile(resolve(folder,"routes",map.id+".json"),"utf8")).find(r=>r.tag===routeTag);
      assert(route && route.gap <= 5, "No valid route to site");
      const [x,y,z]=route.track[0];
      if(Math.hypot(x-first.x,z-first.z)<4)first=second;
      second={x,y,z,u:z*map.xMultiplier+map.xOffset,v:x*map.zMultiplier+map.zOffset};
    }
    await evaluate("document.querySelector('.place-agent').click()");
    await click(await screen(first));
    const inserted = await until(async () => {
      const b = await draft();
      return (
        b?.mapId === map.id &&
        b.objects.some((o) => o.kind === "agent") &&
        b.objects.find((o) => o.kind === "agent")
      );
    }, "agent placement");
    assert(Math.abs(inserted.surfaceY - first.y) < 0.25, [
      map.id,
      inserted.surfaceY,
      first,
    ]);
    if (siteSurvey) {
      const frame = await capturePov(await enterPov());
      await writeFile(resolve(qa, `${map.id}-site-a.png`), Buffer.from(frame.data, "base64"));
      await leavePov();
    }
    await evaluate("document.activeElement?.blur()");
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "v",
      code: "KeyV",
      windowsVirtualKeyCode: 86,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "v",
      code: "KeyV",
      windowsVirtualKeyCode: 86,
    });
    await drag(await screen(inserted), await screen(second));
    const moved = await until(async () => {
      const b = await draft();
      const o = b?.objects.find((o) => o.id === inserted.id);
      return o && Math.hypot(o.u - second.u, o.v - second.v) < 0.012 && o;
    }, "agent drag");
    assert(Math.abs(moved.surfaceY - second.y) < 0.25, [
      map.id,
      moved.surfaceY,
      second,
    ]);
    const voidPoint = [
      { u: 0.025, v: 0.025 },
      { u: 0.975, v: 0.025 },
      { u: 0.025, v: 0.975 },
      { u: 0.975, v: 0.975 },
    ].find((p) => {
      const x = (p.v - map.zOffset) / map.zMultiplier;
      const z = (p.u - map.xOffset) / map.xMultiplier;
      const key =
        Math.floor((z - grid.z0) / grid.step) * grid.width +
        Math.floor((x - grid.x0) / grid.step);
      return [0, 1, grid.width, grid.width + 1].every(
        (delta) => !grid.cells[key + delta],
      );
    });
    assert(voidPoint, "No empty corner for the invalid drag test");
    await drag(await screen(moved), await screen(voidPoint));
    await delay(300);
    const afterRejectedMove = (await draft()).objects.find(
      (o) => o.id === moved.id,
    );
    assert.equal(afterRejectedMove.u, moved.u);
    assert.equal(afterRejectedMove.v, moved.v);
    const start = Date.now();
    const viewport = await enterPov();
    const { x, y, width, height } = viewport;
    assert(Math.abs(width / height - 16 / 9) < 0.03, [map.id, width, height]);
    const povMs = Date.now() - start;
    let cameraProof;
    if (meshAudit) {
      cameraProof = await evaluate("window.__stratlabCamera()");
      const heading = moved.heading * Math.PI / 180;
      const [dx, dy, dz] = cameraProof.direction;
      assert(Math.hypot(dx-Math.cos(heading),dy,dz-Math.sin(heading)) < .0001, cameraProof);
      assert(Math.abs(cameraProof.eye[1] - moved.surfaceY - moved.eyeHeight) < .01, cameraProof);
      assert(Math.hypot(cameraProof.eye[0] - second.x, cameraProof.eye[2] - second.z) < .5, cameraProof);
      const horizontalFov = 2 * Math.atan(Math.tan(cameraProof.fov * Math.PI / 360) * cameraProof.aspect) * 180 / Math.PI;
      assert(Math.abs(horizontalFov - 103) < .01, cameraProof);
    }
    const shot = () => capturePov(viewport);
    const beforeTurn = movementAudit ? undefined : await shot();
    if (route) {
      const {walkRoute}=await import("./web-route-runner.mjs");
      await walkRoute({map,route,viewport,turnInPov,evaluate,send,delay,until,leavePov,capturePov,draft,agent:moved,folder});
    } else if (movementAudit) await moveInPov(viewport, moved);
    else if (currentBuild) await turnInPov(viewport);
    else await drag(
        { x: x + width * 0.48, y: y + height * 0.5 },
        { x: x + width * 0.73, y: y + height * 0.74 },
      );
    await delay(700);
    const afterTurn = movementAudit ? undefined : await shot();
    if (currentBuild && !movementAudit) await evaluate("document.exitPointerLock()");
    let verifiedFloor;
    if (process.env.STRATLAB_MATERIAL_PROBE === "1") {
      const probe = await evaluate("window.__stratlabSurfaceProbe()");
      await writeFile(resolve(qa, map.id + "-materials.json"), JSON.stringify(probe, null, 2));
      assert(Math.hypot(probe.eye[0] - second.x, probe.eye[2] - second.z) < 0.5, probe.eye);
      assert(Math.abs(probe.eye[1] - moved.surfaceY - moved.eyeHeight) < 0.01, probe.eye);
      verifiedFloor = probe.down.find((hit) =>
        Math.abs(hit.point[1] - moved.surfaceY) <= 0.18 &&
        !/^(M_SuperGrid_|Callout_Volume_Material|Alt5_P_W_Inst|Rook_HeadHeightRef_MAT)/i.test(hit.name));
      assert(verifiedFloor, { map: map.id, surfaceY: moved.surfaceY, visibleSurfaces: probe.down });
      if (process.env.STRATLAB_FLOOR_POINT) {
        const point = JSON.parse(process.env.STRATLAB_FLOOR_POINT);
        assert(Array.isArray(point) && point.length === 3 && point.every(Number.isFinite));
        const check = await evaluate(`window.__stratlabSurfaceProbe(${JSON.stringify(point)})`);
        console.log("FLOOR_POINT", JSON.stringify({ map: map.id, ...check, view: undefined }));
        if (process.env.STRATLAB_EXPECTED_FLOOR !== undefined) {
          const height = Number(process.env.STRATLAB_EXPECTED_FLOOR);
          assert(Number.isFinite(height));
          const firstGround = check.down.find((hit) =>
            !/^(Plant_|Grass_|Foliage_)/i.test(hit.name));
          assert(firstGround && Math.abs(firstGround.point[1] - height) <= 0.18, check.down);
        }
      }
      if (process.env.STRATLAB_FRACTURE_REGION === "1" && map.id === "fracture") {
        const ix = Math.round((124 - grid.x0) / grid.step);
        const iz = Math.round((-36 - grid.z0) / grid.step);
        const samples = [];
        for (let z = iz - 8; z <= iz + 8; z++) {
          for (let x = ix - 8; x <= ix + 8; x++) {
            const levels = grid.cells[z * grid.width + x];
            if (levels) samples.push([grid.x0 + x * grid.step, grid.z0 + z * grid.step, levels]);
          }
        }
        const missing = [];
        for (let i = 0; i < samples.length; i += 12) {
          const slice = samples.slice(i, i + 12);
          const results = await evaluate(`window.__stratlabFloorHeights(${JSON.stringify(slice)})`);
          for (const [j, heights] of results.entries()) {
            if (heights.length) missing.push({ x: slice[j][0], z: slice[j][1], heights });
          }
        }
        const rawFloor = await evaluate("window.__stratlabRawFloor");
        await writeFile(resolve(qa, "fracture-region.json"), JSON.stringify({
          revision: map.revision, testedCells: samples.length, rawFloor, missing,
        }, null, 2));
        console.log("FRACTURE_REGION", samples.length, missing.length, JSON.stringify(rawFloor));
      }
    }
    if (beforeTurn && afterTurn) assert.notEqual(
      beforeTurn.data,
      afterTurn.data,
      "Turning the POV did not update the pixels",
    );
    if (beforeTurn && afterTurn && !floorSweep && !lowerFloorSweep && !Object.keys(heightReplay).length && !Object.keys(clearanceReplay).length && !Object.keys(referenceShots).length) {
      const kind = siteSurvey ? "-site" : "";
      await Promise.all([
        writeFile(resolve(qa, map.id + kind + "-pov.png"), Buffer.from(beforeTurn.data, "base64")),
        writeFile(resolve(qa, map.id + kind + "-ground.png"), Buffer.from(afterTurn.data, "base64")),
      ]);
    }
    assert(!deviceError.length && !requestErrors.length, {
      deviceError,
      requestErrors,
    });
    if (appearanceAudit && effectMaps.has(map.id)) assert(materialRequests.size > 0, `${map.id} did not load authored effect masks`);
    const meshProof = meshAudit && await evaluate("window.__stratlabMeshAudit");
    const replayPoints = heightReplay[map.id];
    if (replayPoints?.length) {
      const replay = [];
      for (let i=0; i<replayPoints.length; i+=16) {
        const slice = replayPoints.slice(i,i+16);
        replay.push(...await evaluate(`window.__stratlabHeightDetails(${JSON.stringify(slice)})`));
      }
      const replayTag = process.env.STRATLAB_HEIGHT_REPLAY_TAG;
      assert(!replayTag || ["full", "gap"].includes(replayTag), replayTag);
      const suffix = replayTag ? `${replayTag}-height-replay` : "height-replay";
      await writeFile(resolve(qa, `${map.id}-${suffix}.json`), JSON.stringify(replay, null, 2));
    }
    const avatarPoints = clearanceReplay[map.id];
    if (avatarPoints?.length) {
      const result = [];
      for (let i = 0; i < avatarPoints.length; i += 16) {
        const batch = avatarPoints.slice(i,i+16);
        result.push(...await evaluate(`window.__stratlabAvatarClearance(${JSON.stringify(batch)})`));
      }
      await writeFile(resolve(qa, `${map.id}-avatar-clearance-replay.json`), JSON.stringify(result,null,2));
    }
    if (floorSweep || lowerFloorSweep) {
      const counts = { center:0, edge:0, unsupported:0 };
      const cells = Object.entries(grid.cells);
      const levels = lowerFloorSweep
        ? cells.flatMap(([id, values]) => values.slice(0,-1).map(value => [id, [value]]))
        : cells;
      const misses = [];
      for (let i=0; i<levels.length; i+=512) {
        const samples = levels.slice(i,i+512).map(([id, heights])=>{
          const key=Number(id);
          return [grid.x0+(key%grid.width)*grid.step, grid.z0+Math.floor(key/grid.width)*grid.step, heights];
        });
        const results = await evaluate(`window.__stratlabFloorSweep(${JSON.stringify(samples)})`);
        assert.equal(results.length,samples.length);
        for (const [j, result] of results.entries()) {
          assert(Object.hasOwn(counts,result),result);
          counts[result]++;
          if (result === "unsupported") misses.push(samples[j]);
        }
        if (i>0 && i%20480===0) console.log("FLOOR_SWEEP_PROGRESS", map.id, i, levels.length, counts.unsupported);
      }
      const suffix = (applyFloorCorrections ? "corrected-" : "") +
        (lowerFloorSweep ? "lower-floor-sweep" : "floor-sweep");
      await writeFile(resolve(qa, `${map.id}-${suffix}.json`), JSON.stringify({map:map.id, revision:map.revision, counts, misses},null,2));
      console.log("FLOOR_SWEEP_PASS", map.id, JSON.stringify(counts));
    }
    let browserHeightSamples;
    if (meshAudit) {
      assert(meshProof && meshProof.mapId === map.id && meshProof.compared > 100, meshProof);
      assert(meshProof.missing === 0 && meshProof.unexpected === 0, meshProof);
      if (effectMaps.has(map.id)) assert(meshProof.appearance?.effects > 0, meshProof);
      const cells = Object.entries(grid.cells);
      const stride = cells.length / 500;
      const samples = Array.from({length: 500}, (_, i) => {
        const [raw, floors] = cells[Math.floor((i+.43)*stride)];
        const key = Number(raw);
        return [grid.x0+(key%grid.width)*grid.step, grid.z0+Math.floor(key/grid.width)*grid.step, [floors.at(-1)]];
      });
      const mismatches = [];
      for (let i=0; i<samples.length; i+=16) {
        const group=samples.slice(i,i+16);
        const missing=await evaluate(`window.__stratlabFloorHeights(${JSON.stringify(group)})`);
        for (const [j, heights] of missing.entries()) {
          if (heights.length) mismatches.push({x:group[j][0],z:group[j][1],height:heights[0]/100});
        }
      }
      browserHeightSamples = {points:samples.length, mismatches:mismatches.length, examples:mismatches.slice(0,20)};
    }
    if (third) {
      await leavePov();
      await drag(await screen(moved), await screen(third));
      const atThird = await until(async () => {
        const agent = (await draft())?.objects.find((o) => o.id === moved.id);
        return agent && Math.hypot(agent.u - third.u, agent.v - third.v) < 0.012 && agent;
      }, "C-site agent drag");
      assert(Math.abs(atThird.surfaceY - third.y) < 0.25, { map: map.id, third, actual: atThird.surfaceY });
      const frame = await capturePov(await enterPov());
      await writeFile(resolve(qa, `${map.id}-site-c.png`), Buffer.from(frame.data, "base64"));
    }
    for (const [index, pose] of (referenceShots[map.id] ?? []).entries()) {
      await evaluate(`window.__stratlabReferenceCamera(${JSON.stringify(pose)})`);
      const frame = await capturePov(viewport);
      await writeFile(resolve(qa,`private-reference-${map.id}-${index}.png`),Buffer.from(frame.data,"base64"));
    }
    report.push({
      map: map.id,
      revision: map.revision,
      rejectedVoidDrag: true,
      povTurned: true,
      ...(route ? {roundTrip:route.tag} : movementAudit ? { pointerLockMovementAndBoardSync: true } : {}),
      placedSurface: inserted.surfaceY,
      draggedSurface: moved.surfaceY,
      draggedPosition: { x: second.x, z: second.z },
      ...(verifiedFloor ? { verifiedFloor: verifiedFloor.name } : {}),
      ...(productionOrigin ? { productionBrowserPassed: true } : {}),
      ...(appearanceAudit ? { checkedLabels, loadedEffectMasks: materialRequests.size } : {}),
      ...(appearanceAudit && localizationAudit ? { checkedTraditionalChineseDefenderLabels: checkedLabels } : {}),
      ...(siteSurvey ? { placedSite:first.site, draggedSite:second.site, placedAnchorDistance:first.anchorDistance, draggedAnchorDistance:second.anchorDistance } : {}),
      ...(third ? { thirdSite:third.site, thirdAnchorDistance:third.anchorDistance } : {}),
      ...(meshProof ? { meshProof } : {}),
      ...(browserHeightSamples ? { browserHeightSamples, cameraProof } : {}),
      povMs,
      webglViewport: [width, height],
    });
    console.log("BROWSER_PASS", JSON.stringify(report.at(-1)));
  }
} finally {
  socket?.close();
  chrome.kill();
  server?.kill();
  const reportPath = resolve(qa, reportName);
  const previous = await readFile(reportPath, "utf-8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return "[]";
  });
  const byMap = new Map(JSON.parse(previous).map((entry) => [entry.map, entry]));
  for (const entry of report) {
    const earlier = byMap.get(entry.map);
    byMap.set(entry.map, earlier?.revision === entry.revision ? { ...earlier, ...entry } : entry);
  }
  await writeFile(
    reportPath,
    JSON.stringify([...byMap.values()], null, 2),
  );
  try {
    if (resolve(profile).startsWith(profileBase + sep + "stratlab-chrome-"))
      await rm(profile, { recursive: true, force: true, maxRetries: 2 });
  } catch {}
}
