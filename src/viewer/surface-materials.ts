/** Keep structural grass-blended floors while ignoring vegetation and visual helpers. */
export function isDecorativeSurface(name: string) {
  // A visual effect or canopy must not become a selectable floor.
  if (/^(M_(Flat|Sprite)_RadialGlow|M_Plummet_Water_Steam_v2|Tree_3_M[12]_Conifer_MI|Tree_1_M2_ConiferC_MI|Plant_0_M0_(InfinityBio|Beach)Cabbage_MI|Plant_3_M0_Fern_MI|PLUM_Props_Academy_TreeCanopy_02_MI|Tree_5_M0_TropicalCanopyA_MI|Tree_0_M0_Bananna_MI|Tree_2_M1_CanopyFoliage_MI)(\.\d+)?$/.test(name)) return true;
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
