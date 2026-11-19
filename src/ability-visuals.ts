import type { AbilityShape } from "./abilities";
export type VisualStyle =
  | "icon"
  | "smoke"
  | "field"
  | "texture"
  | "line"
  | "double-line"
  | "ice-wall"
  | "cross"
  | "rectangle"
  | "cone"
  | "device"
  | "polygon";
export type TextureStyle =
  | "smoke"
  | "vortex"
  | "burst"
  | "fire"
  | "ice"
  | "poison"
  | "water"
  | "thorns"
  | "mesh";
export type VisualProfile = {
  style: VisualStyle;
  shape: AbilityShape;
  color: string;
  radius: number;
  length?: number;
  width?: number;
  texture?: TextureStyle;
  outerRadius?: number;
  innerRadius?: number;
  facing?: boolean;
  forward?: boolean;
};
const profiles: Record<string, VisualProfile> = {};
const set = (a: string, s: string, p: VisualProfile) => {
  profiles[`${a}:${s}`] = p;
};
const icon = (a: string, s: string, c = "#ffffff") =>
  set(a, s, { style: "icon", shape: "marker", color: c, radius: 0.65 });
const field = (a: string, s: string, c: string, r: number) =>
  set(a, s, { style: "field", shape: "area", color: c, radius: r });
const texture = (a: string, s: string, c: string, r: number, t: TextureStyle) =>
  set(a, s, {
    style: "texture",
    shape: "area",
    color: c,
    radius: r,
    texture: t,
  });
const smoke = (a: string, s: string, c: string, r = 4.1) =>
  set(a, s, {
    style: "smoke",
    shape: "smoke",
    color: c,
    radius: r,
    texture: "smoke",
  });
const direction = (
  a: string,
  s: string,
  c: string,
  l: number,
  w: number,
  style: VisualStyle = "rectangle",
  forward = true,
) =>
  set(a, s, {
    style,
    shape: "wall",
    color: c,
    radius: 1,
    length: l,
    width: w,
    forward,
    facing: true,
  });
const device = (
  a: string,
  s: string,
  c: string,
  r: number,
  outerRadius?: number,
  facing = false,
) =>
  set(a, s, {
    style: "device",
    shape: "device",
    color: c,
    radius: r,
    outerRadius,
    facing,
    length: 5,
  });
// Bind to agent + slot instead of copying the reference site's swapped captions.
icon("Astra", "Star");
texture("Astra", "Grenade", "#b37aed", 4.75, "vortex");
texture("Astra", "Ability1", "#c790ed", 4.75, "burst");
smoke("Astra", "Ability2", "#8956ce", 4.75);
direction("Astra", "Ultimate", "#c74aff", 80, 0.22, "line", false);
direction("Breach", "Grenade", "#ffbb32", 8, 3);
profiles["Breach:Grenade"].texture = "fire";
icon("Breach", "Ability1");
direction("Breach", "Ability2", "#e3c440", 18, 6);
direction("Breach", "Ultimate", "#e3c440", 30, 15);
field("Brimstone", "Grenade", "#95d6a2", 5);
texture("Brimstone", "Ability1", "#fa7644", 4.5, "fire");
smoke("Brimstone", "Ability2", "#d2b38d", 4.15);
field("Brimstone", "Ultimate", "#ed4545", 7);
field("Chamber", "Grenade", "#ecac48", 7);
icon("Chamber", "Ability1");
field("Chamber", "Ability2", "#e4ce56", 13);
icon("Chamber", "Ultimate");
icon("Clove", "Grenade");
texture("Clove", "Ability1", "#b17bdd", 5, "vortex");
smoke("Clove", "Ability2", "#c4b8ef");
icon("Clove", "Ultimate");
direction("Cypher", "Grenade", "#b5efff", 5, 0.12, "line", false);
field("Cypher", "Ability1", "#b9e5f5", 3.5);
icon("Cypher", "Ability2");
icon("Cypher", "Ultimate");
direction("Deadlock", "Grenade", "#7fa9ed", 8, 8, "cross", false);
direction("Deadlock", "Ability1", "#70b3f2", 6, 3);
texture("Deadlock", "Ability2", "#83b8ee", 5, "mesh");
icon("Deadlock", "Ultimate");
icon("Fade", "Grenade");
field("Fade", "Ability1", "#858594", 5);
device("Fade", "Ability2", "#8d70bd", 0.4, 16);
direction("Fade", "Ultimate", "#676175", 30, 15);
texture("Gekko", "Grenade", "#9be25c", 4, "poison");
device("Gekko", "Ability1", "#e7cd55", 0.6, undefined, true);
icon("Gekko", "Ability2");
icon("Gekko", "Ultimate");
texture("Harbor", "Grenade", "#438abf", 5, "water");
direction("Harbor", "Ability1", "#5a8eff", 30, 0.3, "line");
smoke("Harbor", "Ability2", "#c6c187", 4.5);
direction("Harbor", "Ultimate", "#559fe5", 25, 15);
icon("Hush", "Grenade");
icon("Hush", "Ability1");
texture("Hush", "Ability2", "#a478d7", 6, "vortex");
field("Hush", "Ultimate", "#a778d4", 9);
direction("Iso", "Grenade", "#779fe6", 12, 4);
direction("Iso", "Ability1", "#92aef1", 25, 3);
icon("Iso", "Ability2");
direction("Iso", "Ultimate", "#7ba5ef", 30, 12);
smoke("Jett", "Grenade", "#d5f3fa", 3.5);
for (const s of ["Ability1", "Ability2", "Ultimate"]) icon("Jett", s);
texture("KAY/O", "Grenade", "#8973cf", 4, "burst");
icon("KAY/O", "Ability1");
field("KAY/O", "Ability2", "#8e78dc", 10);
field("KAY/O", "Ultimate", "#aa85ee", 22);
field("Killjoy", "Grenade", "#db79cd", 3.5);
device("Killjoy", "Ability1", "#c77eb9", 0.4, 20);
profiles["Killjoy:Ability1"].innerRadius = 5;
device("Killjoy", "Ability2", "#d5be62", 0.7, 25, true);
field("Killjoy", "Ultimate", "#65d6bd", 13);
texture("Miks", "Grenade", "#e7a355", 5, "burst");
field("Miks", "Heal", "#7de69e", 5);
icon("Miks", "Ability1");
smoke("Miks", "Ability2", "#76bfc2");
direction("Miks", "Ultimate", "#efce60", 25, 20, "cone");
direction("Neon", "Grenade", "#6c9dff", 20, 3.5, "double-line");
field("Neon", "Ability1", "#dfc74c", 5);
icon("Neon", "Ability2");
icon("Neon", "Ultimate");
icon("Omen", "Grenade");
direction("Omen", "Ability1", "#a17cc8", 20, 4);
smoke("Omen", "Ability2", "#6651a8");
icon("Omen", "Ultimate");
direction("Phoenix", "Grenade", "#f36c53", 15, 0.2, "line", false);
texture("Phoenix", "Ability1", "#f89449", 4, "fire");
icon("Phoenix", "Ability2");
icon("Phoenix", "Ultimate");
device("Raze", "Grenade", "#e7b15b", 0.6, undefined, true);
for (const s of ["Ability1", "Ability2", "Ultimate"]) icon("Raze", s);
icon("Reyna", "Grenade", "#ef65bb");
for (const s of ["Ability1", "Ability2", "Ultimate"]) icon("Reyna", s);
direction("Sage", "Grenade", "#72decc", 8, 1.2, "ice-wall", false);
texture("Sage", "Ability1", "#81e8dc", 5, "ice");
icon("Sage", "Ability2");
icon("Sage", "Ultimate");
field("Skye", "Grenade", "#81e16b", 12);
for (const s of ["Ability1", "Ability2", "Ultimate"]) icon("Skye", s);
icon("Sova", "Grenade");
texture("Sova", "Ability1", "#80c5ff", 4, "burst");
field("Sova", "Ability2", "#8a9cf3", 14);
direction("Sova", "Ultimate", "#65d8f2", 40, 2);
field("Tejo", "Grenade", "#a1d1ec", 8);
texture("Tejo", "Ability1", "#e2bc4d", 5, "burst");
texture("Tejo", "Ability2", "#e2c970", 5, "vortex");
direction("Tejo", "Ultimate", "#e46d58", 30, 12);
device("Veto", "Grenade", "#b6c9dd", 0.4, 20);
field("Veto", "Ability1", "#a1cee9", 5);
device("Veto", "Ability2", "#9bbcec", 0.5, 10);
icon("Veto", "Ultimate");
texture("Viper", "Grenade", "#83d55c", 4.5, "poison");
smoke("Viper", "Ability1", "#6dd65a", 4.5);
direction("Viper", "Ability2", "#51d5b4", 50, 0.18, "line", false);
set("Viper", "Ultimate", {
  style: "polygon",
  shape: "area",
  color: "#7bba57",
  radius: 9,
  texture: "poison",
});
texture("Vyse", "Grenade", "#bd88bc", 4, "thorns");
direction("Vyse", "Ability1", "#c684e5", 6, 0.18, "line", false);
icon("Vyse", "Ability2");
field("Vyse", "Ultimate", "#ae88e8", 14);
field("Waylay", "Grenade", "#e0dba9", 5);
icon("Waylay", "Ability1");
icon("Waylay", "Ability2");
direction("Waylay", "Ultimate", "#cfe88b", 30, 12);
for (const s of ["Grenade", "Ability1", "Ability2", "Ultimate"])
  icon("Yoru", s);
export const visualProfiles: Readonly<Record<string, VisualProfile>> = profiles;
