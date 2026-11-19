import type { TextureStyle } from "./ability-visuals";
const cache = new Map<string, HTMLCanvasElement>();
// Original procedural textures: deterministic, generated once and shared by all glyphs.
export function abilityTexture(style: TextureStyle, color: string) {
  const key = style + color,
    previous = cache.get(key);
  if (previous) return previous;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const c = canvas.getContext("2d")!;
  c.translate(96, 96);
  c.beginPath();
  c.arc(0, 0, 94, 0, Math.PI * 2);
  c.clip();
  const gradient = c.createRadialGradient(-18, -24, 4, 0, 0, 96);
  gradient.addColorStop(0, style === "fire" ? "#ffed9a" : color);
  gradient.addColorStop(0.5, color + "bb");
  gradient.addColorStop(1, color + "35");
  c.fillStyle = gradient;
  c.fillRect(-96, -96, 192, 192);
  let seed = style.split("").reduce((n, ch) => n + ch.charCodeAt(0), 17);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 180; i++) {
    const x = (rand() - 0.5) * 192,
      y = (rand() - 0.5) * 192,
      r = 2 + rand() * 11;
    c.strokeStyle = i % 3 === 0 ? "#fff5" : color + "aa";
    c.fillStyle = i % 3 === 0 ? "#fff3" : "#10162928";
    c.lineWidth = 0.5 + rand() * 2;
    c.beginPath();
    if (style === "ice" || style === "mesh") {
      c.moveTo(x - r, y);
      c.lineTo(x, y - r);
      c.lineTo(x + r, y + r);
      c.closePath();
      c.stroke();
    } else if (style === "thorns" || style === "burst") {
      const a = Math.atan2(y, x);
      c.moveTo(x * 0.65, y * 0.65);
      c.lineTo(x + Math.cos(a) * r * 2, y + Math.sin(a) * r * 2);
      c.stroke();
    } else {
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  }
  if (style === "water" || style === "vortex") {
    for (let i = 1; i < 7; i++) {
      c.beginPath();
      c.strokeStyle = i % 2 ? "#ffdd9888" : "#ffffff55";
      c.lineWidth = 2;
      c.ellipse(0, 0, i * 14, i * 12, i * 0.35, 0, Math.PI * 1.8);
      c.stroke();
    }
  }
  c.beginPath();
  c.arc(0, 0, 92, 0, Math.PI * 2);
  c.strokeStyle = color;
  c.lineWidth = 3;
  c.stroke();
  cache.set(key, canvas);
  return canvas;
}
