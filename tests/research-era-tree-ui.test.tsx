import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import type { EraId } from '../src/contracts/research-eras';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { STUDIO_MENU_ENTRIES } from '../src/core/studio-menu-catalog';
import { graphLayout, visibleResearchEdges, windowResearchMap } from '../src/ui/research-map';
import { getStudioResearchPrerequisiteChain, getStudioResearchTreeNodes, StudioResearchTree } from '../src/ui/studio-research-tree';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Viewing an era must not schedule anything.');
const renderEra = (era: EraId) => renderToStaticMarkup(<StudioResearchTree game={createPlayerOnlyState()} canAct={false} onQueue={noAction} onOpenPanel={noAction} selection={{ intentId: 1, era }} />);

test('seven eras remain inspectable, and the locked era card links to real requirements', () => {
  const html = renderEra(3);
  assert.match(html, /1 Foundations/);
  assert.match(html, /2 Industrial AI/);
  assert.match(html, /3 General intelligence/);
  // Every era is real: a locked era names the milestone that opens it instead of a release.
  assert.doesNotMatch(html, /Arrives in/);
  assert.match(html, /7 Beyond the frontier<\/strong><small>0 \/ \d+ researched · Locked<\/small><small>Needs Planetary intelligence milestone/);
  assert.match(html, /data-era-gate="frontier2"/);
  assert.match(html, /No paid frontier report/);
  assert.match(html, /H2 fabric site/);
  assert.match(html, /href="#models\/frontier-evaluation"/);
  assert.match(html, /href="#lab-projects\/era-sized\/2"/);
  assert.match(html, /href="#infrastructure"/);
  const future = renderEra(7);
  assert.match(future, /data-era-gate="frontier6"/);
  assert.match(future, /Opens era 7: Beyond the frontier/);
  assert.match(future, /Own chip designs installed/);
  assert.match(future, /href="#lab-projects\/era-sized\/6"/);
  // Era 7 now has real discoveries: a locked era can be inspected, but its funding control stays disabled.
  const starts = future.match(/<button[^>]*data-studio-review="start_research"[^>]*>/g) ?? [];
  assert.ok(starts.length > 0 && starts.every(button => / disabled=""/.test(button)));
});

test('per-era map deduplicates earlier prerequisites and preserves visible highlighted dependency edges', () => {
  const all = getStudioResearchTreeNodes(createPlayerOnlyState()).map(node => ({ ...node, requires: node.definition.requires }));
  const era2 = all.filter(node => node.era === 2);
  const era2Layout = graphLayout(era2, 5, 2, false, all);
  const stubs = era2Layout.ordered.filter(node => era2Layout.positions.get(node.id)?.stub);
  assert.ok(stubs.length > 0);
  const wanted = new Set(era2.flatMap(node => node.requires).filter(id => all.find(node => node.id === id)?.era === 1));
  assert.deepEqual(new Set(stubs.map(node => node.id)), wanted);
  assert.equal(stubs.length, wanted.size);
  const rows = all.filter(node => node.era === 1);
  const layout = graphLayout(rows, 5, 1, false, all);
  const path = new Set(['R4C', ...getStudioResearchPrerequisiteChain(all, 'R4C').map(node => node.id)]);
  const earlier = layout.positions.get('R4')!, target = layout.positions.get('R4C')!;
  const window = windowResearchMap(layout, { left: 0, right: layout.canvasWidth, top: earlier.y, bottom: target.y + target.height });
  const secondEdge = visibleResearchEdges(layout, window, path, 'R4C').find(edge => edge.from === 'R4' && edge.to === 'R4C');
  assert.equal(secondEdge?.className, 'is-selected is-unmet');
});

test('a 250-node overview reaches every node through capped windows and lays out within 10 ms', () => {
  const catalogue = Array.from({ length: 250 }, (_, i) => ({
    id: String(i), name: 'Method ' + i, era: (1 + Math.floor(i / 50)) as EraId, lane: i % 5,
    requires: i > 4 ? [String(i - 5)] : [], status: 'locked',
  }));
  const batch = () => graphLayout(catalogue, 5, 'all', true);
  batch();
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now(); batch(); return performance.now() - start;
  }).sort((a, b) => a - b);
  assert.ok(samples[2] < 10, 'Median in milliseconds: ' + samples[2]);
  const layout = batch(), seen = new Set<string>();
  assert.equal(layout.sections.length, 5);
  for (let top = 0; top < layout.canvasHeight; top += 600) {
    const nodes = windowResearchMap(layout, { left: 0, right: layout.canvasWidth, top, bottom: top + 600 });
    assert.ok(nodes.length <= 120);
    for (const node of nodes) seen.add(node.id);
  }
  assert.equal(seen.size, catalogue.length);
  assert.ok(windowResearchMap(layout, { left: 0, right: layout.canvasWidth, top: 0, bottom: layout.canvasHeight }).length <= 120);
  assert.equal(layout.positions.get('249')?.width, 120);
});

test('Era and IP hashes use the existing canonical workspaces and keep exact record identities', () => {
  assert.deepEqual(resolveStudioHash('#research-era/3'), { screen: 'research', panel: null, intent: { kind: 'research-era', era: 3 } });
  assert.deepEqual(resolveStudioHash('#technology/frontier2'), { screen: 'research', panel: null, intent: { kind: 'research-method', researchId: 'frontier2' } });
  assert.deepEqual(resolveStudioHash('#trial/trial%3A8'), { screen: 'projects', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', trialId: 'trial:8' } });
  assert.deepEqual(resolveStudioHash('#patent/patent%3Aplayer%3Aarch3'), { screen: 'research', panel: 'patents-licensing', intent: { kind: 'patent', patentId: 'patent:player:arch3' } });
  assert.deepEqual(resolveStudioHash('#consortiums'), { screen: 'research', panel: 'consortiums' });
  assert.equal(resolveStudioHash('#research-era/8'), null);
  assert.equal(resolveStudioHash('#trial/'), null);
  assert.ok(CONTENT.research.some(row => row.id === 'frontier2'));
  assert.ok(STUDIO_MENU_ENTRIES.find(entry => entry.id === 'panel:sandboxes-trials')?.keywords.includes('replication'));
  assert.ok(STUDIO_MENU_ENTRIES.find(entry => entry.id === 'panel:patents-licensing')?.keywords.includes('royalty'));
});
