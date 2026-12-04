import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../../src/content/catalog';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import { deserializeState } from '../../src/core/snapshot';
import { chipDesignId, hasShippedChipBuyerOrder } from '../../src/modules/chips';
import { NaturalBusinessCampaign } from './wave5-business';

export const FACTORY_MODEL_ID = 'model-expansion11-budget-command-271';
export const FACTORY_REPORT_ID = 'report-evaluation-expansion11-budget-command-274';
export const FACTORY_REVIEW = { kind: 'start_sandbox_run' as const, modelId: FACTORY_MODEL_ID, environmentId: 'factory', reviewLevel: 4 as const };

export function loadFactoryCampaign() {
  const directory = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests', 'fixtures');
  const loaded = deserializeState(readFileSync(join(directory, 'expansion13-alpha12-factory-ready.json'), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.equal(loaded.state.week, 331);
  const lab = new NaturalBusinessCampaign(loaded.state, 'expansion13-factory');
  lab.autoCapacity = true;
  lab.privateServingCU = 4;
  lab.privateMemoryMU = 10;
  lab.workshopMemoryMU = 16;
  lab.developmentCU = 8;
  lab.researchCU = 12;
  return lab;
}

/** A paid Era 3 model from the alpha.12 garage campaign funds and qualifies a real fab. */
export function prepareFactoryCampaign(observe: (stage: string, lab: NaturalBusinessCampaign) => void = () => {}) {
  const lab = loadFactoryCampaign(), owner = lab.state.playerCompanyId;
  const discover = (id: string) => {
    if (lab.research.includes(id)) return;
    const definition = CONTENT.research.find(item => item.id === id);
    assert.ok(definition?.implemented, 'Missing discovery ' + id);
    for (const prerequisite of definition.requires) discover(prerequisite);
    lab.discover(id);
  };
  lab.founder('infrastructure');
  const siteId = 'facility-' + lab.queue({ kind: 'start_facility' });
  lab.step();
  discover('R7');
  if (!lab.research.includes('R16')) {
    lab.queue({ kind: 'start_research', researchId: 'R16' });
    lab.step();
    lab.hire('hardware', 2);
    lab.until(() => lab.research.includes('R16'), 18, 'paid Chip feasibility');
  }
  const spec = { architecture: 'dense', target: 'inference', memory: 'balanced' } as const;
  const designId = chipDesignId(owner, spec);
  lab.queue({ kind: 'start_chip_design', name: 'Factory reference chip', spec });
  lab.until(state => state.slices.compute.chipDesigns[designId]?.status === 'design-ready', 16, 'paid chip design');
  lab.queue({ kind: 'start_chip_prototype', designId, modelId: FACTORY_MODEL_ID });
  lab.until(state => state.slices.compute.chipDesigns[designId]?.status === 'validated', 16, 'paid compatible prototype');
  lab.queue({ kind: 'accept_hardware_order', buyerId: 'relay-edge', designId, foundry: 'express' });
  for (let index = 0; index < 36 && lab.state.slices.compute.facilities[siteId].status !== 'active'; index++) {
    const site = lab.state.slices.compute.facilities[siteId];
    if (site.status === 'building' && !site.stages[site.stageIndex].paidCents) lab.queue({ kind: 'fund_facility_stage', facilityId: siteId });
    lab.step();
  }
  assert.equal(lab.state.slices.compute.facilities[siteId].status, 'active');
  lab.until(state => hasShippedChipBuyerOrder(state), 12, 'paid accelerator sale and shipment');
  observe('owned-site-and-chip', lab);
  discover('IND2');
  observe('pilot-ready-to-build', lab);
  const fabId = 'fab-' + lab.queue({ kind: 'build_fab', type: 'pilot', siteId, name: 'Copper pilot line' });
  lab.step();
  discover('IND7');
  lab.until(state => state.slices.industry.fabs[fabId].status === 'active', 16, 'paid commissioned pilot fab');
  assert.ok(lab.fleet.allocation.development >= 4 * U);
  observe('factory-and-fab-ready', lab);
  return { lab, fabId, siteId, designId };
}
