import * as T from "three";
import { loadModel } from "../src/Viewer3D";
import { installMapLighting } from "../src/viewer/map-lighting";
const post = (key, data) =>
  fetch("/report/" + key, { method: "POST", body: JSON.stringify(data) });
async function run() {
  const { id, points } = await (await fetch("/settings")).json();
  const r = new T.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  });
  r.setSize(384, 216);
  r.toneMapping = T.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  const s = new T.Scene();
  s.background = new T.Color("#b4cce2");
  installMapLighting(s, id);
  const c = new T.PerspectiveCamera(
    (360 / Math.PI) * Math.atan((Math.tan((103 * Math.PI) / 360) * 9) / 16),
    16 / 9,
    0.08,
    900,
  );
  const errors = [];
  T.DefaultLoadingManager.onError = (url) => errors.push(url.slice(0, 130));
  const model = await loadModel(id, () => {});
  s.add(model);
  model.updateMatrixWorld(true);
  const materials = new Map();
  model.traverseVisible((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      if (!materials.has(m))
        materials.set(m, {
          name: m.name,
          color: m.color?.getHexString(),
          map: m.map?.name,
          metal: m.metalness,
          rough: m.roughness,
          side: m.side,
          packed:
            m.customProgramCacheKey() === "stratlab-packed-roughness-b-v1",
          uvMissing: 0,
          mesh: 0,
        });
      const row = materials.get(m);
      row.mesh++;
      if (
        m.map &&
        !o.geometry.attributes[m.map.channel ? "uv" + m.map.channel : "uv"]
      )
        row.uvMissing++;
    }
  });
  await post("materials", { errors, materials: [...materials.values()] });

  for (const [i, p] of points.entries()) {
    const { x, y, z } = p.best;
    c.position.set(x, y + 1.6, z);
    for (let j = 0; j < 6; j++) {
      const heading = j < 4 ? j * 90 : (i * 90 + (j === 4 ? 45 : 225)) % 360;
      const pitch = j < 4 ? -0.12 : j === 4 ? 0.52 : -0.68;
      c.rotation.set(pitch, -Math.PI / 2 - (heading * Math.PI) / 180, 0, "YXZ");
      r.render(s, c);
      if (r.getContext().isContextLost()) throw Error("lost context");
      const img = r.domElement.toDataURL("image/png").split(",")[1];
      await post(i + "-" + j, {
        img,
        name: p.name,
        x,
        y,
        z,
        heading,
        pitch,
        triangles: r.info.render.triangles,
      });
    }
  }
  await post("done", { errors });
}
run().catch((e) => post("error", String(e) + " " + e.stack));
