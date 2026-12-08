import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { deserializeState } from '../src/core/index';
import { STUDIO_DESTINATIONS } from '../src/core/studio-navigation';
import type { GameState, ModelVersion } from '../src/contracts/types';
import { SLOT_IDS, isRetiredSlot } from '../src/contracts/fleet';
import { CompanyGuide } from '../src/ui/company-guide';
import { StudioMoreNavigation, StudioMoreSheet, STUDIO_PHONE_MORE_DESTINATIONS, STUDIO_PHONE_PRIMARY_DESTINATIONS } from '../src/ui/studio-more-nav';
import { dedupeSlotRequirements, getSlotRequirementChecklist, SlotRequirementChecklist } from '../src/ui/model-slot-card';
import { getFleetListRows, isIdleUntestedCheckpoint } from '../src/ui/fleet-view';
import type { FleetModelView } from '../src/ui/fleet-view';
import { StudioLockNote } from '../src/ui/studio-lock-note';
import { createPlayerOnlyState } from './fixtures/player-only';

const noAction = () => assert.fail('Rendering must not invoke an action.');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const fixture = (name: string): GameState => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  if (!loaded.ok) throw new Error(loaded.error);
  return loaded.state;
};

test('home checklist steps are wrapping cards and chapters are a separate segmented switch', () => {
  const html = renderToStaticMarkup(<CompanyGuide game={fixture('wave16-snapshot.json')} visible fleetOpen={false} disabled={false} onOpen={noAction} />);
  const header = html.match(/<header>([\s\S]*?)<\/header>/)?.[1] ?? '';
  assert.match(header, /<h2>The Company<\/h2><span class="company-guide-progress">\d+ of \d+ steps complete<\/span>/);
  const steps = [...html.matchAll(/<li><button type="button" class="company-guide-step"[^>]*>([\s\S]*?)<\/button><\/li>/g)];
  assert.ok(steps.length >= 2);
  for (const [, body] of steps) assert.match(body, /<span><strong>[^<]+<\/strong><small>[^<]+<\/small><\/span>/);
  const switcher = html.match(/<div class="company-chapter-switch" role="group" aria-label="Guided chapters">([\s\S]*?)<\/div>/)?.[1] ?? '';
  const chapters = [...switcher.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)];
  assert.ok(chapters.length >= 2);
  assert.ok(chapters.every(([, attributes]) => /aria-pressed="(true|false)"/.test(attributes) && !/company-guide-step/.test(attributes)));
  assert.equal(chapters.filter(([, attributes]) => attributes.includes('aria-pressed="true"')).length, 1);
  const css = readFileSync(new URL('../app/studio-desktop.css', import.meta.url), 'utf8');
  assert.match(css, /\.company-guide \.company-guide-step > span \{[^}]*min-width: 0/);
  assert.match(css, /\.studio-mode \.company-guide \.company-guide-step \{[^}]*white-space: normal/);
});

test('phone navigation keeps four workspaces in the bar and every other destination and utility behind More', () => {
  assert.deepEqual([...STUDIO_PHONE_PRIMARY_DESTINATIONS, ...STUDIO_PHONE_MORE_DESTINATIONS].sort(), STUDIO_DESTINATIONS.map(item => item.id).sort());
  assert.deepEqual([...STUDIO_PHONE_PRIMARY_DESTINATIONS], ['studio', 'projects', 'research', 'products']);
  const settings = [{ id: 'motion', label: 'Reduce motion', description: 'Reduced motion is off.', onSelect: noAction }];
  const sheet = (settingsOpen: boolean) => renderToStaticMarkup(<StudioMoreSheet id="more" screen="company" navigationDisabled={false} utilitiesDisabled={false} unreadCount={3} menusOpen={false}
    settingsOpen={settingsOpen} settingsItems={settings} onSelect={noAction} onAllMenus={noAction} onResults={noAction} onSave={noAction} onToggleSettings={noAction} onSetting={noAction} />);
  const closed = sheet(false);
  assert.match(closed, /role="dialog"[^>]*aria-label="More workspaces and utilities"/);
  const labels = [...closed.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map(match => textOnly(match[1]));
  assert.deepEqual(labels, ['Operations', 'Company', 'World', 'All menus', 'Results 3', 'Save', 'Settings']);
  assert.match(closed, /<button type="button"[^>]*aria-current="page"[^>]*data-destination="company"/);
  assert.match(closed, /aria-label="Open Results, 3 unreviewed"/);
  const allMenus = closed.match(/<button\b[^>]*class="studio-all-menus-toggle"[^>]*>/)?.[0] ?? '';
  assert.match(allMenus, /aria-controls="studio-menu-directory"/);
  assert.match(allMenus, /aria-expanded="false"/);
  assert.doesNotMatch(closed, /Reduce motion/);
  assert.match(sheet(true), /aria-label="Settings and utilities"[\s\S]*Reduce motion/);

  const bar = (unreadCount: number) => renderToStaticMarkup(<StudioMoreNavigation screen="studio" navigationDisabled={false} utilitiesDisabled={false} unreadCount={unreadCount}
    menusOpen={false} settingsItems={settings} onSelect={noAction} onAllMenus={noAction} onResults={noAction} onSave={noAction} />);
  const withUnread = bar(4);
  assert.match(withUnread, /class="studio-more-toggle" aria-expanded="false"[^>]*aria-label="More, 4 unreviewed results"/);
  assert.match(withUnread, /<small class="studio-more-badge" aria-hidden="true">4<\/small>/);
  assert.doesNotMatch(withUnread, /role="dialog"/);
  assert.doesNotMatch(bar(0), /studio-more-badge/);

  const css = readFileSync(new URL('../app/studio-desktop-chrome.css', import.meta.url), 'utf8');
  const phone = css.slice(css.indexOf('/* Phone chrome'));
  assert.match(phone, /\.studio-mode \.studio-more-nav \{ display: none; \}/);
  for (const id of STUDIO_PHONE_MORE_DESTINATIONS) assert.match(phone, new RegExp(`\\[data-prefetch-destination="${id}"\\]`));
  assert.match(phone, /\.studio-sidebar > :is\(\.studio-utilities, \.studio-favorites\) \{ display: none; \}/);
});

test('slot requirements render as a met or unmet checklist and name each requirement kind once', () => {
  const game = createPlayerOnlyState();
  for (const slotId of SLOT_IDS.filter(id => !isRetiredSlot(id))) {
    const items = getSlotRequirementChecklist(game, slotId, []);
    assert.equal(new Set(items.map(item => item.label)).size, items.length, slotId);
  }
  // Service monitor needs a discovery and an evaluation suite that share the name Behavior cases.
  const monitor = getSlotRequirementChecklist(game, 'service-monitor', []);
  assert.deepEqual(monitor.map(item => item.key), ['research:R1A', 'held-out', 'suite:behavior-cases-1']);
  assert.ok(monitor.every(item => !item.met));
  assert.match(monitor[0].label, /Behavior cases discovery/);
  assert.match(monitor[2].label, /Behavior cases evaluation/);
  const support = getSlotRequirementChecklist(game, 'support-agent', []);
  assert.match(support.find(item => item.key.startsWith('install:'))?.label ?? '', /Action receipts application/);

  const duplicate = { key: 'suite:a', label: 'Run the Behavior cases evaluation on the exact version', href: '#models', met: false };
  assert.deepEqual(dedupeSlotRequirements([duplicate, { ...duplicate, key: 'suite:b' }]), [duplicate]);

  const html = renderToStaticMarkup(<SlotRequirementChecklist slotName="Service monitor" items={[{ ...monitor[0], met: true }, ...monitor.slice(1)]} />);
  assert.match(html, /Requirements <small>1 of 3 met<\/small>/);
  assert.match(html, /<ul aria-label="Service monitor requirements">/);
  const rows = [...html.matchAll(/<li data-met="(true|false)">([\s\S]*?)<\/li>/g)];
  assert.equal(rows.length, 3);
  assert.match(rows[0][2], /<svg[^>]*aria-hidden="true"[\s\S]*<span class="visually-hidden">Met: <\/span><a href="#research">/);
  assert.ok(rows.slice(1).every(row => row[1] === 'false' && row[2].includes('<span class="visually-hidden">Not met: </span>')));
});

test('Fleet hides idle untested checkpoints unless asked and lists working models first', () => {
  const model = (id: string, status: ModelVersion['status']) => ({ id, name: id, status }) as ModelVersion;
  const details = (patch: Partial<FleetModelView['details']> = {}) => ({ working: false, reports: [], assignments: [], retiredAssignments: [], offers: [], routes: [], agents: [], canaries: [], ...patch }) as unknown as FleetModelView['details'];
  const views: FleetModelView[] = [
    { model: model('idle-evaluated', 'evaluated'), details: details({ reports: [{ id: 'r1' }] as never }) },
    { model: model('idle-checkpoint', 'checkpoint'), details: details() },
    { model: model('tested-checkpoint', 'checkpoint'), details: details({ reports: [{ id: 'r2' }] as never }) },
    { model: model('assigned-checkpoint', 'checkpoint'), details: details({ assignments: [{ id: 'a', slotId: 'data-curator' }] as never }) },
    { model: model('working-released', 'released'), details: details({ working: true }) },
  ];
  assert.deepEqual(views.filter(isIdleUntestedCheckpoint).map(view => view.model.id), ['idle-checkpoint']);
  const ids = (filters: Partial<Parameters<typeof getFleetListRows>[1]>) => getFleetListRows(views, { workingOnly: false, showCheckpoints: false, query: '', ...filters }).map(view => view.model.id);
  assert.deepEqual(ids({}), ['working-released', 'idle-evaluated', 'tested-checkpoint', 'assigned-checkpoint']);
  assert.deepEqual(ids({ showCheckpoints: true }), ['working-released', 'idle-evaluated', 'idle-checkpoint', 'tested-checkpoint', 'assigned-checkpoint']);
  assert.deepEqual(ids({ workingOnly: true }), ['working-released']);
  assert.deepEqual(ids({ query: 'TESTED' }), ['tested-checkpoint']);
});

test('every locked banner is one line: the lock icon beside its reason', () => {
  const html = renderToStaticMarkup(<StudioLockNote status>Act IV opens when Act III is complete.</StudioLockNote>);
  assert.match(html, /^<p class="studio-navigation-lock-note" role="status"><svg[^>]*aria-hidden="true"[\s\S]*<\/svg><span>Act IV opens when Act III is complete\.<\/span><\/p>$/);
  const css = readFileSync(new URL('../app/studio-navigation.css', import.meta.url), 'utf8');
  assert.match(css, /\.studio-navigation-lock-note \{ display: flex; align-items: center;/);
});
