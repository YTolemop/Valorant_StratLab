import * as THREE from "three";
import { headingToYaw } from "../../src/board-coordinates";
import { brushMapMesh, brushPovTerrain } from "../../src/viewer/brush-terrain";
import { advancePovMotion, POV_MOTION, startPovMotion } from "../../src/viewer/pov-controller";
import { spawn, yard } from "./yard";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9d7df);
scene.add(brushMapMesh(yard));
scene.add(new THREE.HemisphereLight(0xf8ffff, 0x5c5348, 2.1));
const daylight = new THREE.DirectionalLight(0xffedcf, 1.8);
daylight.position.set(-5, 12, -3);
scene.add(daylight);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.append(renderer.domElement);

const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 110);
const terrain = brushPovTerrain(yard);
const output = document.querySelector("output")!;
const playButton = document.querySelector<HTMLButtonElement>("#play")!;
const keys = new Set<string>();
const controlKeys = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ShiftLeft", "ControlLeft"]);
let player = startPovMotion(spawn);
let heading = Math.PI / 2;
let pitch = 0;
let overview = true;
let jumpQueued = false;

function releaseInput() {
  keys.clear();
  jumpQueued = false;
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener("resize", resize);
window.addEventListener("blur", releaseInput);
window.addEventListener("keydown", (event) => {
  if (overview || !controlKeys.has(event.code)) return;
  event.preventDefault();
  if (event.code === "Space") {
    if (!event.repeat) jumpQueued = true;
  } else {
    keys.add(event.code);
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
document.addEventListener("pointerlockchange", releaseInput);
document.addEventListener("mousemove", (event) => {
  if (overview || document.pointerLockElement !== renderer.domElement) return;
  heading += event.movementX * 0.002;
  pitch = THREE.MathUtils.clamp(pitch - event.movementY * 0.002, -1.52, 1.52);
});

playButton.addEventListener("click", () => {
  overview = false;
  renderer.domElement.requestPointerLock();
});
document.querySelector("#overview")!.addEventListener("click", () => {
  document.exitPointerLock();
  overview = true;
  releaseInput();
});
document.querySelector("#reset")!.addEventListener("click", () => {
  player = startPovMotion(spawn);
  heading = Math.PI / 2;
  pitch = 0;
});

let previous = performance.now();
let pendingTime = 0;
function frame(now: number) {
  pendingTime += Math.min((now - previous) / 1000, 0.1);
  previous = now;
  while (pendingTime >= POV_MOTION.tick) {
    if (!overview) {
      advancePovMotion(player, {
        forward: Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
        right: Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
        walk: keys.has("ShiftLeft"),
        crouch: keys.has("ControlLeft"),
        jump: jumpQueued,
      }, headingToYaw(THREE.MathUtils.radToDeg(heading)), terrain);
      jumpQueued = false;
    }
    pendingTime -= POV_MOTION.tick;
  }

  const { x, y, z } = player.feet;
  if (overview) {
    camera.position.set(-19, 26, -24);
    camera.lookAt(0, 0, 0);
  } else {
    const eye = y + 1.64 - POV_MOTION.crouchEyeDrop * player.crouch;
    camera.position.set(x, eye, z);
    camera.lookAt(x + Math.cos(heading), eye + Math.tan(pitch), z + Math.sin(heading));
  }
  const position = `X ${x.toFixed(2)} m · 高度 ${y.toFixed(2)} m · Z ${z.toFixed(2)} m`;
  if (output.value !== position) output.value = position;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
