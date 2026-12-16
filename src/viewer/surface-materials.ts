/** Keep structural grass-blended floors while ignoring vegetation and visual helpers. */
export function isDecorativeSurface(name: string) {
  if (
    /Floater|Decal|Vista|Cloud|Horizon|Terracotta|RoofTile|RoofVents|Foliage|Leaves|Plant_1_M[01]_MossOvergro|OmenFunLand|Rift_Bombsite|Mat_bomb/i.test(
      name,
    )
  )
    return true;
  return (
    /Grass/i.test(name) &&
    !/Floor|Ground|Terrain|Dirtblend|DirtGrassBlend_MI|RoughStoneTilesGrassBlend(?:ST)?_MI|LooseRoundStoneGrassBlend(?:Light)?_MI|Stone_M2_(?:Dark)?Grass_MI|StoneBrickGrassBlend_MI|LargeBricksGrass_MI|PouredLargeSlabGrass_MI|StoneGrassBlend_MI|GravelGrass(?:Sat|SoftJAM|Softdark)_MI|CleanSlattedOffsetGrass_MI|GrassMossBlendB_MI|(?:Square|ArcSmall)TilesGrass_MI|HerringBone(?:Broken)?Grass(?:_M1)?_MI|GravelGrass_MI|GrassMossBlend_MI/i.test(
      name,
    )
  );
}
