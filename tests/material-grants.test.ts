import test from 'node:test';
import assert from 'node:assert/strict';
import type { MaterialRequest } from '../src/contracts/supply';
import type { DomainModule, ResourceFrame } from '../src/contracts/types';
import { createInitialState } from '../src/core/engine';
import { collectResourceResult } from '../src/core/resources';

test('material grants require a complete reservation and an exact inventory debit', () => {
  const state = createInitialState();
  const companyId = state.playerCompanyId;
  const request: MaterialRequest = { id: 'materials-site-a', companyId, region: 'africa', kind: 'kits', quantity: 2, priority: 10, consumerId: 'site-a' };
  const key = `${companyId}:africa:kits`;
  state.slices.industry.supply = { openedWeek: state.week, markets: {}, shipments: {}, departures: [], events: [], companies: {}, stocks: {
    [key]: { companyId, region: request.region, kind: request.kind, units: 3, purchased: 3, extracted: 0, shippedIn: 0, shippedOut: 0, consumed: 0 },
  } };
  const compute: DomainModule = { id: 'compute', owns: ['compute'], handlers: {} };
  const industry: DomainModule = { id: 'industry', owns: ['industry'], handlers: {} };
  const frame: ResourceFrame = { requests: [], computeGrants: [], staffGrants: [] };
  collectResourceResult(frame, compute, { materialRequests: [request] }, 'request', state);
  const grant = { requestId: request.id, quantity: request.quantity };
  assert.throws(() => collectResourceResult(frame, compute, { materialGrants: [grant] }, 'grant', state), /may grant materials/);
  assert.throws(() => collectResourceResult(frame, industry, { materialGrants: [{ ...grant, quantity: 1 }] }, 'grant', state), /entire request/);
  assert.throws(() => collectResourceResult(frame, industry, { materialGrants: [grant] }, 'grant', state), /exact company and regional inventory/);
  assert.equal(frame.materialGrants, undefined);

  const updated = structuredClone(state.slices.industry);
  const stock = updated.supply!.stocks[key];
  stock.units -= grant.quantity;
  stock.consumed += grant.quantity;
  collectResourceResult(frame, industry, { materialGrants: [grant], updates: { industry: updated } }, 'grant', state);
  assert.deepEqual(frame.materialGrants, [grant]);
  assert.equal(state.slices.industry.supply.stocks[key].units, 3);
});
