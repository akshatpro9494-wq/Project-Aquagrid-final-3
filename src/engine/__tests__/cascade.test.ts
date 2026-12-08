import { describe, expect, it } from 'vitest';
import {
  buildDependencyGraph,
  createDefaultSimulationScenario,
  makeEdgeId,
  runCascade,
  runSimulation,
} from '../index';
import { loadSeedDataset } from './testHelpers';

describe('dependency graph & outage cascade', () => {
  const seed = loadSeedDataset();
  const graph = buildDependencyGraph(seed);

  it('indexes plants, tanks, zones, and unlinked Cantonment tanks without crashing', () => {
    expect(graph.plants.size).toBe(5);
    expect(graph.tanks.size).toBe(26);
    expect(graph.zones.size).toBe(26);
    expect(graph.unlinkedTankIds).toEqual(['chaupati', 'katanga']);
    expect(graph.tanksByPlant.get('ramnagra')?.length).toBe(24);
  });

  it('cascades a Ramnagra plant outage to all 24 linked tanks and 24 zones with depths 0, 1, 2', () => {
    const result = runCascade(graph, { failedPlantIds: ['ramnagra'] });

    expect(result.provenance).toBe('MODEL_OUTPUT');
    expect(result.totals.provenance).toBe('MODEL_OUTPUT');
    expect(result.totals.affectedPlantCount).toBe(1);
    expect(result.totals.affectedTankCount).toBe(24);
    expect(result.totals.affectedZoneCount).toBe(24);
    expect(result.totals.totalPlantCapacityLostMld).toBe(120);

    expect(result.plantById['ramnagra'].depth).toBe(0);
    expect(result.plantById['ramnagra'].deficitFraction).toBe(1);
    expect(result.plantById['ramnagra'].severity).toBe(3);

    for (const tank of result.affectedTanks) {
      expect(tank.depth).toBe(1);
      expect(tank.deficitFraction).toBe(1);
      expect(tank.severity).toBeGreaterThanOrEqual(1);
      expect(tank.provenance).toBe('MODEL_OUTPUT');
    }

    for (const zone of result.affectedZones) {
      expect(zone.depth).toBe(2);
      expect(zone.explanationPaths.length).toBeGreaterThan(0);
      expect(zone.explanationPaths[0].rootCauseId).toBe('ramnagra');
      expect(zone.explanationPaths[0].explanation.en.length).toBeGreaterThan(0);
      expect(zone.explanationPaths[0].explanation.hi.length).toBeGreaterThan(0);
    }

    // Unlinked Sadar/Cantonment tanks stay unaffected by Ramnagra plant failure
    expect(result.tankById['chaupati']).toBeUndefined();
    expect(result.tankById['katanga']).toBeUndefined();
    expect(result.zoneById['zone-chaupati']).toBeUndefined();
    expect(result.zoneById['zone-katanga']).toBeUndefined();
  });

  it('handles direct failure of Cantonment tanks with plantId: null cleanly', () => {
    const result = runCascade(graph, { failedTankIds: ['chaupati'] });

    expect(result.totals.affectedPlantCount).toBe(0);
    expect(result.totals.affectedTankCount).toBe(1);
    expect(result.totals.affectedZoneCount).toBe(1);
    expect(result.tankById['chaupati'].plantId).toBeNull();
    expect(result.tankById['chaupati'].depth).toBe(0);
    expect(result.zoneById['zone-chaupati'].depth).toBe(1);
    expect(result.totals.estimatedAffectedPopulation).toBe(14500);
    expect(result.activeEdgeIds).toEqual([makeEdgeId('chaupati', 'zone-chaupati')]);
  });

  it('scales deficits, severity, and weighted population monotonically for partial plant capacity', () => {
    const factors = [1, 0.75, 0.5, 0.25, 0];
    const results = factors.map((f) =>
      runCascade(graph, { plantCapacityFactors: { ramnagra: f } }),
    );

    expect(results[0].totals.affectedZoneCount).toBe(0);

    for (let i = 1; i < results.length; i += 1) {
      const prev = results[i - 1];
      const curr = results[i];
      expect(curr.totals.totalPlantCapacityLostMld).toBeGreaterThan(
        prev.totals.totalPlantCapacityLostMld,
      );
      expect(curr.totals.deficitWeightedPopulation).toBeGreaterThan(
        prev.totals.deficitWeightedPopulation,
      );

      const prevSev = prev.zoneById['zone-medical']?.severity ?? 1;
      const currSev = curr.zoneById['zone-medical'].severity;
      expect(currSev).toBeGreaterThan(prevSev);
    }
  });

  it('supports cutting individual edges deterministically', () => {
    const edgeId = makeEdgeId('ramnagra', 'medical');
    const result = runCascade(graph, { cutEdgeIds: [edgeId] });

    expect(result.totals.affectedPlantCount).toBe(0);
    expect(result.totals.affectedTankCount).toBe(1);
    expect(result.totals.affectedZoneCount).toBe(1);
    expect(result.tankById['medical'].depth).toBe(1);
    expect(result.zoneById['zone-medical'].depth).toBe(2);
    expect(result.cutEdgeIds).toEqual([edgeId]);
    expect(result.activeEdgeIds).toContain(edgeId);
    expect(result.activeEdgeIds).toContain(makeEdgeId('medical', 'zone-medical'));
  });
});

describe('what-if outage simulator', () => {
  const seed = loadSeedDataset();
  const evalNow = '2026-12-08T11:00:00+05:30';

  it('tags scenario-impacted nodes as simulated without overwriting real incident statuses or mutating seed data', () => {
    const snapshotBefore = JSON.stringify(seed);
    const scenario = {
      ...createDefaultSimulationScenario(4),
      failedPlantIds: ['ramnagra'],
      outageHours: 36,
      tripsPerTanker: 2,
    };

    const sim = runSimulation(seed, scenario, evalNow);

    expect(JSON.stringify(seed)).toBe(snapshotBefore);
    expect(sim.provenance).toBe('MODEL_OUTPUT');
    expect(sim.summary.provenance).toBe('MODEL_OUTPUT');

    // Simulated nodes carry status: 'simulated'
    expect(sim.nodeStatuses['ramnagra'].status).toBe('simulated');
    expect(sim.nodeStatuses['medical'].status).toBe('simulated');
    expect(sim.nodeStatuses['zone-medical'].status).toBe('simulated');
    expect(sim.simulatedNodeStatuses['zone-medical']).toBe('simulated');

    // Real baseline status for Sadar Chaupati on 8 Dec 2026 morning is 'unconfirmed' and stays untouched
    expect(sim.nodeStatuses['chaupati'].status).toBe('unconfirmed');
    expect(sim.nodeStatuses['chaupati'].realStatus).toBe('unconfirmed');
    expect(sim.nodeStatuses['chaupati'].isSimulatedImpact).toBe(false);

    // Allocation conservation holds inside simulation output
    expect(sim.needWeighted.totalAllocatedL).toBeLessThanOrEqual(
      sim.needWeighted.totalAvailableSupplyL,
    );
    expect(sim.nearestFirst.totalAllocatedL).toBeLessThanOrEqual(
      sim.nearestFirst.totalAvailableSupplyL,
    );
  });

  it('produces identical results for identical inputs and supports plantCapacityPercent', () => {
    const scenario = {
      ...createDefaultSimulationScenario(6),
      plantCapacityPercent: { ramnagra: 50 },
      outageHours: 12,
      tripsPerTanker: 2,
    };

    const runA = runSimulation(seed, scenario, evalNow);
    const runB = runSimulation(seed, scenario, evalNow);

    expect(JSON.stringify(runA)).toBe(JSON.stringify(runB));
    expect(runA.tankersUsed.length).toBe(6);
    expect(runA.tankersUsed[4].provenance).toBe('SYNTHETIC');
    expect(runA.cascade.plantById['ramnagra'].capacityFactor).toBe(0.5);
  });
});
