import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/core/engine';
import { serializeState } from '../src/core/snapshot';
import { freezeDeep } from '../src/core/canonical';
import { getStudioDestinationForPanel, getStudioScreenTarget, resolveStudioHash } from '../src/core/studio-navigation';
import { STUDIO_PANEL_TITLES, STUDIO_TASKS, resolveStudioIntent } from '../src/core/studio-tasks';
import { STUDIO_MENU_ENTRIES, STUDIO_MENU_GROUPS, findStudioMenuEntries, getStudioActiveMenuResult, getStudioMenuResult,
  getStudioWorkspaceMenuSections, isRetainableStudioMenuResult, rankStudioMenuResults } from '../src/core/studio-menu-catalog';

test('directory has one canonical row per feature while every panel and task name remains searchable', () => {
  assert.equal(new Set(STUDIO_MENU_ENTRIES.map(entry => entry.id)).size, STUDIO_MENU_ENTRIES.length);
  assert.equal(new Set(STUDIO_MENU_ENTRIES.map(entry => entry.label)).size, STUDIO_MENU_ENTRIES.length);
  assert.ok(STUDIO_MENU_ENTRIES.every(entry => entry.target.kind !== 'task'), 'Task shortcuts do not repeat destination rows');
  for (const id of ['task:train-model', 'panel:development-plans', 'panel:research', 'panel:compute', 'panel:compute-costs', 'panel:capacity-forecast']) {
    assert.equal(STUDIO_MENU_ENTRIES.some(entry => entry.id === id), false, id + ' belongs to a canonical feature');
  }
  for (const label of Object.values(STUDIO_PANEL_TITLES)) assert.ok(findStudioMenuEntries({ query: label }).length, label);
  for (const task of Object.values(STUDIO_TASKS)) assert.ok(findStudioMenuEntries({ query: task.title }).length, task.title);
  assert.ok(STUDIO_MENU_ENTRIES.every(entry => entry.label.trim() && entry.description.trim() && entry.keywords.trim()));
  assert.ok(STUDIO_MENU_ENTRIES.every(entry => STUDIO_MENU_GROUPS.some(group => group.id === entry.workspace)));
});

test('feature links and contextual shortcuts preserve their exact owners without scheduling work', () => {
  const game = createInitialState(), before = serializeState(game);
  freezeDeep(game);
  for (const entry of STUDIO_MENU_ENTRIES) {
    for (const target of [entry.target, ...entry.actions.map(action => action.target)]) {
      if (target.kind === 'task') {
        assert.deepEqual(resolveStudioIntent(game, target), { ok: true, panel: STUDIO_TASKS[target.task].owner, task: target.task }, entry.id);
      } else if (target.kind === 'panel') {
        const route = resolveStudioHash('#' + target.panel);
        // '#research' deliberately opens the Discoveries tree, which is a screen without a panel.
        // The Intelligence shortcut opens its exact Market tab without starting a task.
        if (target.panel === 'rival-intelligence') {
          const intent = { kind: 'world-intelligence' } as const;
          assert.deepEqual(route, { screen: 'products', panel: 'market', intent }, entry.id);
          assert.deepEqual(resolveStudioIntent(game, intent), { ok: true, panel: 'market', target: intent }, entry.id);
        } else {
          assert.deepEqual(route, { screen: getStudioDestinationForPanel(target.panel), panel: target.panel === 'research' ? null : target.panel }, entry.id);
        }
      } else if (target.kind === 'screen') {
        assert.equal(getStudioScreenTarget(target.screen).screen, entry.workspace);
      } else if (target.kind === 'utility') {
        assert.equal(entry.id, 'utility:' + target.utility);
        assert.equal(entry.workspace, 'projects');
      } else {
        assert.equal(entry.id, 'panel:data');
        assert.equal(Object.keys(target).length, 1, 'The catalog action only navigates');
        continue;
      }
      if(target.kind==='panel'&&target.market){
        assert.equal(target.panel,'customer-briefs');
        assert.deepEqual(Object.keys(target).sort(),['kind','market','marketView','panel']);
        assert.equal(resolveStudioHash('#global-markets/'+target.market)?.marketRegion,target.market);
      }else assert.equal(Object.keys(target).length, 2, 'Directory targets contain navigation only');
    }
  }
  assert.equal(serializeState(game), before);
});

test('ordinary action phrases find the canonical feature rather than duplicate menu and task results', () => {
  const cases = [
    ['buy data', 'panel:data'], ['custom model', 'panel:lab-projects'], ['training bench', 'panel:lab-projects'],
    ['test station', 'panel:models'], ['long-context', 'panel:models'], ['multimodal', 'panel:models'],
    ['hire specialist', 'panel:people'], ['rollback', 'panel:product'], ['release desk', 'panel:product'], ['billing', 'panel:product'], ['developer api', 'panel:product'], ['save backup', 'panel:save'],
    ['development plans', 'screen:projects'], ['research pathways', 'screen:research'], ['research catalog', 'screen:research'],
  ];
  for (const [query, id] of cases) assert.ok(findStudioMenuEntries({ query }).some(entry => entry.id === id), query);
  for (const query of ['allocate compute', 'rent or release compute', 'plan people and compute', 'compute costs', 'capacity forecast', 'compute rack']) {
    assert.deepEqual(findStudioMenuEntries({ query }).map(entry => entry.id), ['panel:capacity'], query);
  }
  for (const query of ['systems experiment', 'experiments', 'efficient systems', 'persistent systems', 'verified systems', 'accreditation']) {
    assert.ok(findStudioMenuEntries({ query }).some(entry => entry.id === 'panel:accreditation'), query);
  }
  for (const query of ['research programs', 'architecture research', 'architecture program', 'technology trial', 'research applications']) {
    assert.ok(findStudioMenuEntries({ query }).some(entry => entry.id === 'screen:research'), query);
  }
  for (const query of ['sandbox', 'fab qualification']) assert.ok(findStudioMenuEntries({ query }).some(entry => entry.id === 'panel:fleet'), query);
  assert.ok(findStudioMenuEntries({ query: 'ai staff' }).some(entry => entry.id === 'panel:people'));
  assert.deepEqual(findStudioMenuEntries({ query: 'experiments' }).map(entry => entry.id), ['panel:accreditation']);
  assert.deepEqual(findStudioMenuEntries({ query: '  MODEL   custom ' }), findStudioMenuEntries({ query: 'custom model' }));
  assert.deepEqual(findStudioMenuEntries({ query: 'no-such-feature-39751' }), []);
});

test('workspace filtering keeps programs and locked report shortcuts discoverable in their canonical home', () => {
  const before = JSON.stringify(STUDIO_MENU_ENTRIES);
  assert.deepEqual(findStudioMenuEntries(), STUDIO_MENU_ENTRIES);
  const research = findStudioMenuEntries({ workspace: 'research' });
  assert.ok(findStudioMenuEntries({ workspace: 'projects' }).some(entry => entry.id === 'panel:model-challenges'), 'Challenges moved to Projects › Models');
  for (const id of ['screen:research', 'panel:synthetic-data']) assert.ok(research.some(entry => entry.id === id), id);
  for (const id of ['panel:research-programs', 'panel:applied-research', 'panel:sandboxes-trials']) assert.equal(research.some(entry => entry.id === id), false, id + ' is part of Discoveries');
  const discoveries = research.find(entry => entry.id === 'screen:research')!;
  assert.ok(discoveries.actions.some(action => action.target.kind === 'task' && action.target.task === 'architecture-research'));
  assert.ok(discoveries.actions.some(action => action.target.kind === 'task' && action.target.task === 'technology-trial'));
  const accreditation = findStudioMenuEntries({ workspace: 'products' }).find(entry => entry.id === 'panel:accreditation')!;
  assert.ok(accreditation.actions.some(action => action.target.kind === 'task' && action.target.task === 'research-program'));
  const capacity = findStudioMenuEntries({ workspace: 'operations', query: 'compute costs' });
  assert.deepEqual(capacity.map(entry => entry.id), ['panel:capacity']);
  assert.deepEqual(capacity[0].actions.map(action => action.panel), ['compute', 'capacity-forecast', 'compute-costs']);
  assert.deepEqual(findStudioMenuEntries({ workspace: 'company', query: 'compute costs' }), []);
  assert.equal(JSON.stringify(STUDIO_MENU_ENTRIES), before, 'Searching does not mutate the catalog');
});

test('the section tabs use the same canonical entries as the directory in the approved order', () => {
  const expected = {
    projects: [['Work queue', 'Work queue'], ['Data', 'Datasets'], ['Develop', 'Develop a model'],
      ['Models', 'Models', 'Compare models & data', 'Where models work', 'Deployment variants', 'Certification exams']],
    research: [['Discoveries', 'Discoveries'], ['Data generation', 'Synthetic data'], ['Partnerships', 'Patents & licensing', 'Consortiums']],
    products: [['Offers', 'Offers'], ['Customers & contracts', 'Customer briefs', 'Business customers', 'Agent workflows', 'Public tenders', 'Accreditation'], ['Market', 'Market & rivals']],
    operations: [['Team', 'Team'], ['Capacity', 'Capacity', 'Cloud capacity sales'], ['Sites & power', 'Racks & facilities', 'Sites & regions', 'Region map', 'Energy', 'Hardware reliability', 'Campus'],
      ['Silicon', 'Chips & networking', 'Owned fabs', 'Supply chain']],
    company: [['Finances', 'Finances & company'], ['Goals', 'Chapters & ambitions'], ['Reputation', 'Public trust', 'Journal']],
    world: [['Jurisdictions', 'Governments & law'], ['Safety', 'Safety & containment', 'Crisis response']],
  } as const;
  for (const screen of Object.keys(expected) as (keyof typeof expected)[]) {
    const sections = getStudioWorkspaceMenuSections(screen);
    assert.deepEqual(sections.map(section => [section.label, ...section.entries.map(entry => entry.label)]), expected[screen]);
    assert.equal(new Set(sections.flatMap(section => section.entries.map(entry => entry.id))).size,
      findStudioMenuEntries({ workspace: screen }).filter(entry => entry.target.kind !== 'utility').length);
    for (const section of sections) for (const entry of section.entries) {
      assert.equal(entry.workspace, screen);
      assert.equal(getStudioMenuResult(entry.id)?.entry, entry);
      assert.equal(getStudioMenuResult(entry.id)?.groupLabel, section.label);
      assert.equal(entry.section?.id, section.id);
    }
  }
  assert.deepEqual(getStudioWorkspaceMenuSections('campus'), getStudioWorkspaceMenuSections('operations'));
  assert.deepEqual(getStudioWorkspaceMenuSections('studio'), []);
});

test('search ranks the exact utility, feature or shortcut and retains old hardware wording', () => {
  const phrases = [
    ['Results', 'utility:results'], ['queued changes', 'utility:queued-changes'], ['hardware upkeep', 'panel:reliability'],
    ['maintain your hardware', 'panel:reliability'], ['evaluate a model', 'task:evaluate-model'], ['hire staff', 'task:hire-staff'],
    ['capacity forecast', 'panel:capacity-forecast'], ['compute costs', 'panel:compute-costs'], ['allocate compute', 'panel:compute'],
    ['capacity', 'panel:capacity'], ['basic chat', 'panel:product'], ['license a patent', 'task:license-patent'],
    ['rival intelligence', 'panel:rival-intelligence'],
    ['buy data', 'data-catalog'], ['Data catalog', 'data-catalog'],
    ['automatic evaluation', 'panel:models'], ['Operational logs', 'operational-logs'],
  ];
  for (const [query, id] of phrases) {
    const results = rankStudioMenuResults({ query });
    assert.equal(results[0]?.id, id, query);
    assert.equal(results[0], getStudioMenuResult(id), query);
    assert.equal(new Set(results.map(row => row.entry.id)).size, results.length, query);
  }
  assert.equal(getStudioMenuResult('task:reliability-decision'), undefined);
  assert.deepEqual(getStudioMenuResult('panel:reliability')?.target, { kind: 'panel', panel: 'reliability' });
  assert.deepEqual(resolveStudioHash('#reliability'), { screen: 'operations', panel: 'reliability' });
  assert.deepEqual(rankStudioMenuResults({ workspace: 'operations', query: 'Results' }), []);
});

test('current path keeps exact supported capacity rows and separates queued changes and Results for retention', () => {
  for (const panel of ['capacity', 'compute', 'capacity-forecast', 'compute-costs'] as const) {
    const active = getStudioActiveMenuResult('operations', panel);
    assert.equal(active?.id, 'panel:' + panel);
    assert.equal(active?.entry.id, 'panel:capacity');
    assert.equal(active?.panel, panel);
    assert.equal(active?.path, 'Operations › Capacity');
    assert.ok(isRetainableStudioMenuResult(active));
  }
  assert.equal(getStudioActiveMenuResult('projects', 'development-plans')?.id, 'screen:projects');
  assert.equal(getStudioActiveMenuResult('projects', null, { queueView: 'queued' })?.id, 'utility:queued-changes');
  assert.equal(getStudioActiveMenuResult('projects', 'models', { queueView: 'queued' })?.id, 'panel:models');
  assert.equal(getStudioActiveMenuResult('research', null, { activeTask: 'architecture-research' })?.id, 'task:architecture-research');
  assert.equal(getStudioActiveMenuResult('research', null)?.id, 'screen:research');
  assert.equal(getStudioActiveMenuResult('finance', null)?.id, 'panel:business');
  assert.equal(isRetainableStudioMenuResult(getStudioMenuResult('utility:queued-changes')!), true);
  assert.equal(isRetainableStudioMenuResult(getStudioMenuResult('utility:results')!), false);
  assert.equal(isRetainableStudioMenuResult(getStudioMenuResult('utility:results')!, 'recents'), true);
  assert.equal(isRetainableStudioMenuResult(getStudioMenuResult('task:evaluate-model')!, 'recents'), false);
  assert.equal(isRetainableStudioMenuResult(getStudioMenuResult('panel:save')!, 'recents'), false);
});

test('region and buyer searches open precise views in customer briefs',()=>{
  for(const [query,marketView] of [['Aster Services','Customers'],['Regional deployments','Deployment'],['Regional industry','Industry'],['World & space','World & space']]){
    const first=rankStudioMenuResults({query})[0];
    assert.deepEqual(first.target,{kind:'panel',panel:'customer-briefs',market:'north-america',marketView});
  }
});
