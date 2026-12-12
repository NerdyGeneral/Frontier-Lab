import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import type { DomainModule, GameState, LedgerFact, ModuleContext } from '../src/contracts/types';
import { advanceWeek, createInitialState, runDiagnostics, submitCommand } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { canonicalStateHash } from '../src/core/canonical';
import { deserializeState, serializeState } from '../src/core/snapshot';

function overhead(state: Readonly<GameState>, context: ModuleContext): LedgerFact {
  return { id: `${state.playerCompanyId}:overhead:${context.week}`, companyId: state.playerCompanyId,
    week: context.week, sourceId: 'founder-and-basic-overhead', category: 'overhead',
    amountCents: context.content.opening.overheadCentsPerWeek, label: 'Founder draw and basic overhead', kind: 'expense' };
}

test('W2-RECEIPTS: seeded operating companies pass 10,000 historical postings with conserved money, retained proofs, and no replay charges', () => {
  const content = structuredClone(CONTENT);
  // Fund the player's operating runway; competitors retain their authored scenario budgets.
  content.opening.cashCents = 100_000_000;
  let state = createInitialState(content,'consultancy');
  state.slices.company.companies[state.playerCompanyId].cashCents=content.opening.cashCents;
  const starter=Object.values(state.slices.company.staff).find(member=>member.companyId===state.playerCompanyId)!;
  const proofs = ['capital:historical-build', 'data-purchase-historical', 'training-historical:setup',
    'research-historical:fee', 'preparation-historical:fee', 'recruit:historical', 'dismiss:historical', 'unknown-one-off:historical'];
  const audit: DomainModule = { id: 'receipt-audit-fixture', owns: [], handlers: { execute(snapshot, context) {
    // Re-emitting an identical current-week overhead fact must not charge it twice.
    const facts: LedgerFact[] = [overhead(snapshot, context)];
    if (context.week === 1) for (const id of proofs) facts.push({ id, companyId: snapshot.playerCompanyId,
      week: context.week, sourceId: 'historical-one-off-fixture', category: id.startsWith('capital:') ? 'capital' : 'operating',
      amountCents: 101, label: 'One-off proof fixture', kind: 'expense' });
    return { facts };
  } } };
  const modules = [...createDefaultModules(content), audit];
  const openingCash = Object.fromEntries(Object.entries(state.slices.company.companies).map(([id, company]) => [id, company.cashCents]));
  const totals = Object.fromEntries(Object.keys(openingCash).map(id => [id, { receipts: 0, revenue: 0, paid: 0, unpaid: 0, operating: 0 }]));
  const startingStaffIds = new Set(Object.keys(state.slices.company.staff));
  const historicalFacts = new Map<string, LedgerFact>();

  // Exercise expiry of a former employee’s payroll independently of rival solvency.
  for (let week = 1; week <= 540; week++) {
    if(week===4){
      const dismissal=submitCommand(state,{kind:'dismiss_staff',staffId:starter.id},content);
      assert.ok(dismissal.accepted,dismissal.reason?.message);
      state=dismissal.state;
    }
    const result = advanceWeek(state, content, modules);
    assert.equal(result.accepted, true, `Week ${week}: ${result.reason?.message ?? ''}`);
    state = result.state;
    const posted = state.slices.company.ledger.filter(entry => entry.week === week);
    for (const entry of posted) {
      assert.equal(historicalFacts.has(entry.id), false, 'A fact may enter the settled ledger only once.');
      historicalFacts.set(entry.id, entry);
      const total = totals[entry.companyId];
      if (entry.kind === 'receipt') { total.receipts += entry.amountCents; if (entry.category === 'revenue') total.revenue += entry.amountCents; }
      else {
        total.paid += entry.paidCents; total.unpaid += entry.unpaidCents;
        // Loan repayments are financing, not operating costs (only rivals' loans appear here).
        if (entry.category !== 'capital' && entry.category !== 'financing') total.operating += entry.amountCents;
      }
    }
    assert.equal(posted.filter(entry => entry.id === `${state.playerCompanyId}:overhead:${week}`).length, 1);
    for (const [id, company] of Object.entries(state.slices.company.companies)) {
      const total = totals[id];
      // Release 1.1: rivals in a cash crisis pay old unpaid bills from later cash, as the
      // player does, which moves money from cash to arrears without a new ledger line. The
      // net position still reconciles exactly. (Before, rival cash was exactly
      // opening + receipts - paid and arrears exactly the unpaid total.)
      assert.equal(company.cashCents - company.arrearsCents, openingCash[id] + total.receipts - total.paid - total.unpaid, id + ' cash must reconcile.');
      assert.ok(company.arrearsCents <= total.unpaid, id + ' arrears must reconcile.');
      if (id === state.playerCompanyId) {
        assert.equal(company.cashCents, openingCash[id] + total.receipts - total.paid, id + ' cash must reconcile.');
        assert.equal(company.arrearsCents, total.unpaid, id + ' arrears must reconcile.');
      }
      // A rival's emergency loan is a receipt but not revenue (release 1.1; before, every receipt was revenue).
      assert.equal(company.earnedRevenueCents, total.revenue, id + ' receipts must not be duplicated.');
      assert.equal(company.totalOperatingExpenseCents, total.operating, id + ' expenses must include unpaid bills.');
    }
  }

  assert.ok(historicalFacts.size > 10_000, 'The regression must cross the old receipt-record limit.');
  assert.equal(state.slices.company.companies[state.playerCompanyId].arrearsCents, 0);
  const { postedFacts, ledger, staff } = state.slices.company;
  const { invoices, commercialInvoices } = state.slices.products;
  const retainedHistory = new Set([...ledger, ...invoices, ...commercialInvoices].map(entry => entry.id));
  for (const id of retainedHistory) assert.equal(postedFacts[id], true, id + ' must remain available to retained history.');

  // Campaign recurring facts are identified by their original settlement week suffix.
  const expiredPeriodic = [...historicalFacts.values()].filter(entry => entry.id.endsWith(`:${entry.week}`) && !retainedHistory.has(entry.id));
  const expiredStarterPayroll = expiredPeriodic.find(entry => entry.sourceId===starter.id && startingStaffIds.has(entry.sourceId)
    && !Object.hasOwn(staff, entry.sourceId) && entry.id.includes(':payroll:'));
  assert.ok(expiredStarterPayroll, 'This campaign must dismiss a seeded employee and age out a payroll charge.');
  assert.ok(expiredPeriodic.some(entry => entry.id.includes(':incident-response:')), 'This campaign must age out an incident response charge.');
  for (const entry of expiredPeriodic) assert.equal(postedFacts[entry.id], undefined, entry.id + ' must expire with its weekly history.');

  const equityProofs = [...historicalFacts.keys()].filter(id => id.startsWith('equity:'));
  const compensationProofs = [...historicalFacts.keys()].filter(id => id.startsWith('compensation:'));
  assert.ok(equityProofs.some(id => !retainedHistory.has(id)), 'This campaign must age out a ledger entry for equity.');
  assert.ok(compensationProofs.some(id => !retainedHistory.has(id)), 'This campaign must age out a ledger entry for compensation.');
  const expansionProofs = new Set([...equityProofs, ...compensationProofs]);
  for (const id of [...proofs, ...expansionProofs]) assert.equal(postedFacts[id], true, id + ' must remain a permanent proof.');
  assert.ok(Object.keys(postedFacts).filter(id => !expansionProofs.has(id)).length < 500,
    'The legacy receipt count must stay below 500 after accounting for paid equity and compensation proofs.');
  const restored = deserializeState(serializeState(state, content), content);
  assert.equal(restored.ok, true);
  assert.equal(canonicalStateHash(restored.state), canonicalStateHash(state));

  // An old periodic ID cannot be relabeled with today's week after its receipt expires.
  const beforeReplay = canonicalStateHash(state);
  const expiredOverhead = historicalFacts.get(`${state.playerCompanyId}:overhead:1`)!;
  for (const fact of [expiredOverhead, expiredStarterPayroll]) {
    const replay: DomainModule = { id: 'expired-receipt-replay', owns: [], handlers: {
      execute: (_snapshot, context) => ({ facts: [{ ...fact, week: context.week }] }),
    } };
    const rejected = advanceWeek(state, content, [...createDefaultModules(content), replay]);
    assert.equal(rejected.accepted, false);
    assert.match(rejected.reason?.message ?? '', /periodic receipt.*settlement week/i);
    assert.equal(canonicalStateHash(rejected.state), beforeReplay);
  }

  // Permanent proofs retain idempotency even after their original ledger row expires.
  const oneOffReplay: DomainModule = { id: 'one-off-receipt-replay', owns: [], handlers: {
    execute: (snapshot, context) => ({ facts: [{ id: proofs[0], companyId: snapshot.playerCompanyId,
      week: context.week, sourceId: 'historical-one-off-fixture', category: 'capital',
      amountCents: 101, label: 'One-off proof fixture', kind: 'expense' }] }),
  } };
  const baseline = advanceWeek(state, content);
  const replayed = advanceWeek(state, content, [...createDefaultModules(content), oneOffReplay]);
  assert.equal(baseline.accepted, true, baseline.reason?.message);
  assert.equal(replayed.accepted, true, replayed.reason?.message);
  assert.deepEqual(replayed.state.slices.company, baseline.state.slices.company);
  assert.equal(runDiagnostics(state, content).ok, true);
});
