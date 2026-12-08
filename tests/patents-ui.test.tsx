import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import type { DomainModule, GameState } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { createDefaultModules } from '../src/core/foundation-modules';
import { patentId } from '../src/modules/patents';
import { PatentsPanel } from '../src/ui/patents-panel';
import { StudioPatentSelectionProvider, StudioEntryTaskProvider } from '../src/ui/studio-interaction-context';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const noAction = () => assert.fail('Inspecting a patent must not submit it.');

function render(game: GameState, mode: 'file-patent' | null = null, exact?: string) {
  return renderToStaticMarkup(
    <StudioEntryTaskProvider value={mode}><StudioPatentSelectionProvider value={exact ? { intentId: 1, kind: 'patent', patentId: exact } : null}>
      <PatentsPanel game={game} view={getGameView(game)} canAct={true} onQueue={noAction} />
    </StudioPatentSelectionProvider></StudioEntryTaskProvider>,
  );
}

test('patent workspaces show filing fees, rival interest and project licence navigation', () => {
  const researchId = 'R1';
  const lab = new NaturalBusinessCampaign(getCustomizationReadyFixture([researchId]).state, 'patents-ui');
  const filing = render(lab.state, 'file-patent');
  assert.match(filing, /Filing fee/);
  assert.match(filing, /Expires if filed next week/);
  assert.match(filing, /data-studio-review="file_patent"/);
  assert.match(filing, /Project licences/);
  lab.queue({ kind: 'file_patent', researchId }); lab.step();
  const ownId = patentId(lab.state.playerCompanyId, researchId);
  const before = canonicalStateHash(lab.state);
  const own = render(lab.state, null, ownId);
  assert.match(own, /Rival interest and terms/);
  assert.match(own, /Royalties earned/);
  assert.match(own, /Royalty and term/);
  assert.match(own, /data-studio-review="license_patent_to_rival"/);
  assert.equal(canonicalStateHash(lab.state), before);
});

test('an exact paid rival patent shows its real acquisition action', () => {
  const companyId = 'rival-atlas', researchId = 'R1';
  const plan: DomainModule = { id: 'patents-ui-rival-plan', owns: ['markets'], handlers: { plan: () => ({
    commands: [{ companyId, payload: { kind: 'file_patent', researchId } }],
  }) } };
  const queued = advanceWeek(createInitialState(), CONTENT, [...createDefaultModules(CONTENT).filter(module => !module.owns.includes('markets')), plan]);
  assert.ok(queued.accepted, queued.reason?.message);
  const next = advanceWeek(queued.state, CONTENT);
  assert.ok(next.accepted, next.reason?.message);
  const id = patentId(companyId, researchId);
  assert.ok(next.state.slices.research.patents[id]);
  const html = render(next.state, null, id);
  assert.match(html, /data-studio-review="buy_patent_licence"/);
  assert.match(html, /research staff and compute progress/);
});
