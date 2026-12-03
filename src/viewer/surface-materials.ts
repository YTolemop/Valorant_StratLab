/** Keep structural grass-blended floors while ignoring vegetation and visual helpers. */
export function isDecorativeSurface(name: string) {
  if (
    /Floater|Decal|Vista|Cloud|Horizon|Terracotta|RoofTile|RoofVents|Foliage|Leaves|OmenFunLand|Rift_Bombsite|Mat_bomb/i.test(
      name,
    )
  )
    return true;
  return (
    /Grass/i.test(name) &&
    !/Floor|Ground|Terrain|Dirtblend|DirtGrassBlend_MI|RoughStoneTilesGrassBlend_MI|SquareTilesGrass_MI|GravelGrass_MI|GrassMossBlend_MI/i.test(
      name,
    )
  );
}
