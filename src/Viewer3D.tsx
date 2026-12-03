import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { batchStaticMap } from "./viewer/batch-map";
import { installSourceMaterials } from "./viewer/source-materials.js";
import { applyMapMaterials } from "./viewer/map-materials";
import { installMapLighting } from "./viewer/map-lighting";
import {
  useOptimizedMapTextures,
  type TextureDelivery,
} from "./viewer/map-textures";
import { surfacesAt, defaultSurface, smokeSurface } from "./viewer/surfaces";
import {
  nativeAgents,
  nativeAbilities,
  nativeModel,
  disposeVisual,
  prepareFx,
  abilityVisual,
  smokeVolume,
} from "./viewer/tactical-assets";
import { ASCENT, mapDefinition } from "./maps";
import { agentGround, agentFloors } from "./placement";
import { useBoard } from "./store";
import { HORIZONTAL_FOV } from "./board-coordinates";
import { useLocale } from "./locale";
import { abilityDefinition } from "./abilities";
import agents from "./agents.json";
import {
  headingToYaw,
  yawToHeading,
  toWorld,
  type Agent,
  type Board,
} from "./domain";
let currentModel: { id: string; promise: Promise<THREE.Group> } | undefined;
// Returning to 2D pauses rendering while retaining GPU assets for the next POV.
let cachedRenderer: THREE.WebGLRenderer | undefined;
let warmedMap: THREE.Group | undefined;
type Progress = [message: string, values?: Record<string, string | number>];
type ViewerEngine = {
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  overlays: THREE.Group;
  model: THREE.Group | null;
  yaw: number;
  pitch: number;
  ready: boolean;
  benchmark: () => void;
  dirty: () => void;
};
function disposeMap(model: THREE.Group) {
  const resources = new Set<{ dispose(): void }>();
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    resources.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material]) {
      resources.add(material);
      for (const value of Object.values(material))
        if (value instanceof THREE.Texture) resources.add(value);
    }
    if ((mesh as THREE.BatchedMesh).isBatchedMesh)
      resources.add(mesh as THREE.BatchedMesh);
    if ((mesh as THREE.InstancedMesh).isInstancedMesh)
      resources.add(mesh as THREE.InstancedMesh);
  });
  for (const resource of resources) resource.dispose();
}

function loadModel(mapId: string, progress: (...message: Progress) => void) {
  if (currentModel?.id === mapId) return currentModel.promise;
  if (currentModel) {
    void currentModel.promise.then(disposeMap, () => {});
    warmedMap = undefined;
  }
  const map = mapDefinition(mapId);
  const promise = (async () => {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader().setDecoderPath("/maps/ascent/draco/");
    loader.setDRACOLoader(draco);
    try {
      if (mapId !== ASCENT.id) {
        const gltf = await loader.loadAsync(
          `/maps/${mapId}/scene.glb?v=${map.revision}`,
          (event) =>
            progress("下載地圖 {size} MB", {
              size: Math.round(event.loaded / 1048576),
            }),
        );
        await applyMapMaterials(gltf.scene, mapId);
        return batchStaticMap(gltf.scene, 16, false);
      }
      progress("讀取地圖材質目錄…");
      const response = await fetch("/maps/ascent/gltf-texture-delivery.json");
      if (!response.ok && response.status !== 404)
        throw new Error(`Texture delivery manifest failed: ${response.status}`);
      const delivery: TextureDelivery | null =
        response.status === 404 ? null : await response.json();
      if (
        delivery &&
        (delivery.version !== 1 ||
          !delivery.images ||
          typeof delivery.images !== "object" ||
          Array.isArray(delivery.images))
      )
        throw new Error("Texture delivery manifest is invalid.");
      useOptimizedMapTextures(loader, delivery);
      const g = await loader.loadAsync("/maps/ascent/ascent-source.gltf", (e) =>
        progress("下載地圖 {size} MB", {
          size: Math.round(e.loaded / 1048576),
        }),
      );
      await installSourceMaterials(
        THREE,
        g.scene,
        "/maps/ascent/material-shaders.json",
        {
          // Upload during the loading phase so the first turn toward a new area does not stall.
          onTexture: (texture: THREE.Texture) =>
            cachedRenderer?.initTexture(texture),
          onProgress: (n: number, t: number) =>
            progress("準備材質 {count} / {total}", { count: n, total: t }),
        },
      );
      // These normal-overlay brick-edge cards lack the source engine's decal blending.
      // Hide the overlay only; the structural wall mesh remains intact.
      g.scene.traverse((o: any) => {
        if (!o.isMesh) return;
        const materials = Array.isArray(o.material) ? o.material : [o.material];
        if (
          materials.every((m: any) =>
            /^Floater_11_M0_BrickEdges_MI(?:\.\d+)?$/.test(m.name),
          )
        ) {
          o.visible = false;
          o.userData.ignoreSurface = true;
        }
        for (const m of materials)
          if (/^Floater_/.test(m.name)) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1;
            m.polygonOffsetUnits = -1;
          }
      });
      progress("整理地圖繪製批次…");
      return batchStaticMap(g.scene);
    } finally {
      draco.dispose();
    }
  })();
  currentModel = { id: mapId, promise };
  void promise.catch(() => {
    if (currentModel?.promise === promise) currentModel = undefined;
  });
  return promise;
}
export default function Viewer3D({
  agent,
  board,
}: {
  agent: Agent;
  board: Board;
}) {
  const { t } = useLocale();
  const { mapId } = board;
  const host = useRef<HTMLDivElement>(null),
    engine = useRef<ViewerEngine | null>(null),
    [status, setStatus] = useState<Progress | null>(["準備 3D 地圖…"]),
    [floors, setFloors] = useState<number[]>([]),
    [ground, setGround] = useState<number | null>(null),
    [angle, setAngle] = useState(agent.heading),
    [failed, setFailed] = useState(false),
    [modelVersion, setModelVersion] = useState(0),
    [assetStatus, setAssetStatus] = useState<Progress | null>(null),
    [assetErrors, setAssetErrors] = useState(false),
    [benchmarkRunning, setBenchmarkRunning] = useState(false),
    [performanceInfo, setPerformanceInfo] = useState({
      calls: 0,
      triangles: 0,
      textures: 0,
      frame: 0,
      p95: 0,
    });
  const run = useBoard((s) => s.run);
  useEffect(() => {
    const el = host.current!;
    let alive = true;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#b4cce2");
    installMapLighting(scene, mapId);
    const camera = new THREE.PerspectiveCamera(
      (2 *
        Math.atan(Math.tan((HORIZONTAL_FOV * Math.PI) / 360) / (16 / 9)) *
        180) /
        Math.PI,
      16 / 9,
      0.08,
      900,
    );
    camera.rotation.order = "YXZ";
    if (!cachedRenderer || cachedRenderer.getContext().isContextLost()) {
      warmedMap = undefined;
      cachedRenderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
      });
    }
    const renderer = cachedRenderer;
    const restingRatio = Math.min(devicePixelRatio, 1.5),
      movingRatio = Math.min(restingRatio, 0.85);
    renderer.setPixelRatio(restingRatio);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    const overlays = new THREE.Group();
    scene.add(overlays);
    let dirty = true;
    const api: ViewerEngine = {
      camera,
      renderer,
      overlays,
      model: null,
      ready: false,
      yaw: headingToYaw(agent.heading),
      pitch: 0,
      benchmark: () => {},
      dirty: () => {
        dirty = true;
      },
    };
    engine.current = api;
    const resize = () => {
      renderer.setSize(el.clientWidth, el.clientHeight, false);
      dirty = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    let lastFrame = 0,
      lastReport = 0,
      benchmarkStart = 0,
      benchmarkYaw = 0,
      benchmarkPitch = 0;
    const intervals: number[] = [];
    let lastAngleReport = 0;
    Object.assign(api, {
      benchmark: () => {
        renderer.setPixelRatio(movingRatio);
        benchmarkStart = performance.now();
        benchmarkYaw = api.yaw;
        benchmarkPitch = api.pitch;
        lastFrame = 0;
        intervals.length = 0;
        dirty = true;
        setBenchmarkRunning(true);
      },
    });
    let drag = false,
      lx = 0,
      ly = 0;
    const down = (e: PointerEvent) => {
      if (!api.ready) return;
      drag = true;
      renderer.setPixelRatio(movingRatio);
      lx = e.clientX;
      ly = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      api.yaw -= (e.clientX - lx) * 0.004;
      api.pitch = THREE.MathUtils.clamp(
        api.pitch - (e.clientY - ly) * 0.004,
        -1.48,
        1.48,
      );
      lx = e.clientX;
      ly = e.clientY;
      camera.rotation.set(api.pitch, api.yaw, 0);
      dirty = true;
    };
    const up = () => {
      drag = false;
      renderer.setPixelRatio(restingRatio);
      dirty = true;
      setAngle(yawToHeading(api.yaw));
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointercancel", up);
    renderer.setAnimationLoop((time: number) => {
      const benchmarking = benchmarkStart > 0;
      if (benchmarking) {
        const elapsed = time - benchmarkStart;
        api.yaw = benchmarkYaw - Math.min(1, elapsed / 4000) * Math.PI * 2;
        camera.rotation.set(benchmarkPitch, api.yaw, 0);
        dirty = true;
        if (elapsed >= 4000) {
          benchmarkStart = 0;
          api.yaw = benchmarkYaw;
          camera.rotation.set(benchmarkPitch, benchmarkYaw, 0);
          renderer.setPixelRatio(restingRatio);
          setBenchmarkRunning(false);
        }
      }
      if (dirty) {
        if ((drag || benchmarking) && lastFrame && time - lastFrame < 500) {
          intervals.push(time - lastFrame);
          if (intervals.length > 120) intervals.shift();
        }
        lastFrame = time;
        renderer.render(scene, camera);
        dirty = false;
        if (drag && time - lastAngleReport > 150) {
          lastAngleReport = time;
          setAngle(yawToHeading(api.yaw));
        }
        if (time - lastReport > 500 || (benchmarking && !benchmarkStart)) {
          lastReport = time;
          const sorted = [...intervals].sort((a, b) => a - b);
          setPerformanceInfo({
            calls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
            textures: renderer.info.memory.textures,
            frame: intervals.length
              ? intervals.reduce((a, b) => a + b, 0) / intervals.length
              : 0,
            p95: sorted.length
              ? sorted[Math.floor((sorted.length - 1) * 0.95)]
              : 0,
          });
        }
      }
    });
    loadModel(mapId, (...message) => {
      if (alive) setStatus(message);
    })
      .then(async (model) => {
        if (!alive) return;
        api.model = model;
        scene.add(model);
        model.updateMatrixWorld(true);
        if (warmedMap !== model) {
          const { x, z } = toWorld(agent.u, agent.v, mapId),
            y = agentGround(x, z, agent.surfaceY, null, mapId);
          if (y !== null) camera.position.set(x, y + agent.eyeHeight, z);
          setStatus(["準備環視材質…"]);
          await renderer.compileAsync(scene, camera);
          // Prepare visibility-dependent batch buffers once, before enabling pointer input.
          for (let i = 0; i < 8; i++) {
            if (!alive) return;
            setStatus(["準備環視 {count} / 8", { count: i + 1 }]);
            camera.rotation.set(0, api.yaw + (i * Math.PI) / 4, 0);
            renderer.render(scene, camera);
            await new Promise<void>((resolve) =>
              requestAnimationFrame(() => resolve()),
            );
          }
          if (!alive) return;
          warmedMap = model;
        }
        camera.rotation.set(api.pitch, api.yaw, 0);
        api.ready = true;
        setStatus(null);
        setModelVersion((v) => v + 1);
      })
      .catch((e) => {
        if (alive) {
          setStatus([
            "3D 載入失敗，仍可返回 2D 編輯。{error}",
            { error: String(e) },
          ]);
          setFailed(true);
        }
      });
    return () => {
      alive = false;
      ro.disconnect();
      renderer.setAnimationLoop(null);
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointermove", move);
      renderer.domElement.removeEventListener("pointerup", up);
      renderer.domElement.removeEventListener("pointercancel", up);
      renderer.renderLists.dispose();
      el.replaceChildren();
      scene.remove(api.model!);
      disposeVisual(overlays);
      engine.current = null;
    };
  }, []);
  useEffect(() => {
    const e = engine.current;
    if (!e?.model) return;
    const { x, z } = toWorld(agent.u, agent.v, mapId),
      ys = agentFloors(x, z, mapId);
    setFloors(ys);
    const y = agentGround(x, z, agent.surfaceY, null, mapId);
    setGround(y);
    if (y === null) {
      setStatus(["此處無法站立，請返回 2D 將人物移至通道。"]);
      return;
    }
    setStatus(null);
    e.camera.position.set(x, y + agent.eyeHeight, z);
    e.dirty();
  }, [
    agent.id,
    agent.u,
    agent.v,
    agent.surfaceY,
    agent.eyeHeight,
    modelVersion,
  ]);
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.yaw = headingToYaw(agent.heading);
    e.camera.rotation.set(e.pitch, e.yaw, 0);
    setAngle(agent.heading);
    e.dirty();
  }, [agent.heading, agent.id]);
  useEffect(() => {
    const e = engine.current;
    if (!e || !e.model) return;
    for (const child of [...e.overlays.children]) {
      e.overlays.remove(child);
      disposeVisual(child);
    }
    let cancelled = false,
      people = 0,
      devices = 0,
      errors = 0;
    const pending: Promise<void>[] = [],
      texture = prepareFx(e.dirty);
    setAssetStatus(["準備人物與技能模型…"]);
    setAssetErrors(false);
    for (const object of board.objects) {
      if (
        (object.kind !== "smoke" &&
          object.kind !== "agent" &&
          object.kind !== "ability") ||
        object.id === agent.id
      )
        continue;
      const { x, z } = toWorld(object.u, object.v, mapId);
      const isSmoke =
        object.kind === "smoke" ||
        (object.kind === "ability" &&
          abilityDefinition(object.agentKey, object.slot)?.shape === "smoke");
      const y =
        object.kind === "agent"
          ? agentGround(x, z, object.surfaceY, null, mapId)
          : (object.surfaceY ??
            (isSmoke
              ? smokeSurface(e.model, object.u, object.v, mapId)
              : defaultSurface(
                  surfacesAt(e.model, object.u, object.v, mapId),
                  mapId === ASCENT.id
                    ? undefined
                    : (agentGround(x, z, null, null, mapId) ?? undefined),
                )));
      if (y === null) continue;
      const anchor = new THREE.Group();
      anchor.position.set(x, y, z);
      if ("heading" in object) anchor.rotation.y = headingToYaw(object.heading);
      e.overlays.add(anchor);
      if (object.kind === "ability") anchor.add(abilityVisual(object, texture));
      if (object.kind === "smoke")
        anchor.add(smokeVolume("Omen", object.radius, texture));
      const asset =
        object.kind === "agent"
          ? nativeAgents[object.agentKey]
          : object.kind === "ability"
            ? nativeAbilities[object.agentKey + ":" + object.slot]
            : undefined;
      // New agents stay visible without pretending another agent's model is theirs.
      if (object.kind === "agent" && !asset) {
        const portrait = agents.find((a) => a.key === object.agentKey)?.icon;
        if (portrait) {
          const material = new THREE.SpriteMaterial({ transparent: true });
          const badge = new THREE.Sprite(material);
          badge.userData.ownedPortrait = true;
          badge.scale.set(1.05, 1.05, 1);
          badge.position.y = 1.35;
          anchor.add(badge);
          new THREE.TextureLoader().load(portrait, (image) => {
            if (cancelled) {
              image.dispose();
              return;
            }
            image.colorSpace = THREE.SRGBColorSpace;
            material.map = image;
            material.needsUpdate = true;
            e.dirty();
          });
        }
      }
      if (asset)
        pending.push(
          nativeModel(
            asset.url,
            object.kind === "ability"
              ? abilityDefinition(object.agentKey, object.slot)?.color
              : undefined,
          )
            .then((model) => {
              if (cancelled) return;
              model.rotation.y += Math.PI / 2;
              if (object.kind === "agent") {
                model.updateMatrixWorld(true);
                const bounds = new THREE.Box3().setFromObject(model, true);
                model.position.y -= bounds.min.y;
                model.position.y += 0.025;
              }
              if (
                object.kind === "ability" &&
                object.agentKey === "Cypher" &&
                object.slot === "Ability2"
              )
                model.position.y = 1.5;
              anchor.add(model);
              if (object.kind === "agent") people++;
              else devices++;
              e.dirty();
            })
            .catch(() => {
              errors++;
            }),
        );
    }
    void Promise.all(pending).then(() => {
      if (!cancelled)
        setAssetStatus([
          "原始人物 {people} · 原始裝置 {devices}",
          { people, devices },
        ]);
      setAssetErrors(errors > 0);
    });
    e.dirty();
    return () => {
      cancelled = true;
    };
  }, [board, agent.id, ground, modelVersion]);
  return (
    <div className="pov-shell">
      <div className="pov-bar">
        <span className="live-dot" />
        {t("固定 POV")} <strong>{agent.label}</strong>
        <span>{t("按住畫面拖曳環視 · 不移動位置")}</span>
      </div>
      <div className="pov-viewport">
        <div className="pov-frame" ref={host} data-testid="pov-canvas" />
        {status && (
          <div className={"loading " + (failed ? "error" : "")}>
            {t(...status)}
          </div>
        )}
      </div>
      <div className="pov-controls">
        <label>
          {t("站立地表")}
          <select
            aria-label={t("站立地表")}
            value={agent.surfaceY ?? ""}
            onChange={(e) =>
              run([
                {
                  type: "patch",
                  id: agent.id,
                  fields: {
                    surfaceY:
                      e.target.value === "" ? null : Number(e.target.value),
                  },
                },
              ])
            }
          >
            <option value="">{t("自動偵測")}</option>
            {[
              ...new Set([
                ...floors,
                ...(agent.surfaceY === null ? [] : [agent.surfaceY]),
              ]),
            ]
              .sort((a, b) => a - b)
              .map((y) => (
                <option key={y} value={y}>
                  {y.toFixed(2)} m
                </option>
              ))}
          </select>
        </label>
        <button
          onClick={() =>
            run([
              {
                type: "patch",
                id: agent.id,
                fields: {
                  heading: yawToHeading(
                    engine.current?.yaw ?? headingToYaw(agent.heading),
                  ),
                },
              },
            ])
          }
        >
          {t("將目前朝向套用至 2D")}
        </button>
        <span>
          {t("朝向 {angle}° · 地表 {ground} m", {
            angle: Math.round(angle),
            ground: ground?.toFixed(2) ?? "—",
          })}
        </span>
      </div>
      <details className="performance-details">
        <summary>{t("效能資訊")}</summary>
        <button
          disabled={benchmarkRunning || !!status}
          onClick={() => engine.current?.benchmark()}
        >
          {benchmarkRunning ? t("正在環視測試…") : t("測試 360° 環視")}
        </button>
        <p>
          {t(
            "繪製批次 {calls} · 三角形 {triangles} 千 · GPU 貼圖 {textures} · 環視平均 {mean} ms · P95 {p95} ms",
            {
              calls: performanceInfo.calls,
              triangles: Math.round(performanceInfo.triangles / 1000),
              textures: performanceInfo.textures,
              mean: performanceInfo.frame.toFixed(1),
              p95: performanceInfo.p95.toFixed(1),
            },
          )}
        </p>
      </details>
      <p className="pov-caption">
        {t("水平視野 103° · 16:9 · 眼高 {height} m（待實景校正）", {
          height: agent.eyeHeight.toFixed(2),
        })}
        {assetStatus && ` · ${t(...assetStatus)}`}
        {assetErrors && ` · ${t("部分載入失敗")}`}
        {` · ${t("範圍特效為重建示意")}`}
      </p>
    </div>
  );
}
