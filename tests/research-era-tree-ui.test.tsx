import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import type { EraId } from '../src/contracts/research-eras';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { STUDIO_MENU_ENTRIES } from '../src/core/studio-menu-catalog';
import { StudioResearchTree } from '../src/ui/studio-research-tree';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Viewing an era must not schedule anything.');
const renderEra = (era: EraId) => renderToStaticMarkup(<StudioResearchTree game={createPlayerOnlyState()} canAct={false} onQueue={noAction} onOpenPanel={noAction} selection={{ requestId: 1, era }} />);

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

test('Era and IP hashes use the existing canonical workspaces and keep exact record identities', () => {
  assert.deepEqual(resolveStudioHash('#research-era/3'), { screen: 'research', panel: null, intent: { kind: 'research-era', era: 3 } });
  assert.deepEqual(resolveStudioHash('#technology/frontier2'), { screen: 'research', panel: null, intent: { kind: 'research-method', researchId: 'frontier2' } });
  assert.deepEqual(resolveStudioHash('#trial/trial%3A8'), { screen: 'research', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', trialId: 'trial:8' } });
  assert.deepEqual(resolveStudioHash('#patent/patent%3Aplayer%3Aarch3'), { screen: 'research', panel: 'patents-licensing', intent: { kind: 'patent', patentId: 'patent:player:arch3' } });
  assert.deepEqual(resolveStudioHash('#consortiums'), { screen: 'research', panel: 'consortiums' });
  assert.equal(resolveStudioHash('#research-era/8'), null);
  assert.equal(resolveStudioHash('#trial/'), null);
  assert.ok(CONTENT.research.some(row => row.id === 'frontier2'));
  assert.ok(STUDIO_MENU_ENTRIES.some(entry => entry.keywords.includes('replication')), 'Trial methods stay searchable.');
  assert.ok(STUDIO_MENU_ENTRIES.find(entry => entry.id === 'panel:patents-licensing')?.keywords.includes('royalty'));
});
