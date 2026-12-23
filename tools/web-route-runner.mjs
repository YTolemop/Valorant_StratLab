import fs from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

// Read only the rendered minimap. No taps into the controller or writes to game state.
function steer({ map, track, height, lookAhead }) {
  const hud = document.querySelector(".pov-minimap"),
    arrow = hud.querySelector("path");
  const rot =
    (hud.querySelector("image").transform.baseVal[0].angle * Math.PI) / 180;
  const c = Math.cos(rot),
    s = Math.sin(rot);
  const sample = () => {
    const m = arrow.transform.baseVal[0].matrix;
    const dx = m.e / 1000 - 0.5,
      dy = m.f / 1000 - 0.5;
    const a = (arrow.transform.baseVal[1].angle * Math.PI) / 180 - rot;
    return [
      (dy * c - dx * s + 0.5 - map.zOffset) / map.zMultiplier,
      Number(hud.dataset.eyeY) - height,
      (dx * c + dy * s + 0.5 - map.xOffset) / map.xMultiplier,
      Math.atan2(Math.cos(a) / map.xMultiplier, Math.sin(a) / map.zMultiplier),
    ];
  };
  let i = 0,
    best = 0,
    last = null,
    turnAt = 0,
    heading = sample()[3];
  const startWalk = (e) => {
    if (e.code !== "KeyW") return;
    last = performance.now();
    window.removeEventListener("keydown", startWalk, true);
  };
  window.addEventListener("keydown", startWalk, true);
  const log = (window.walkLog = { rows: [], reason: null });
  const loop = () => {
    if (log.reason) return;
    const now = performance.now();
    const [x, y, z, h] = sample();
    const dist = ([a, b, d]) => Math.hypot(a - x, d - z, (b - y) * 0.65);
    for (let k = Math.max(0, i - 3); k < Math.min(track.length, i + 18); k++)
      if (dist(track[k]) < dist(track[i])) i = k;
    // Screenshots may take seconds under load. Do not count that as
    // time spent walking or trigger obstacle recovery before the first step.

    if (i > best && last !== null) {
      last = now;
      best = i;
    }
    const gap = dist(track[i]);
    log.rows.push([i, x, y, z, h, now]);
    if (!document.pointerLockElement) log.reason = "lost-lock";
    else if (gap > 3) log.reason = "off-track";
    else if (
      i >= track.length - 7 &&
      dist(track.at(-1)) < 0.72 &&
      Math.abs(y - track.at(-1)[1]) < 0.45
    )
      log.reason = "arrived";
    else if (last !== null && now - last > 18000) log.reason = "stalled";
    if (log.reason) {
      window.removeEventListener("keydown", startWalk, true);
      document.dispatchEvent(
        new KeyboardEvent("keyup", { key: "w", code: "KeyW", bubbles: true }),
      );
      return;
    }
    // A corner can trap a forward-only walker against a wall. Try both
    // sides briefly, then steer back to the original path using HUD feedback.
    const idle = last === null ? 0 : now - last;
    const aim = idle > 1200 ? Math.max(0.65, gap + 0.25) : lookAhead;
    let j = i;
    while (
      j < track.length - 1 &&
      j < i + 12 &&
      Math.hypot(track[j][0] - x, track[j][2] - z) < aim
    )
      j++;
    // Keep a forward target even after drifting sideways beyond the aim radius.
    const [tx, , tz] = track[Math.min(track.length - 1, Math.max(i + 1, j))];
    const phase = Math.floor((idle - 2200) / 1200);
    const offset = phase >= 0 && (idle - 2200) % 1200 < 350
      ? [1.35, -1.35, 2, -2][phase % 4] : 0;
    const delta = Math.atan2(tz - z, tx - x) + offset - heading;
    const mx = Math.round(Math.atan2(Math.sin(delta), Math.cos(delta)) / 0.004);
    if (mx && now - turnAt > 75) {
      document.dispatchEvent(
        new MouseEvent("mousemove", {
          movementX: mx,
          movementY: 0,
          buttons: 0,
        }),
      );
      heading += mx * 0.004;
      turnAt = now;
    }
    requestAnimationFrame(loop);
  };
  loop();
}
export async function walkRoute(ctx) {
  const {
    map,
    route,
    viewport,
    turnInPov,
    evaluate,
    send,
    delay,
    until,
    leavePov,
    capturePov,
    draft,
    agent,
    folder,
  } = ctx;
  const base = resolve(folder, map.id + "-" + route.tag);
  const screenshot = async (name) =>
    fs.writeFileSync(
      base + "-" + name + ".png",
      Buffer.from((await capturePov(viewport)).data, "base64"),
    );
  const press = (type, key, code, windowsVirtualKeyCode) =>
    send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode });
  const record = {
    map: map.id,
    tag: route.tag,
    from: route.from,
    to: route.to,
    gap: route.gap,
    legs: [],
  };
  const save = () => fs.writeFileSync(base + ".json", JSON.stringify(record));
  await turnInPov(viewport);
  for (const reverse of [false, true]) {
    const track = reverse ? [...route.track].reverse() : route.track;
    await evaluate(
      "(" +
        steer.toString() +
        ")(" +
        JSON.stringify({
          track,
          height: agent.eyeHeight,
          map: {
            xMultiplier: map.xMultiplier,
            zMultiplier: map.zMultiplier,
            xOffset: map.xOffset,
            zOffset: map.zOffset,
          },
          lookAhead: Number(
            process.env.STRATLAB_LOOKAHEAD || route.lookAhead || 2.65,
          ),
        }) +
        ")",
    );
    await delay(550);
    await screenshot(reverse ? "return" : "start");
    await press("keyDown", "Shift", "ShiftLeft", 16);
    await press("keyDown", "w", "KeyW", 87);
    const deadline = Date.now() + Math.max(150000, track.length * 950);
    let status,
      midway = false;
    try {
      do {
        await delay(1600);
        status = await evaluate(
          "({reason:walkLog.reason,last:walkLog.rows.at(-1)})",
        );
        if (!midway && !status.reason && status.last[0] >= track.length / 2) {
          midway = true;
          await screenshot(reverse ? "back-mid" : "out-mid");
        }
        console.log(
          route.tag,
          reverse ? "back" : "out",
          status.reason,
          status.last.slice(0, 4),
          track.length,
        );
      } while (!status.reason && Date.now() < deadline);
    } finally {
      await press("keyUp", "w", "KeyW", 87);
      await press("keyUp", "Shift", "ShiftLeft", 16);
    }
    await delay(750);
    const result = await evaluate("walkLog");
    record.legs.push(result);
    save();
    await screenshot(reverse ? "finish" : "site");
    if (result.reason !== "arrived") break;
  }
  await press("keyDown", "Escape", "Escape", 27);
  await press("keyUp", "Escape", "Escape", 27);
  await until(
    () => evaluate("!document.pointerLockElement"),
    "pointer release",
  );
  await leavePov();
  await delay(850);
  const obj = (await draft()).objects.find((o) => o.id === agent.id);
  const [x, y, z] = route.track[0];
  const boardX = (obj.v - map.zOffset) / map.zMultiplier,
    boardZ = (obj.u - map.xOffset) / map.xMultiplier;
  record.board = {
    x: boardX,
    y: obj.surfaceY,
    z: boardZ,
    heading: obj.heading,
    returnDistance: Math.hypot(boardX - x, boardZ - z),
  };
  save();
  assert(
    record.legs.length === 2 &&
      record.legs.every((l) => l.reason === "arrived"),
    record.legs.at(-1).reason,
  );
  assert(
    record.board.returnDistance < 1.7 && Math.abs(y - obj.surfaceY) < 0.5,
    "wrong return floor or position",
  );
}
