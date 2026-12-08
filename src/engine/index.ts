export { HOURS_72_MS, deriveStatus } from './status';

export {
  buildDependencyGraph,
  computeSeverityFromDeficit,
  makeEdgeId,
  runCascade,
  type AffectedPlantNode,
  type AffectedTankNode,
  type AffectedZoneNode,
  type CascadeDisruptions,
  type CascadeResult,
  type CascadeTotals,
  type DependencyGraph,
  type EdgeCutRef,
  type IndexedEdge,
  type NodeType,
  type RootCausePath,
  type RootCauseType,
} from './cascade';

export {
  DEFAULT_TARGET_LITRES_PER_PERSON,
  allocateNearestFirst,
  allocateNeedWeighted,
  allocateTankers,
  buildAllocationZoneInputs,
  computeDurationFactor,
  computeZonePriority,
  haversineDistanceKm,
  type AllocatableZone,
  type AllocationResult,
  type AllocationStrategy,
  type AllocationZoneInput,
  type CoordinatesNullable,
  type DispatchLogEntry,
  type PriorityBreakdown,
  type PriorityFormulaInput,
  type TankerAllocationInput,
  type TankerAllocationPair,
  type ZoneAllocation,
} from './allocation';

export {
  auditFairness,
  computeGini,
  computeStrategyFairnessMetrics,
  type FairnessAuditResult,
  type FairnessDeltas,
  type FairnessInsight,
  type FairnessInsightKey,
  type StrategyFairnessMetrics,
} from './fairness';

export {
  createDefaultSimulationScenario,
  runSimulation,
  type NormalizedSimulationScenario,
  type SimulatedDisplayStatus,
  type SimulatedNodeState,
  type SimulationResult,
  type SimulationScenario,
  type SimulationSummary,
} from './simulator';

export {
  RAMNAGRA_SECOND_LEAK_INCIDENT_ID,
  RAMNAGRA_VALVE_INCIDENT_ID,
  getReplayFrameAt,
  getReplayFrames,
  type ReplayFrame,
  type ReplayPhase,
  type ReplayPopulationEstimate,
} from './replay';

export {
  DEFAULT_HOUSEHOLD_WATER_INPUT,
  EMERGENCY_WATER_NORMS,
  calculateHouseholdWater,
  type ConservationTip,
  type ConservationTipKey,
  type HouseholdReserveStatus,
  type HouseholdWaterBreakdown,
  type HouseholdWaterInput,
  type HouseholdWaterResult,
  type NormalizedHouseholdWaterInput,
} from './calculator';

export {
  computeResilienceScores,
  type HeatmapIntensityTier,
  type NodeResilienceScore,
  type ResilienceFactor,
  type ResilienceFactorKey,
  type ResilienceReport,
  type ResilienceSummary,
} from './resilience';

export {
  STALE_REFRESH_THRESHOLD_HOURS,
  computeDataFreshness,
  computeForecast,
  type ConfidenceBand,
  type DisruptionRiskLevel,
  type ForecastReport,
  type NodeForecast,
  type ProvenanceMix,
  type UncertaintyReason,
  type UncertaintyReasonKey,
} from './forecast';

export {
  CITIZEN_REPORTS_STORAGE_KEY,
  CITIZEN_REPORT_CATEGORIES,
  MAX_REPORT_NOTE_LENGTH,
  appendCitizenReport,
  clearCitizenReports,
  createCitizenReport,
  isCitizenReportCategory,
  isCitizenReportSeverity,
  isValidCitizenReportRecord,
  loadCitizenReports,
  removeCitizenReport,
  saveCitizenReports,
  validateCitizenReportInput,
  type CitizenReport,
  type CitizenReportCategory,
  type CitizenReportDraft,
  type CitizenReportField,
  type CitizenReportSeverity,
  type CitizenReportValidationError,
  type CitizenReportValidationResult,
  type CreateCitizenReportResult,
  type StorageLike,
} from './reports';

export {
  getSyntheticDemoReports,
  groupCitizenReports,
  type ClusterConfidenceHint,
  type ClusterReportProvenance,
  type ClusterableReport,
  type ReportCluster,
  type ReportClusterMember,
  type ReportGroupingSummary,
} from './reportGrouping';

export {
  DIARY_PRESSURE_LEVELS,
  DIARY_VISUAL_NOTES,
  MAX_DIARY_NOTE_LENGTH,
  WATER_DIARY_STORAGE_KEY,
  appendWaterDiaryEntry,
  clearWaterDiary,
  computeDiaryContinuityStats,
  createWaterDiaryEntry,
  escapeCsvCell,
  exportDiaryToCsv,
  exportDiaryToJson,
  isDiaryPressure,
  isDiaryVisualNote,
  isValidWaterDiaryEntry,
  loadWaterDiary,
  removeWaterDiaryEntry,
  saveWaterDiary,
  validateWaterDiaryInput,
  type CreateWaterDiaryResult,
  type DiaryContinuityStats,
  type DiaryPressure,
  type DiaryVisualNote,
  type WaterDiaryDraft,
  type WaterDiaryEntry,
  type WaterDiaryField,
  type WaterDiaryValidationError,
} from './diary';

export {
  estimateZoneRecoveryWindow,
  simulateRecoveryTimeline,
  type CitizenZoneRecoveryEstimate,
  type RecoveryMilestone,
  type RecoveryStageKey,
  type RecoveryTimelineResult,
  type TankRefillStep,
  type ZoneRecoveryWindow,
} from './recovery';

export {
  isSafeHttpUrl,
  validateIncidentRecord,
  validateIncidentsDataset,
  validateMetaInfo,
  type DatasetValidationResult,
  type ValidationIssue,
} from './dataValidator';
