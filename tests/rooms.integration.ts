import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readdir, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDemo, makeAbility, toMap } from "../src/domain.ts";
const port = 8781,
  base = `http://127.0.0.1:${port}`;
const roomDirectory = await mkdtemp(path.join(tmpdir(), "stratlab-rooms-"));
let child!: ReturnType<typeof spawn>;
async function start() {
  child = spawn(
    process.execPath,
    ["--import", "tsx", "server/index.ts", "--prod"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        TACTICAL_ROOM_DIR: roomDirectory,
      },
      stdio: "pipe",
    },
  );
  for (let n = 0; n < 100; n++) {
    try {
      if ((await fetch(base + "/api/health")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("server startup timed out");
}
type Client = {
  ws: WebSocket;
  messages: any[];
  wait: (test: (m: any) => boolean) => Promise<any>;
};
async function connect(code: string): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/collab?room=${code}`),
    messages: any[] = [];
  ws.on("message", (m) => messages.push(JSON.parse(m.toString())));
  const wait = async (test: (m: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const m = messages.find(test);
      if (m) return m;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw Error("message timeout");
  };
  await wait((m) => m.type === "snapshot");
  return { ws, messages, wait };
}
const sockets: WebSocket[] = [];
try {
  const b = createDemo();
  await writeFile(
    path.join(roomDirectory, "1A0000.json"),
    JSON.stringify({ board: b, revision: 4 }),
  );
  await start();
  const legacy = await connect("703936");
  sockets.push(legacy.ws);
  assert.equal(legacy.messages[0].revision, 4);
  assert.deepEqual(legacy.messages[0].board, b);
  const create = async () => {
    const r = await fetch(base + "/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
    });
    assert.equal(r.status, 200);
    return (await r.json()).code;
  };
  const code = await create(),
    other = await create();
  assert.match(code, /^\d{6}$/);
  assert.match(other, /^\d{6}$/);
  assert.notEqual(code, other);
  const a = await connect(code),
    c = await connect(code),
    d = await connect(other);
  sockets.push(a.ws, c.ws, d.ws);
  const send = (cl: Client, commands: unknown[]) =>
    cl.ws.send(
      JSON.stringify({ type: "commands", opId: crypto.randomUUID(), commands }),
    );
  send(a, [
    { type: "patch", id: b.objects[0].id, fields: { label: "共同編輯驗證" } },
  ]);
  send(c, [{ type: "patch", id: b.objects[1].id, fields: { heading: 90 } }]);
  const snap = await a.wait((m) => m.revision === 2);
  assert.equal(snap.board.objects[0].label, "共同編輯驗證");
  assert.equal(snap.board.objects[1].heading, 90);
  assert.equal(d.messages.at(-1).revision, 0);
  send(a, [
    { type: "add", object: { ...b.objects[0], id: "duplicate-agent" } },
  ]);
  await a.wait((m) => m.type === "error" && m.message.includes("不能重複配置"));
  const turret = makeAbility("Killjoy", "Ability2", 0.4, 0.2, "attack");
  const addedSkills = [
    turret,
    makeAbility("Hush", "Ability2", 0.5, 0.5, "attack"),
    makeAbility("Miks", "Heal", 0.6, 0.5, "attack"),
    makeAbility("Astra", "Star", 0.4, 0.5, "attack"),
  ];
  send(
    c,
    addedSkills.map((object) => ({ type: "add", object })),
  );
  const skillSnapshot = await a.wait((m) => m.revision === 3);
  assert.equal(
    skillSnapshot.board.objects.find((o: any) => o.id === turret.id).slot,
    "Ability2",
  );
  send(a, [
    {
      type: "add",
      object: makeAbility("Killjoy", "Ability2", 0.3, 0.3, "attack"),
    },
  ]);
  const rejectedExtra = await a.wait(
    (m) => m.type === "error" && m.message.includes("技能數量已達上限"),
  );
  assert.equal(
    rejectedExtra.board.objects.length,
    skillSnapshot.board.objects.length,
  );
  send(c, [{ type: "patch", id: b.objects[0].id, fields: { u: 99 } }]);
  await c.wait((m) => m.type === "error");
  assert.equal(c.messages.at(-1).board.objects[0].u, b.objects[0].u);
  send(c, [
    {
      type: "patch",
      id: b.objects[0].id,
      fields: { ...toMap(48, -64), surfaceY: null },
    },
  ]);
  const rejectedWall = await c.wait(
    (m) => m.type === "error" && m.message.includes("無法站立"),
  );
  assert.equal(rejectedWall.board.objects[0].u, b.objects[0].u);
  assert.equal(rejectedWall.board.objects[0].v, b.objects[0].v);
  const re = await connect(code);
  sockets.push(re.ws);
  assert.equal(re.messages[0].revision, 3);
  assert.equal(re.messages[0].board.objects[0].label, "共同編輯驗證");
  await new Promise((r) => setTimeout(r, 300));
  for (const ws of sockets) ws.close();
  child.kill();
  await new Promise<void>((r) => child.once("exit", () => r()));
  await start();
  const restored = await connect(code);
  sockets.push(restored.ws);
  assert.equal(restored.messages[0].revision, 3);
  for (const skill of addedSkills) {
    const saved = restored.messages[0].board.objects.find(
      (o: any) => o.id === skill.id,
    );
    assert.deepEqual(saved, skill);
  }
  assert.equal(
    restored.messages[0].board.objects.find((o: any) => o.id === turret.id)
      .agentKey,
    "Killjoy",
  );
  send(restored, [{ type: "clear" }]);
  const cleared = await restored.wait((m) => m.revision === 4);
  assert.deepEqual(cleared.board.objects, []);
  console.log(
    "PASS: concurrent edits, room isolation, invalid command rejection, reconnect and server-restart persistence",
  );
} finally {
  for (const ws of sockets) ws.terminate();
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise<void>((resolve) =>
      child.once("exit", () => resolve()),
    );
    child.kill();
    await exited;
  }
  for (const file of await readdir(roomDirectory))
    await unlink(path.join(roomDirectory, file));
  await rmdir(roomDirectory);
}
