// HyperFrame engine — núcleo de cálculo puro (sem dependências de UI)

export * from './model/types'
export * from './model/presets'
export {
  REBAR_CHOICES,
  REBAR_DEFAULTS,
  STIRRUP_CHOICES,
  rebarSettingsText,
  sanitizeRebarSettings,
  MIN_STOCK_LENGTH,
  barPhisOf,
  phiRangeText,
  type PhiRange,
  type RebarElement,
  type RebarSettings,
} from './model/rebarSettings'
export { wallLoadFromCalc, type WallLoadBreakdown } from './model/wallLoad'
export {
  SLAB_LOAD_SIZE_DEFAULT,
  assignSlabLoads,
  slabLoadG,
  slabLoadLength,
  sampleSlabLoad,
  slabLoadArea,
  slabLoadTotal,
  slabLoadUnit,
} from './analysis/slabLoads'

export {
  DIM_ANCHOR_LABEL,
  DIM_STYLE_DEFAULT,
  autoDimension,
  dimDirection,
  dimRefAt,
  dimRefLabel,
  dimStyleOf,
  dimensionLayout,
  dimensionValues,
  formatDim,
  lostDimRefs,
  refreshDimensions,
  resolveDimRef,
  type AutoDimOptions,
  type DimLayout,
} from './model/dimensions'
export { dimensionPrimitives } from './drawing/userDims'

export * from './model/factory'
export * from './model/naming'
export { uid } from './model/uid'
export {
  columnSectionInfo,
  columnSectionLabel,
  columnFootprint,
  columnHalfExtents,
  columnWorldDirs,
  insetRectilinear,
  polygonSectionProps,
  type ColumnSectionInfo,
} from './model/columnSection'
export {
  columnAxisInfo,
  columnElevations,
  columnFrame,
  columnFramePoint,
  columnIsInclined,
  columnPosAtElevation,
  columnPosAtLevel,
  columnTopPos,
  columnsAtLevel,
  planLevelId,
  projectAtLevel,
  projectAtPlan,
} from './model/columnAxis'
export type { Axis3, ColumnAxisInfo, ColumnFrame } from './model/columnAxis'
export {
  BEAM_DZ_EPS,
  beamAxisInfo,
  beamDzAt,
  beamIsInclined,
  beamSegments,
  beamVertexDz,
  normalizeBeamDz,
  remapBeamDz,
} from './model/beamAxis'
export type { BeamAxisInfo, BeamSegmentAxis } from './model/beamAxis'
export {
  ELEVATION_LABEL,
  ELEVATION_LOOKING,
  ELEVATION_SIDES,
  buildElevationView,
  elevationU,
} from './drawing/elevationView'
export type {
  ElevationLevel,
  ElevationPoint,
  ElevationShape,
  ElevationSide,
  ElevationViewModel,
} from './drawing/elevationView'
export { checkConsistency, type ConsistencyIssue, type IssueSeverity } from './model/consistency'

export * from './geometry/geometry'
export { detectFaces } from './geometry/faces'
export { clipHalfPlane, clipPolygon, overlapArea, areaCentroid } from './geometry/clip'
export { arcPoints, arcLength } from './geometry/arc'
export * from './drawing/types'

export * from './analysis/types'
export { buildAnalysisModel } from './analysis/buildModel'
export {
  analyzeFloorGrid,
  type FloorGridInput,
  type FloorGridOutput,
  type FloorGridSlabResult,
} from './analysis/floorGrid'
export {
  analyzeSlabGrid,
  buildGridMesh,
  solveGrid,
  type GridModel,
  type GridResult,
  type SlabGridInput,
  type SlabGridOutput,
} from './analysis/grid'
export { analyze, comboDisplacements, comboDiagrams, comboReactions } from './analyze'
export {
  computeLoadPath,
  loadPathOptions,
  traceLoadPath,
  tributaryPolygons,
  slabKey as loadPathSlabKey,
  beamKey as loadPathBeamKey,
  columnKey as loadPathColumnKey,
  foundationKey as loadPathFoundationKey,
  type LoadPath,
  type LoadPathColumn,
  type LoadPathColumnStep,
  type LoadPathElement,
  type LoadPathFlow,
  type LoadPathKind,
  type LoadPathOption,
  type LoadPathSelection,
  type LoadPathSlabEdge,
} from './analysis/loadPath'
export { runPDelta, type PDeltaDirResult } from './analysis/pdelta'
export {
  runModal,
  jacobiEig,
  modalFromFlexibility,
  type ModalResults,
  type ModalMode,
} from './analysis/modal'
export {
  runSeismic,
  buildSeismicLoads,
  type SeismicResults,
  type SeismicDirResult,
  type SeismicStoryRow,
  type SeismicPlan,
} from './analysis/seismic'
export {
  spectralResponse,
  baseShearCorrection,
  type SpectralDirResult,
} from './analysis/spectral'
export {
  checkAdjacentFootings,
  soilClassFromSigma,
  MIN_ALPHA_DEG,
  type AdjacentFootingIssue,
  type FootingFootprint,
  type SoilResistanceClass,
} from './nbr/nbr6122/adjacentFootings'
export {
  ZONE_AG,
  seismicAmplification,
  designSpectrum,
  IMPORTANCE,
  DRIFT_LIMIT,
  SEISMIC_SYSTEMS,
  approxPeriod,
  CUP,
  seismicResponseCoefficient,
  distributionExponent,
  verticalDistribution,
  amplifiedDisplacement,
  stabilityCoefficient,
  type SoilClass,
  type SeismicZone,
  type UtilizationCategory,
  type SeismicSystemId,
  type DesignSpectrum,
} from './nbr/nbr15421/seismic'
export { makeNodalSolver, assembleElasticSystem } from './analysis/solve'
export { runDetailing, planSplices, columnStirrupOffsets, stirrupFieldsOf, STOCK_BAR_LENGTH } from './design/detailing'
export {
  designStirrupBands,
  stirrupBandCount,
  stirrupBandLimits,
  envelopeMax,
  STIRRUP_DIAMETERS,
  STIRRUP_PRACTICAL_SPACING,
  STIRRUP_MIN_SPACING,
  STIRRUP_MERGE_TOL,
} from './nbr/nbr6118/stirrupBands'
export type {
  StirrupLayout,
  StirrupBand,
  StirrupRun,
  StirrupBandsInput,
  StirrupBandsOutput,
} from './nbr/nbr6118/stirrupBands'
export { spanFaceOffsets, spanSupports } from './analysis/spanFaces'
export {
  anchorageItems,
  anchorageVerdict,
  barLayers,
  checkBeamSpan,
  checkColumn,
  flexureCapacity,
  stirrupMaxSpacing,
  stirrupRequired,
} from './design/rebarCheck'
export { buildDrawingPdf, buildDrawingsPdf } from './drawing/drawingPdf'
export {
  OVERFLOW_SHRINK_STEPS,
  SHEET_GAP,
  SHEET_TITLE_STRIP,
  arrangeSheet,
  buildSourceDrawing,
  composeSheetLayout,
  fitItemScale,
  freeSheetSpot,
  itemPaperSize,
  newSheetItem,
  packSheet,
  placeNewSheetItem,
  placeNewSheetItems,
  placeSheetItems,
  sheetAreas,
  sheetIssues,
  SHEET_SOURCE_GROUPS,
  sheetSourceKey,
  sheetSourceLabel,
  sheetSourceOptions,
  type PlacedItem,
  type SheetIssue,
  type SheetSourceOption,
} from './drawing/sheetLayout'
export { buildQuantitiesTableDrawing, buildSteelTableDrawing, tableDrawing } from './drawing/tables'

export * from './nbr/api'
export { concreteProps, coverFor, fyd } from './nbr/nbr6118/materials'
export {
  designBeamFlexure,
  designBeamShear,
  designBeamTorsion,
  pickBars,
  skinReinforcement,
  type BeamTorsionInput,
  type BeamTorsionOutput,
} from './nbr/nbr6118/beamDesign'
export { gammaZ, alphaParam } from './nbr/nbr6118/stability'
export {
  notionalLoads,
  windNotionalRule,
  type NotionalLoadsResult,
} from './nbr/nbr6118/imperfections'
export {
  crackWidth,
  crackLimit,
  stadium2NeutralAxis,
  type CrackWidthInput,
  type CrackWidthOutput,
} from './nbr/nbr6118/cracking'
export { designStair, type StairDesignInput, type StairDesignOutput } from './nbr/nbr6118/stairs'
export {
  checkFloorVibration,
  fcritForUse,
  type FloorVibrationInput,
  type FloorVibrationOutput,
} from './nbr/nbr6118/vibration'
export {
  designTank,
  type TankDesignInput,
  type TankDesignOutput,
  type TankWallResult,
} from './nbr/nbr6118/tanks'
export {
  designBuriedTank,
  type BuriedTankInput,
  type BuriedTankCaseResult,
  type BuriedTankWallResult,
  type BuriedTankOutput,
} from './nbr/nbr6118/buriedTank'
export {
  designPileCap,
  type PileCapInput,
  type PileCapResult,
} from './nbr/nbr6118/pileCaps'
export {
  OCCUPANCY_LABEL,
  requiredTRRF,
  trrfHeightClass,
  checkBeamFire,
  checkSlabFire,
  checkColumnFire,
  type FireBeamCheck,
  type FireSlabCheck,
  type FireColumnInput,
  type FireColumnCheck,
} from './nbr/nbr15200/fire'
export { computeWind, dragCoefficient, s2Factor, s3Factor } from './nbr/nbr6123/wind'
export { generateCombos } from './nbr/nbr8681/combinations'
export {
  designColumnSection,
  columnStirrups,
  interactionCurve,
  radialUtilization,
  placeBars,
  slenderness,
  minimumMoment,
  squashLoad,
  type ColumnSectionDef,
  type ColumnDemandPoint,
  type BarArrangement,
} from './nbr/nbr6118/columnDesign'
export {
  designSlab,
  cantileverGammaN,
  pickSlabBars,
  type SlabDesignInput,
  type SlabDesignOutput,
  type SlabDirectionResult,
  type EdgeCondition,
} from './nbr/nbr6118/slabDesign'
export {
  crackingMoment,
  crackedInertia,
  bransonInertia,
  creepFactor,
} from './nbr/nbr6118/deflections'
export { designFooting, type FootingInput, type FootingResult } from './nbr/nbr6118/foundations'
export {
  designCombinedFooting,
  type CombinedFootingInput,
  type CombinedFootingResult,
} from './nbr/nbr6118/combinedFooting'
export { pileGridDims } from './geotech/soil'
export {
  fbd,
  basicAnchorage,
  requiredAnchorage,
  goodBondZone,
  hookTailMin,
  bendPinDiameter,
  hookLength,
  hookHeight,
  anchorageAlpha,
  supportTieForce,
  supportSteelFraction,
  supportAnchorage,
  HOOK_KINDS,
  HOOK_LABEL,
} from './nbr/nbr6118/anchorage'
export type { HookKind } from './nbr/nbr6118/anchorage'
export {
  checkBeamOpening,
  type OpeningCheckInput,
  type OpeningCheckOutput,
  type OpeningCondition,
} from './nbr/nbr6118/beamOpenings'
export {
  designRibbedSlab,
  ribbedGeometry,
  ribbedSelfWeight,
  ribFraction,
  slabShearVrd1,
  pickRibBars,
  type RibbedDesignInput,
  type RibbedDesignOutput,
  type RibbedDirectionResult,
  type RibbedGeometryInfo,
} from './nbr/nbr6118/ribbedSlab'
export {
  designLatticeSlab,
  latticeDesignation,
  latticeRibbed,
  trussLinearMass,
  type LatticeDesignOutput,
} from './nbr/nbr6118/latticeSlab'
export {
  bracingSelfWeight,
  latticeBracing,
  recommendedBracingRibs,
  type LatticeNegativeEnd,
} from './nbr/nbr6118/latticeSlab'
export { latticeDesignSpan, slabSelfWeight } from './analysis/slabWeight'
export {
  isRectangular,
  oneWaySpanStats,
  simplifyPolygon,
  simplifyPolygonMap,
} from './geometry/slabEdges'
export { beamsCrossingSlab, contourToBeamAxes, isValidContour, slabsOverlap, splitContour } from './geometry/slabContour'
export {
  slabScheme,
  supportedSlabEdges,
  type SlabCantilever,
  type SlabScheme,
  type StripSupport,
} from './geometry/slabSupport'
export { latticeSection } from './nbr/nbr6118/ribbedSlab'
export { oneWayTributaryAreas } from './geometry/slabEdges'
export { checkPunching, type PunchingInput, type PunchingOutput } from './nbr/nbr6118/punching'
export {
  designDeepBeam,
  designCorbel,
  type DeepBeamInput,
  type DeepBeamOutput,
  type CorbelInput,
  type CorbelOutput,
} from './nbr/nbr6118/deepBeam'
export {
  designWallColumn,
  type WallColumnInput,
  type WallColumnOutput,
  type WallLamina,
} from './nbr/nbr6118/wallColumn'
export { designCaisson, type CaissonInput, type CaissonResult } from './nbr/nbr6122/caisson'
export {
  designRetainingWall,
  rankineKa,
  rankineKp,
  jakyK0,
  lateralThrust,
  basePressure,
  pickWallBars,
  secondarySteel,
  suggestRetainingGeometry,
  sizeRetainingBase,
  GAMMA_WATER,
  WALL_BAR_DIAMETERS,
  type RetainingWallInput,
  type RetainingWallOutput,
  type RetainingWallKey,
  type EarthPressureState,
  type PassiveMode,
  type LateralThrust,
  type ThrustPart,
  type WallForceRow,
  type BasePressure,
  type WallSectionDesign,
  type WallMesh,
} from './geotech/retainingWall'
export {
  designRetainingWallOf,
  runRetainingWalls,
  retainingWallInput,
  retainingWallBars,
  retainingWallLength,
  retainingWallCover,
  retainingWallPlan,
  retainingWallLevelIds,
  type RetainingWallPlanSeg,
} from './design/retainingRun'
export { designRaft, type RaftInput, type RaftOutput } from './geotech/raft'
export {
  designStrapBeam,
  type StrapBeamInput,
  type StrapBeamResult,
} from './nbr/nbr6122/strapBeam'
export {
  soilModulus,
  averageModulus,
  pileCapacityAokiVelloso,
  footingSprings,
  pileCapSprings,
  pileLayout,
  boringDepth,
  type FoundationSprings,
  type PileCapacityResult,
} from './geotech/soil'

export {
  slabExtraLoads,
  slabOpeningsArea,
  slabOpeningPolygons,
  regionOpensSlab,
} from './analysis/buildModel'

export { parseDxf } from './dxf/parse'
export { writeDxf, writeDxfBytes } from './dxf/write'
export { decodeDxfBytes, decodeDxfText, dxfSafeText, encodeDxf } from './dxf/encoding'

export { buildMemorialPdf, type MemorialOptions } from './report/memorial'
export { buildRetainingWallPdf, writeRetainingWalls } from './report/retainingMemo'
export {
  MEMORIAL_DIAGRAMS,
  MEMORIAL_SECTIONS,
  type MemorialDetailOptions,
  type MemorialDetailSection,
  type MemorialDiagram,
} from './report/memorialDetail'
export { PdfDoc, encodePdfText, textWidth, wrapText, transliterate, A4 } from './report/pdf'

export { buildFormworkDrawing } from './drawing/formwork'
export { buildBeamDetailDrawing } from './drawing/beamDetail'
export { beamSupportMarks, type BeamSupportMark } from './drawing/beamSupports'
export { buildColumnDetailDrawing } from './drawing/columnDetail'
export { buildColumnElevationDrawing } from './drawing/columnElevation'
export { buildSectionCutDrawing, type SectionCutOptions } from './drawing/sectionCut'
export { buildLoadPlanDrawing } from './drawing/loadPlan'
export { buildFoundationPlanDrawing } from './drawing/foundationPlan'
export { buildFoundationDetailDrawing } from './drawing/foundationDetail'
export { buildSlabRebarDrawing } from './drawing/slabRebar'
export { foundationShape, type FoundationShape } from './design/foundationGeometry'
export { runFoundationDesign } from './design/foundationRun'
export { runMasonry } from './design/masonryRun'
export {
  checkMasonryWall,
  checkMasonryShearFlex,
  masonryPiers,
  MASONRY_EFF,

  type MasonryCheckInput,
  type MasonryCheckOutput,
} from './nbr/nbr16868/masonry'
export { modulateWall, lintelLength, BLOCK } from './nbr/nbr16868/modulation'
export { archEffect } from './nbr/nbr16868/masonry'
export { masonryWallStackLoads } from './design/masonryRun'
export { buildMasonryElevationDrawing } from './drawing/masonryElevation'
export {
  buildRetainingWallDrawing,
  retainingBarRows,
  retainingBarTag,
  retainingCheckRows,
} from './drawing/retainingWall'
export {
  SHEET_FORMATS,
  STANDARD_SCALES,
  composeSheet,
  type SheetFormat,
  type SheetInfo,
  type SheetOptions,
  type SheetResult,
} from './drawing/sheet'

export { serializeProject, parseProject, normalizeProject, ProjectParseError } from './io/serialize'
export {
  REBAR_CATEGORIES,
  REBAR_OUTLINE_CATEGORIES,
  latticeGroups,
  buildRebar3D,
  rebarPathLength,
  type RebarCategory,
  type RebarGroupName,
  type RebarGroup3D,
} from './design/rebar3d'
export { estimatedBuiltArea, runFireCheck } from './design/fireRun'
export { beamAxisPath, beamPlanOutlines, type OutlineSeg } from './geometry/beamOutline'
export {
  beamFaceOffset,
  beamOuterSide,
  beamOverhangs,
  beamSideLabel,
  type BeamAlignSide,
  type BeamFaceAlign,
} from './model/beamAlign'
export {
  planHangers,
  planTopBars,
  supportStations,
  type HangerPlan,
  type TopBarGroup,
  type TopSpanInput,
} from './design/topBars'
export {
  buildLatticeLayout,
  buildLatticeLayouts,
  scanIntervals,
  trussZigzag,
  type LatticeItem,
  type LatticeLayout,
  type LatticeNegatives,
  type LatticeOrientation,
  type LatticeRole,
  type LatticeSegment,
} from './design/latticeLayout'
