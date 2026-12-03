import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { randomInt } from "node:crypto";
import { mkdir, readdir, readFile, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  BoardSchema,
  CommandSchema,
  applyCommands,
  type Board,
} from "../src/domain.ts";
import { getPlacement, registerPlacement } from "../src/placement.ts";
const root = process.cwd(),
  app = express(),
  server = createServer(app),
  port = Number(process.env.PORT || 8780);
type Room = {
  fileCode: string;
  board: Board;
  revision: number;
  clients: Set<WebSocket>;
};
const rooms = new Map<string, Room>();
const roomDirectory =
  process.env.TACTICAL_ROOM_DIR || path.join(root, "data/rooms");
await mkdir(roomDirectory, { recursive: true });
const numericCode = (n: number) => String(n).padStart(6, "0");
const existingCodes = new Set(
  (await readdir(roomDirectory))
    .sort()
    .filter((name) => /^[0-9A-F]{6}\.json$/.test(name))
    .map((name) => name.slice(0, 6)),
);
const legacyAliases = new Map<string, string>();
for (const code of existingCodes) {
  if (/^\d{6}$/.test(code)) continue;
  let candidate = Number.parseInt(code, 16) % 1_000_000;
  while (
    existingCodes.has(numericCode(candidate)) ||
    legacyAliases.has(numericCode(candidate))
  )
    candidate = (candidate + 1) % 1_000_000;
  legacyAliases.set(numericCode(candidate), code);
}
async function ensurePlacement(mapId: string) {
  if (getPlacement(mapId)) return;
  const file = path.join(root, "public", "maps", mapId, "placement.json");
  registerPlacement(mapId, JSON.parse(await readFile(file, "utf8")));
}
async function room(code: string) {
  if (!/^\d{6}$/.test(code)) throw Error("房號格式錯誤");
  const fileCode = legacyAliases.get(code) ?? code;
  if (rooms.has(fileCode)) return rooms.get(fileCode)!;
  const d = JSON.parse(
    await readFile(path.join(roomDirectory, fileCode + ".json"), "utf8"),
  );
  const board = BoardSchema.parse(d.board);
  await ensurePlacement(board.mapId);
  const loaded = rooms.get(fileCode);
  if (loaded) return loaded;
  const r = {
    fileCode,
    board,
    revision: Number(d.revision) || 0,
    clients: new Set<WebSocket>(),
  };
  rooms.set(fileCode, r);
  return r;
}
// Serialize disk writes so an earlier revision cannot overwrite a later one.
let writes = Promise.resolve();
function persist(r: Room) {
  const data = JSON.stringify({ board: r.board, revision: r.revision });
  writes = writes
    .then(async () => {
      const f = path.join(roomDirectory, r.fileCode + ".json");
      await writeFile(f + ".tmp", data);
      await rename(f + ".tmp", f);
    })
    .catch((e) => {
      console.error("Room persistence failed", e);
      for (const ws of r.clients)
        if (ws.readyState === WebSocket.OPEN)
          ws.send(
            JSON.stringify({
              type: "error",
              message: "共編服務的磁碟儲存失敗，請匯出 JSON 備份",
            }),
          );
    });
}
function broadcast(r: Room, extra = {}) {
  const msg = JSON.stringify({
    type: "snapshot",
    board: r.board,
    revision: r.revision,
    peers: r.clients.size,
    ...extra,
  });
  for (const s of r.clients) if (s.readyState === WebSocket.OPEN) s.send(msg);
}
app.use(express.json({ limit: "1mb" }));
app.post("/api/rooms", async (req, res) => {
  try {
    const board = BoardSchema.parse(req.body);
    await ensurePlacement(board.mapId);
    let code = "";
    do {
      code = numericCode(randomInt(1_000_000));
    } while (
      rooms.has(code) ||
      legacyAliases.has(code) ||
      existsSync(path.join(roomDirectory, code + ".json"))
    );
    const r = {
      fileCode: code,
      board,
      revision: 0,
      clients: new Set<WebSocket>(),
    };
    rooms.set(code, r);
    persist(r);
    res.json({ code });
  } catch {
    res.status(400).json({ error: "戰術資料格式不正確" });
  }
});
app.get("/api/health", (_req, res) => res.json({ ok: true }));
const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on("upgrade", (req, socket, head) => {
  if (new URL(req.url || "/", "http://local").pathname !== "/collab") {
    socket.destroy();
    return;
  }
  if (
    req.headers.origin &&
    new URL(req.headers.origin).host !== req.headers.host
  ) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});
wss.on("connection", async (ws, req) => {
  let alive = true;
  ws.on("pong", () => {
    alive = true;
  });
  const heartbeat = setInterval(() => {
    if (!alive) {
      ws.terminate();
      return;
    }
    alive = false;
    ws.ping();
  }, 30000);
  heartbeat.unref();
  ws.on("close", () => clearInterval(heartbeat));
  let r: Room;
  let code = "";
  try {
    code =
      new URL(req.url || "", "http://local").searchParams
        .get("room")
        ?.toUpperCase() || "";
    r = await room(code);
    if (r.clients.size >= 20) throw Error("房間已滿");
    r.clients.add(ws);
    broadcast(r);
  } catch {
    ws.send(
      JSON.stringify({ type: "error", message: "找不到房間，請確認房號" }),
    );
    ws.close();
    return;
  }
  let windowStart = Date.now(),
    count = 0;
  ws.on("message", (data) => {
    try {
      if (Date.now() - windowStart > 1000) {
        windowStart = Date.now();
        count = 0;
      }
      if (++count > 120) throw Error("操作過於頻繁");
      const m = JSON.parse(data.toString());
      if (
        m.type !== "commands" ||
        !Array.isArray(m.commands) ||
        m.commands.length > 100
      )
        throw Error("無效操作");
      const commands = m.commands.map((c: unknown) => CommandSchema.parse(c));
      r.board = applyCommands(r.board, commands);
      r.revision++;
      persist(r);
      broadcast(r, { opId: m.opId });
    } catch (error) {
      ws.send(
        JSON.stringify({
          type: "error",
          message:
            error instanceof Error &&
            /無法站立|最多只能放置|技能數量已達上限|不能重複配置|超出施放距離|技能長度/.test(
              error.message,
            )
              ? error.message
              : "操作未套用，資料可能已由其他人修改",
          board: r.board,
        }),
      );
    }
  });
  ws.on("close", () => {
    r.clients.delete(ws);
    broadcast(r);
  });
  ws.on("error", () => {});
});
if (process.argv.includes("--prod")) {
  app.use(express.static(path.join(root, "dist")));
  app.use((_req, res) => res.sendFile(path.join(root, "dist/index.html")));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
server.listen(port, process.env.TACTICAL_HOST || "0.0.0.0", () =>
  console.log(`Tactical Lab http://localhost:${port}`),
);
