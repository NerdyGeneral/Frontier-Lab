import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, getGameView, submitCommand } from '../src/core/index';
import { equityBuybackQuote } from '../src/core/finance';
import { getWeeklyBaseCost } from '../src/core/selectors';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { getRecurringCommitments } from '../src/modules/recurring-commitments';
import { CompanyFinanceWorkspace, FINANCE_PARTS, FINANCE_TABS, financePartId, financeTabFor } from '../src/ui/finance-workspace';
import { selectDividendEffect, selectOwnershipSummary, selectWeeklyCostLines } from '../src/ui/finance-position';
import { elements, find, invoke, retainedModule, text } from './helpers/retained-hooks';

const noAction = () => assert.fail('Rendering finances must not queue a command.');
const load = (name: string) => {
  const loaded = deserializePortableSave(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error); return loaded.state;
};
/** A lab that raised its seed round, with the loan it took repaid and plenty of spare cash. */
function buybackReady(): GameState {
  const game = structuredClone(load('expansion12-alpha11-loan-queued.json'));
  const company = game.slices.company.companies[game.playerCompanyId];
  company.finance.termLoan = null; delete company.loan;
  game.queuedCommands = game.queuedCommands.filter(command => command.companyId !== game.playerCompanyId);
  company.cashCents += 50_000_000;
  return game;
}

test('Finances is one row of tabs: position (with the name), ledger, loans, equity and dividends, all mounted', () => {
  const game = load('expansion12-alpha11-loan-queued.json'), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<CompanyFinanceWorkspace game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  assert.deepEqual([...html.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]), ['Position', 'Ledger', 'Loans', 'Equity', 'Dividends', 'Strategy &amp; reports']);
  assert.equal((html.match(/role="tablist"/g) ?? []).length, 1, 'One row of tabs, with no tabs inside a tab.');
  for (const tab of FINANCE_TABS) assert.match(html, new RegExp('<section class="finance-part" id="' + financePartId(tab.id) + '" role="tabpanel" aria-labelledby="' + financePartId(tab.id) + '-tab"' + (tab.id === 'position' ? '' : ' hidden=""')), tab.id);
  const order = FINANCE_PARTS.map(part => html.indexOf('id="' + financePartId(part.id) + '"'));
  assert.ok(order.every(index => index > 0), 'Every part keeps its link target');
  assert.equal(financeTabFor('company'), 'position', 'The company name sits under Position.');
  assert.ok(order[6] > order[0] && order[6] < order[1], 'The name field renders inside the Position tab.');
  for (const label of ['Cash', 'Known costs per week', 'Runway', 'Valuation', 'You own', 'Term loan', 'Emergency loan', 'Buy back equity', 'Pay a dividend']) assert.ok(html.includes(label), label);
  assert.equal(canonicalStateHash(game), before);
});

test('known weekly costs show fab upkeep, fab electricity and royalties, and add up to the base cost', () => {
  const game = load('act-iii-complete.json'), owner = game.playerCompanyId;
  const { lines, totalCents } = selectWeeklyCostLines(game);
  assert.equal(lines.reduce((sum, line) => sum + line.cents, 0), totalCents);
  assert.equal(totalCents, getWeeklyBaseCost(game, undefined, owner, game.week + 1));
  const commitments = getRecurringCommitments(game, owner);
  const fab = lines.filter(line => line.id === 'fab-upkeep' || line.id === 'fab-electricity');
  assert.ok(commitments.fabUpkeepCents > 0);
  assert.deepEqual(fab.map(line => line.id), ['fab-upkeep', 'fab-electricity'], 'This lab pays both parts of fab upkeep');
  assert.equal(fab.reduce((sum, line) => sum + line.cents, 0), commitments.fabUpkeepCents);
  // A royalty the lab owes appears as its own line.
  const licensed = structuredClone(game);
  const anyPatent = Object.keys(licensed.slices.research.patents ?? {})[0];
  if (anyPatent) {
    licensed.slices.research.patents[anyPatent].expiresWeek = licensed.week + 100;
    licensed.slices.research.patentLicences = { ...licensed.slices.research.patentLicences, 'test-licence': {
      id: 'test-licence', patentId: anyPatent, licenseeId: owner, licensorId: 'someone', status: 'active', startWeek: licensed.week, termWeeks: 52, royaltyCents: 12_345,
    } as never };
    const royalty = selectWeeklyCostLines(licensed).lines.find(line => line.id === 'patent-royalties');
    assert.ok(royalty && royalty.cents >= 12_345);
  }
  const html = renderToStaticMarkup(<CompanyFinanceWorkspace game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  assert.match(html, /data-cost-line="fab-upkeep"><dt>Fab upkeep/);
  assert.match(html, /data-cost-line="fab-electricity"><dt>Fab electricity/);
});

test('ownership is explained in plain words on both sides of half', () => {
  const owned = selectOwnershipSummary(createInitialState());
  assert.match(owned.sentence, /^You own 100%\..*Below 50%, investors expect dividends/);
  const diluted = structuredClone(createInitialState());
  diluted.slices.company.companies[diluted.playerCompanyId].founderOwnershipBps = 4_200;
  assert.match(selectOwnershipSummary(diluted).sentence, /^You own 42%, below 50%\..*Buying back above 50% ends this\./);
});

test('the buyback preview shows ownership, standing and price before and after, and its command is accepted', () => {
  const game = buybackReady(), ui = retainedModule('finance-capital');
  let body = ui.render('CompanyEquity', { game, canAct: true, onQueue: noAction });
  invoke(find(body, element => element.props['aria-label'] === 'One step more').props.onClick);
  body = ui.render('CompanyEquity', { game, canAct: true, onQueue: noAction });
  const quote = equityBuybackQuote(game, 2);
  assert.equal(quote.reason, null, 'This lab can buy back two steps');
  const preview = text(find(body, element => element.props['aria-label'] === 'Buyback preview'));
  assert.match(preview, new RegExp('You own' + (quote.founderBeforeBps / 100) + '% → ' + (quote.founderAfterBps / 100) + '%'));
  assert.ok(preview.includes('Standing weight'));
  const action = find(body, element => (element.props.payload as { kind?: string } | undefined)?.kind === 'buy_back_equity');
  assert.deepEqual(action.props.payload, { kind: 'buy_back_equity', tranches: 2 });
  const queued = submitCommand(game, action.props.payload as never);
  assert.ok(queued.accepted, queued.reason?.message);
  const next = advanceWeek(queued.state);
  assert.ok(next.accepted, next.reason?.message);
  assert.equal(next.state.slices.company.companies[game.playerCompanyId].founderOwnershipBps, quote.founderAfterBps);
});

test('a lab with a loan sees why it cannot buy back, and loan actions are configured inline', () => {
  const game = load('expansion12-alpha11-loan-queued.json');
  const html = renderToStaticMarkup(<CompanyFinanceWorkspace game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  assert.match(html, /Repay your outstanding loan before buying back equity/);
  assert.match(html, /data-studio-review="repay_term_loan"|Repay term loan early/);
  const fresh = createInitialState(), ui = retainedModule('finance-capital');
  let body = ui.render('CompanyLoans', { game: fresh, canAct: true, onQueue: noAction });
  invoke(find(body, element => element.type === 'button' && text(element) === '104 weeks').props.onClick);
  invoke(find(body, element => element.props.id === 'term-loan-amount').props.onChange, { target: { value: '15000' } });
  body = ui.render('CompanyLoans', { game: fresh, canAct: true, onQueue: noAction });
  const take = find(body, element => (element.props.payload as { kind?: string } | undefined)?.kind === 'take_term_loan');
  assert.deepEqual(take.props.payload, { kind: 'take_term_loan', amountCents: 1_500_000, termWeeks: 104 });
});

test('a dividend shows what it buys on the next financing, with the engine numbers', () => {
  const game = buybackReady(), effect = selectDividendEffect(game, 2_000_000);
  assert.ok(effect.round, 'A next round is still open');
  assert.ok(effect.round.afterBps >= effect.round.beforeBps);
  assert.ok(effect.round.afterBps <= effect.maxValuationBonusBps);
  const ui = retainedModule('finance-capital');
  let body = ui.render('CompanyDividends', { game, canAct: true, onQueue: noAction });
  invoke(find(body, element => element.props.id === 'dividend-amount').props.onChange, { target: { value: '20000' } });
  body = ui.render('CompanyDividends', { game, canAct: true, onQueue: noAction });
  assert.match(text(find(body, element => element.type === 'h3' && /buys$/.test(text(element)))), /\$20,000/);
  assert.ok(elements(body).some(element => element.props['aria-label'] === 'Dividend effect'));
  assert.deepEqual(find(body, element => (element.props.payload as { kind?: string } | undefined)?.kind === 'pay_dividend').props.payload, { kind: 'pay_dividend', amountCents: 2_000_000 });
});

test('the ledger filters by week, direction and text over every retained week', () => {
  const game = load('expansion14-world-active-audited.json'), owner = game.playerCompanyId;
  const all = game.slices.company.ledger.filter(entry => entry.companyId === owner);
  // The page of rows is sized to the window; here the window holds 25.
  const ui = retainedModule('finance-workspace', { './fit-rows': { useFitRows: () => [{ current: null }, 25] } });
  const rows = (body: unknown) => elements(find(body, element => element.type === 'tbody')).filter(element => element.type === 'tr');
  let body = ui.render('FinanceLedger', { game });
  assert.equal(rows(body).length, Math.min(25, all.length));
  // The totals for each week sit in their own table beside the transactions, newest week first.
  const weeks = elements(find(body, element => element.props['aria-label'] === 'Totals by week'));
  const weekRows = weeks.filter(element => element.type === 'tr' && elements(element).some(cell => cell.type === 'td'));
  assert.equal(weekRows.length, Math.min(24, new Set(all.map(entry => entry.week)).size));
  assert.match(text(weekRows[0]), new RegExp('^Week ' + Math.max(...all.map(entry => entry.week))));
  invoke(find(body, element => element.type === 'button' && text(element) === 'Money in').props.onClick);
  body = ui.render('FinanceLedger', { game });
  assert.match(text(find(body, element => element.props.role === 'status')), new RegExp('^' + all.filter(entry => entry.kind === 'receipt').length + ' records'));
  invoke(find(body, element => element.props.id === 'finance-ledger-week').props.onChange, { target: { value: String(game.week) } });
  invoke(find(body, element => element.type === 'button' && text(element) === 'All').props.onClick);
  invoke(find(body, element => element.props.id === 'finance-ledger-search').props.onChange, { target: { value: 'salary' } });
  body = ui.render('FinanceLedger', { game });
  const expected = all.filter(entry => entry.week === game.week && entry.label.toLowerCase().includes('salary'));
  assert.ok(expected.length > 0);
  assert.deepEqual(rows(body).map(row => row.key), [...expected].reverse().slice(0, 25).map(entry => entry.id));
});

test('old finance links land on the page: #business/loans opens Loans, the crisis jump names the Loans part', () => {
  assert.deepEqual(resolveStudioHash('#business/loans'), { screen: 'company', panel: 'business', intent: { kind: 'task', task: 'raise-capital' } });
  const source = readFileSync(new URL('../src/ui/cash-crisis.tsx', import.meta.url), 'utf8');
  assert.match(source, new RegExp('aria-controls="' + financePartId('loans') + '"'));
});

test('regional rent, compliance and local power reconcile to weekly costs',()=>{
  const s=load('systems-036-active-published.json');
  const offer=Object.values(s.slices.products.offers).find(p=>p.companyId===s.playerCompanyId&&p.kind==='basic-chat'&&p.status==='active')!;
  const scheduled=submitCommand(s,{kind:'expand_lab',action:{op:'deploy',region:'north-america',config:{
    offer:offer.id,model:s.slices.products.deployments[offer.deploymentId].modelId,plan:'Pro',price:2400,units:10,
    reserve:1,resident:true,route:'Local',api:'Metered',support:false,fallback:null
  }}});
  assert.ok(scheduled.accepted,scheduled.reason?.message);
  const settled=advanceWeek(scheduled.state);
  assert.ok(settled.accepted,settled.reason?.message);
  const bills=selectWeeklyCostLines(settled.state);
  assert.equal(bills.lines.reduce((n,v)=>n+v.cents,0),bills.totalCents);
  assert.ok(bills.lines.find(v=>v.id==='regions')!.cents>0);
});
