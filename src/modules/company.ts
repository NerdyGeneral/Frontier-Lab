import { RESOURCE_SCALE } from '../contracts/types';
import { patentLicenceFactNamespaces } from '../contracts/patents';
import type { CompanySlice, DomainModule, DomainResult, GameCommand, GameContent, GameState, LedgerFact, Rejection, RoleAllocation, StaffGrant } from '../contracts/types';
import { CAMPAIGN_ORIGINS, originStaffId } from '../content/campaign-origins';
import { checkedAdd, formatMoney } from '../core/math';
import { BANKRUPT_MESSAGE, CRISIS_WEEKS, emergencyLoanBlocker, emergencyLoanTerms, isBankrupt, loanChangeQueued, operationsSuspended } from '../core/cash-crisis';
import { FINANCE_COMMANDS, applyFinanceCommand, closeEarlyLoan, isFinanceCommand, quoteFinanceCommand, selectLoanPayoffs, settleCompanyFinance, termLoanFacts, validateFinanceCommand } from '../core/finance';
import { RIVAL_STARTS } from '../core/wave2-state';
import { compareStaffPriority, emptyRoleAllocation, getWeeklyStaffSupply, usesPassiveWorkforce, isQuarterFte, STAFF_ROLES } from './workforce';
import {
  staffDisplayName, canChooseStaffSpecialty, CAREER_RANKS, careerLevel, careerSalary, getEmployeeTeamSpecialty, SPECIALTY_BONUS,
  STAFF_CAREER_PATHS, settleStaffCareers, teamOutput, teamSalary, teamSpecialtyForecast, TEAM_SPECIALTIES, TEAM_SPECIALTY_WEEKS,
} from './staff-careers';
import { formatWorkPoints, getEmployeeWorkOutput, getStaffPointProfile, WORK_POINT_LABELS } from './workforce-points';

export { getPayrollCents, getWorkforce } from './workforce';

function rejection(code: Rejection['code'], message: string): Rejection { return { code, message }; }
function expense(command: GameCommand, week: number, id: string, amountCents: number, label: string): LedgerFact {
  return { id, companyId: command.companyId, week, sourceId: command.id, category: 'operating', amountCents, label, kind: 'expense' };
}
function readyCount(company: CompanySlice, companyId: string, week: number): number {
  return Object.values(company.staff).filter(member => member.companyId === companyId && member.readyWeek <= week).length;
}

function pointOutputSummary(output: RoleAllocation): string {
  return STAFF_ROLES.filter(role => output[role] > 0).sort((a, b) => output[b] - output[a] || a.localeCompare(b))
    .map(role => `${formatWorkPoints(output[role])} ${WORK_POINT_LABELS[role]}`).join(', ') || '0';
}

/** Only recurring, week-qualified namespaces may expire. Unknown IDs remain proofs. */
function periodicNamespaces(state: Readonly<GameState>): Set<string> {
  const namespaces = new Set<string>();
  for (const companyId of Object.keys(state.slices.company.companies)) {
    for (const suffix of ['overhead', 'cloud-rent', 'owned-fixed', 'owned-variable', 'loan-repayment', 'term-loan-interest', 'term-loan-principal', 'incident-response', 'energy'])
      namespaces.add(`${companyId}:${suffix}`);
    namespaces.add(`cloud-spot:${companyId}`);
  }
  // Starting employees keep their payroll namespace after dismissal removes their record.
  for (const rival of RIVAL_STARTS) {
    for (const [index] of rival.roles.entries()) namespaces.add(`rival-${rival.id}-staff-${index}:payroll`);
  }
  const origin = state.slices.campaign.origin;
  if (origin) for (const role of CAMPAIGN_ORIGINS[origin].crew) namespaces.add(`${originStaffId(origin, role)}:payroll`);
  for (const member of Object.values(state.slices.company.staff)) namespaces.add(`${member.id}:payroll`);
  for (const product of Object.values(state.slices.products.offers)) namespaces.add(`invoice:${product.id}`);
  for (const fab of Object.values(state.slices.industry?.fabs ?? {})) namespaces.add(`${fab.id}:fab-upkeep`);
  for (const licence of Object.values(state.slices.research.patentLicences ?? {})) {
    const { payment, receipt } = patentLicenceFactNamespaces(licence.commandId);
    namespaces.add(payment);
    namespaces.add(receipt);
  }
  return namespaces;
}

function periodicWeek(factId: string, namespaces: ReadonlySet<string>): number | null {
  const separator = factId.lastIndexOf(':'), namespace = factId.slice(0, separator), suffix = factId.slice(separator + 1);
  // Hired staff use this namespace even after dismissal removes the member record.
  const formerPayroll = namespace.startsWith('staff:') && namespace.endsWith(':payroll');
  const wave3Receipt = namespace.startsWith('global:') || namespace.startsWith('business-invoice:business:') || namespace.startsWith('invoice:agent:') || namespace.startsWith('agent-penalty:') || namespace.startsWith('assurance-invoice:');
  const industryReceipt = namespace.startsWith('cloud-revenue:compute-contract:') || namespace.startsWith('cloud-penalty:compute-contract:')
    || /^chip-license-(paid|royalty):chip-license-[a-f0-9]{8}$/.test(namespace);
  if ((!namespaces.has(namespace) && !formerPayroll && !wave3Receipt && !industryReceipt) || !/^[1-9]\d*$/.test(suffix)) return null;
  const week = Number(suffix);
  return Number.isSafeInteger(week) ? week : null;
}

export function createCompanyModule(content: GameContent): DomainModule {
  return {
    id: 'company', owns: ['company'],
    commandKinds: ['take_emergency_loan', 'rename_company', 'hire_staff', 'specialize_staff', 'specialize_team', 'dismiss_staff', 'assign_founder', 'set_staff_allocation', ...FINANCE_COMMANDS],
    validateCommand(state, command) {
      const record = state.slices.company.companies[command.companyId];
      if (!record) return rejection('UNKNOWN_COMPANY', 'The company does not exist.');
      if (operationsSuspended(state, command.companyId)) return rejection(isBankrupt(record) ? 'BANKRUPT' : 'ARREARS', isBankrupt(record) ? BANKRUPT_MESSAGE : 'Company changes are paused while bills are unpaid.');
      if (isFinanceCommand(command)) return validateFinanceCommand(state, command, content);
      const payload = command.payload;
      switch (payload.kind) {
        case 'take_emergency_loan': {
          const blocker = emergencyLoanBlocker(state, command.companyId, command.issuedForWeek, command.id);
          return blocker ? rejection(record.loan || loanChangeQueued(state, command.companyId, command.id) ? 'ALREADY_ACTIVE' : 'NOT_READY', blocker) : undefined;
        }
        case 'rename_company':
          if (typeof payload.name !== 'string' || !payload.name.trim() || payload.name.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(payload.name)) {
            return rejection('INVALID_NAME', 'Use a company name between 1 and 48 characters.');
          }
          return;
        case 'hire_staff': {
          const definition = content.staff.find(role => role.id === payload.role);
          if (!definition) return rejection('INVALID_COMMAND', 'Choose a recognized staff role.');
          if (payload.role === 'hardware' && !(state.slices.research.completedByCompany[command.companyId] ?? []).includes('R16')
            && !Object.values(state.slices.research.projects).some(project => project.companyId === command.companyId && project.researchId === 'R16')) {
            return rejection('NOT_READY', 'Start Chip feasibility research to recruit hardware specialists. Entry opens hiring before the hardware research work is complete.');
          }
          if (Object.hasOwn(state.slices.company.staff, `staff:${command.id}`)) return rejection('ALREADY_ACTIVE', 'This recruitment has already created an employee.');
          return;
        }
        case 'specialize_staff': {
          const member = Object.hasOwn(state.slices.company.staff, payload.staffId) ? state.slices.company.staff[payload.staffId] : undefined;
          if (!member || member.companyId !== command.companyId || !usesPassiveWorkforce(state, command.companyId)) return rejection('INVALID_COMMAND', 'Choose an employee at your lab.');
          if (!canChooseStaffSpecialty(member)) return rejection('NOT_READY', member.career?.specialty ? 'This employee already chose a career specialty.' : 'This employee needs 120 XP from project work.');
          if (state.queuedCommands.some(c => c.id !== command.id && c.payload.kind === 'specialize_staff' && c.payload.staffId === member.id)) return rejection('ALREADY_ACTIVE', 'A career choice is already queued for this employee.');
          return;
        }
        case 'specialize_team': {
          if (!usesPassiveWorkforce(state, command.companyId)) return rejection('INVALID_COMMAND', 'Choose a team at your lab.');
          const team = state.slices.company.teamCareers?.[payload.role];
          if (team?.specialty) return rejection('ALREADY_ACTIVE', 'This team already chose a permanent specialization.');
          if ((team?.productiveWeeks ?? 0) < TEAM_SPECIALTY_WEEKS) return rejection('NOT_READY', `This team needs ${TEAM_SPECIALTY_WEEKS} weeks of productive work.`);
          if (!Object.values(state.slices.company.staff).some(member => member.companyId === command.companyId && member.role === payload.role && member.readyWeek <= state.week)) return rejection('NOT_READY', 'This team needs an employee who has finished onboarding.');
          if (state.queuedCommands.some(c => c.id !== command.id && c.companyId === command.companyId && c.payload.kind === 'specialize_team' && c.payload.role === payload.role)) return rejection('ALREADY_ACTIVE', 'A specialization is already queued for this team.');
          return;
        }
        case 'dismiss_staff':
        case 'set_staff_allocation': {
          const member = Object.hasOwn(state.slices.company.staff, payload.staffId) ? state.slices.company.staff[payload.staffId] : undefined;
          if (!member || member.companyId !== command.companyId) return rejection('INVALID_COMMAND', 'That employee does not belong to this company.');
          if (payload.kind === 'set_staff_allocation' && !isQuarterFte(payload.fte)) return rejection('INVALID_ALLOCATION', 'Assign 0%, 25%, 50%, 75% or 100% of this employee’s time.');
          return;
        }
        case 'assign_founder': {
          const allocations = payload.allocations;
          if (!allocations || typeof allocations !== 'object' || Array.isArray(allocations)
            || Object.keys(allocations).sort().join(',') !== [...STAFF_ROLES].sort().join(',')
            || STAFF_ROLES.some(role => !isQuarterFte(allocations[role]))) {
            return rejection('INVALID_ALLOCATION', 'Assign founder points in steps of 5 for every work type.');
          }
          if (allocations.hardware !== 0) return rejection('NOT_READY', 'Chip design requires a hired hardware specialist. The founder can support the other company roles.');
          const total = STAFF_ROLES.reduce((sum, role) => checkedAdd(sum, allocations[role]), 0);
          if (total > record.founderFte) return rejection('CAPACITY_EXCEEDED', `The founder has ${formatWorkPoints(record.founderFte)} points per week. Reduce another assignment to stay within this total.`);
          return;
        }
        default: return rejection('INVALID_COMMAND', 'This action is not a company command.');
      }
    },
    quoteCommand(state, command) {
      if (isFinanceCommand(command)) return quoteFinanceCommand(state, command, content);
      const payload = command.payload;
      if (payload.kind === 'hire_staff') {
        const role = content.staff.find(definition => definition.id === payload.role);
        if (role) {
          const team = getEmployeeTeamSpecialty(state, { companyId: command.companyId, role: role.id });
          const pay = teamSalary(role.weeklyCents, team);
          return { upfrontCostCents: role.recruitmentCents, weeklyCostDeltaCents: pay,
            summary: `${formatMoney(role.recruitmentCents)} recruiting, then ${formatMoney(pay)} per week from hiring. After ${role.onboardingWeeks} onboarding weeks, this specialist produces ${pointOutputSummary(teamOutput(getStaffPointProfile(role.id), team))} points per week. Active projects receive matching points each week.` };
        }
      }
      if (payload.kind === 'specialize_staff') {
        const member = state.slices.company.staff[payload.staffId];
        if (member && STAFF_CAREER_PATHS[member.role]?.[payload.specialty]) {
          const path = STAFF_CAREER_PATHS[member.role][payload.specialty];
          const team = getEmployeeTeamSpecialty(state, member);
          const points = SPECIALTY_BONUS * (team ? TEAM_SPECIALTIES[team].outputPercent / 100 : 1);
          return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: `${path.name} adds ${points} ${WORK_POINT_LABELS[path.role]} points every week from next week. This career choice is permanent.` };
        }
      }
      if (payload.kind === 'specialize_team') {
        const definition = content.staff.find(role => role.id === payload.role)!;
        const current = teamSpecialtyForecast(state, payload.role, definition.weeklyCents);
        const planned = teamSpecialtyForecast(state, payload.role, definition.weeklyCents, payload.path);
        const name = TEAM_SPECIALTIES[payload.path].title;
        return { upfrontCostCents: 0, weeklyCostDeltaCents: planned.payroll - current.payroll,
          summary: `${name} specialization starts next week and is permanent. The team provides ${formatWorkPoints(planned.output)} total points and costs ${formatMoney(planned.payroll)} per week at current staffing.` };
      }
      if (payload.kind === 'dismiss_staff') {
        const member = state.slices.company.staff[payload.staffId];
        const role = content.staff.find(definition => definition.id === member?.role);
        if (role && member) {
          const salary = careerSalary(member, role.weeklyCents, getEmployeeTeamSpecialty(state, member));
          return { upfrontCostCents: checkedAdd(salary, salary), weeklyCostDeltaCents: -salary,
            summary: `Dismissal costs ${formatMoney(salary * 2)}. Point output and the ${formatMoney(salary)} weekly salary end next week.` };
        }
      }
      if (payload.kind === 'take_emergency_loan') {
        const terms = emergencyLoanTerms(state, content, command.companyId);
        return { upfrontCostCents: 0, weeklyCostDeltaCents: terms.weeklyPaymentCents,
          summary: `Borrow ${formatMoney(terms.principalCents)} next week to cover the unpaid bills and about four weeks of costs. Repay ${formatMoney(terms.weeklyPaymentCents)} a week for ${terms.termWeeks} weeks, ${formatMoney(terms.totalRepaidCents)} in total.` };
      }
      if (usesPassiveWorkforce(state, command.companyId) && (payload.kind === 'assign_founder' || payload.kind === 'set_staff_allocation')) {
        return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: 'Your team contributes automatically to active work.' };
      }
      if (payload.kind === 'set_staff_allocation') {
        const member = state.slices.company.staff[payload.staffId];
        if (member) {
          const output = getEmployeeWorkOutput({ ...member, assignedFte: payload.fte }, state.week + 1);
          return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
            summary: `Assign ${payload.fte / RESOURCE_SCALE * 100}% of this employee’s time from next week: ${pointOutputSummary(output)} points per week.${member.readyWeek > state.week + 1 ? ` Output begins in Week ${member.readyWeek}, when onboarding ends.` : ''} Full salary continues. Projects share the points; unused output does not carry over.` };
        }
      }
      return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
        summary: payload.kind === 'rename_company' ? 'The company name changes at the next weekly boundary.'
          : payload.kind === 'set_staff_allocation' ? 'Time allocation changes next week. Full salary continues even when an employee is idle.'
            : `Founder assignments change next week. Share ${formatWorkPoints(state.slices.company.companies[command.companyId].founderFte)} points across the founder’s whole week; unused output does not carry over.` };
    },
    applyCommand(state, command) {
      if (isFinanceCommand(command)) return applyFinanceCommand(state, command, content);
      const next = structuredClone(state.slices.company), payload = command.payload;
      // Old saves may contain queued assignment commands, including inside a
      // paid hiring/compute plan. Acknowledge those commands without throttling
      // employees or overriding the automatic founder.
      if (usesPassiveWorkforce(state, command.companyId) && (payload.kind === 'assign_founder' || payload.kind === 'set_staff_allocation')) {
        return { messages: [{ category: 'command', companyId: command.companyId, message: 'Your team contributes automatically to active work.' }] };
      }
      switch (payload.kind) {
        case 'take_emergency_loan': {
          // The amount is fixed here, from the bills as they stand when the loan is drawn.
          const terms = emergencyLoanTerms(state, content, command.companyId);
          next.companies[command.companyId].loan = { takenWeek: state.week, principalCents: terms.principalCents, weeklyPaymentCents: terms.weeklyPaymentCents, remainingCents: terms.totalRepaidCents, totalRepayableCents: terms.totalRepaidCents };
          return { updates: { company: next },
            facts: [{ id: `emergency-loan:${command.id}`, companyId: command.companyId, week: state.week, sourceId: command.id, category: 'financing', amountCents: terms.principalCents, label: 'Emergency loan', kind: 'receipt' }],
            messages: [{ category: 'finance', companyId: command.companyId, message: `Emergency loan of ${formatMoney(terms.principalCents)} received. Repayments of ${formatMoney(terms.weeklyPaymentCents)} a week start next week.` }] };
        }
        case 'rename_company':
          next.companies[command.companyId].name = payload.name.trim();
          return { updates: { company: next }, messages: [{ category: 'command', companyId: command.companyId, message: `Company renamed to ${payload.name.trim()}.` }] };
        case 'hire_staff': {
          const role = content.staff.find(definition => definition.id === payload.role)!;
          const id = `staff:${command.id}`;
          next.staff[id] = { id, companyId: command.companyId, role: payload.role, hiredWeek: state.week,
            readyWeek: checkedAdd(state.week, role.onboardingWeeks), assignedFte: RESOURCE_SCALE };
          next.companies[command.companyId].activeStaff = readyCount(next, command.companyId, state.week);
          return { updates: { company: next }, facts: [expense(command, state.week, `recruit:${command.id}`, role.recruitmentCents, `Recruit ${role.name}`)],
            messages: [{ category: 'command', companyId: command.companyId, message: `${role.name} hired. Salary starts now; point output begins in Week ${next.staff[id].readyWeek}.` }] };
        }
        case 'specialize_staff': {
          const member = next.staff[payload.staffId];
          member.career!.specialty = payload.specialty;
          const path = STAFF_CAREER_PATHS[member.role][payload.specialty];
          const team = getEmployeeTeamSpecialty(state, member);
          const points = SPECIALTY_BONUS * (team ? TEAM_SPECIALTIES[team].outputPercent / 100 : 1);
          return { updates: { company: next }, messages: [{ category: 'project', companyId: command.companyId, message: `${path.name} chosen. This employee now generates ${points} extra ${WORK_POINT_LABELS[path.role]} points per week.` }] };
        }
        case 'specialize_team': {
          const team = next.teamCareers![payload.role]!;
          team.specialty = { path: payload.path, week: state.week, thresholdWeeks: TEAM_SPECIALTY_WEEKS };
          return { updates: { company: next }, messages: [{ category: 'project', companyId: command.companyId,
            message: `The ${WORK_POINT_LABELS[payload.role]} team adopted its permanent ${TEAM_SPECIALTIES[payload.path].title.toLowerCase()} specialization.` }] };
        }
        case 'dismiss_staff': {
          const member = next.staff[payload.staffId], role = content.staff.find(definition => definition.id === member.role)!;
          const salary = careerSalary(member, role.weeklyCents, getEmployeeTeamSpecialty(state, member));
          delete next.staff[payload.staffId];
          next.companies[command.companyId].activeStaff = readyCount(next, command.companyId, state.week);
          return { updates: { company: next }, facts: [expense(command, state.week, `dismiss:${command.id}`, checkedAdd(salary, salary), `Dismiss ${role.name}`)],
            messages: [{ category: 'command', companyId: command.companyId, message: `${role.name} dismissed. Two weeks of severance charged; no further salary or point output.` }] };
        }
        case 'assign_founder':
          next.founderAssignments[command.companyId] = structuredClone(payload.allocations);
          return { updates: { company: next }, messages: [{ category: 'command', companyId: command.companyId, message: 'Founder time updated. The whole week shares one point budget across the selected work types.' }] };
        case 'set_staff_allocation':
          next.staff[payload.staffId].assignedFte = payload.fte;
          return { updates: { company: next }, messages: [{ category: 'command', companyId: command.companyId, message: 'Employee time updated. Weekly point output follows this percentage; salary is unchanged.' }] };
        default: return {};
      }
    },
    grantResources(state, context) {
      const next = { ...state.slices.company, lastStaff: { ...state.slices.company.lastStaff } };
      const remaining: Record<string, RoleAllocation> = {};
      for (const id of Object.keys(next.companies)) {
        const { capacity, founderOutput } = operationsSuspended(state, id)
          ? { capacity: emptyRoleAllocation(), founderOutput: emptyRoleAllocation() }
          : getWeeklyStaffSupply(state, id, context.week, context.resources.requests);
        remaining[id] = { ...capacity };
        next.lastStaff[id] = { capacity, granted: emptyRoleAllocation(),
          ...(usesPassiveWorkforce(state, id) ? { founderOutput } : {}) };
      }
      const staffGrants: StaffGrant[] = [];
      // Deferred inference runs after live GPU work, but its real handling staff
      // must be assigned before optional customer acquisition consumes the remainder.
      for (const request of context.resources.requests) if (request.staffPriority !== undefined) {
        const job = state.slices.products.batchJobs?.[request.taskId];
        if (request.staffPriority !== 60 || !job || job.companyId !== request.companyId || request.id !== `batch-serve:${job.id}`) {
          throw new Error('Separate staff priority is reserved for an owned deferred batch workload.');
        }
      }
      const requests = [...context.resources.requests].sort(compareStaffPriority);
      for (const request of requests) {
        if (!request.staffDemand?.length) continue;
        const available = remaining[request.companyId];
        const grants = request.staffDemand.map(demand => {
          const staffWeeks = Math.min(demand.staffWeeks, available[demand.role]);
          available[demand.role] -= staffWeeks;
          next.lastStaff[request.companyId].granted[demand.role] = checkedAdd(next.lastStaff[request.companyId].granted[demand.role], staffWeeks);
          return { role: demand.role, staffWeeks };
        });
        staffGrants.push({ requestId: request.id, grants });
      }
      return { updates: { company: next }, staffGrants };
    },
    handlers: {
      commit(state, context) {
        const next = { ...state.slices.company, companies: structuredClone(state.slices.company.companies) };
        for (const id of Object.keys(next.companies)) next.companies[id].activeStaff = readyCount(next, id, context.week);
        return { updates: { company: next }, messages: Object.values(next.staff).filter(member => member.readyWeek === context.week).map(member => ({
          category: 'project' as const, companyId: member.companyId, message: `${content.staff.find(role => role.id === member.role)!.name} finished onboarding and can now contribute work points.`,
        })) };
      },
      execute(state, context) {
        // A bankrupt company has stopped trading: it no longer pays overhead, wages or loan instalments.
        const trading = Object.values(state.slices.company.companies).filter(company => !isBankrupt(company));
        const facts: LedgerFact[] = trading.map(company => ({
          id: `${company.id}:overhead:${context.week}`, companyId: company.id, week: context.week, sourceId: 'founder-and-basic-overhead',
          category: 'overhead', amountCents: content.opening.overheadCentsPerWeek, label: 'Founder draw and basic overhead', kind: 'expense',
        }));
        for (const company of trading) {
          facts.push(...termLoanFacts(company, context.week));
          const loan = company.loan;
          if (!loan || loan.remainingCents <= 0 || loan.takenWeek >= context.week) continue;
          facts.push({ id: `${company.id}:loan-repayment:${context.week}`, companyId: company.id, week: context.week, sourceId: 'emergency-loan',
            category: 'financing', amountCents: Math.min(loan.weeklyPaymentCents, loan.remainingCents), label: 'Emergency loan repayment', kind: 'expense' });
        }
        for (const member of Object.values(state.slices.company.staff)) {
          const role = content.staff.find(definition => definition.id === member.role)!;
          if (role.weeklyCents === 0 || isBankrupt(state.slices.company.companies[member.companyId])) continue;
          facts.push({ id: `${member.id}:payroll:${context.week}`, companyId: member.companyId, week: context.week, sourceId: member.id,
            category: 'operating', amountCents: careerSalary(member, role.weeklyCents, getEmployeeTeamSpecialty(state, member)), label: `${role.name} salary${member.readyWeek > context.week ? ' (onboarding)' : ''}`, kind: 'expense' });
        }
        return { facts };
      },
      settle(state, context) {
        const next = structuredClone(state.slices.company);
        const periodic = periodicNamespaces(state);
        const loanPayoffs = selectLoanPayoffs(state, context.facts, context.week);
        for (const company of Object.values(next.companies)) company.lastWeek = { revenueCents: 0, operatingExpenseCents: 0, cashChangeCents: 0 };
        const ordered = [...loanPayoffs.facts].sort((a, b) => Number(a.kind !== 'receipt') - Number(b.kind !== 'receipt') || Number(a.category !== 'capital') - Number(b.category !== 'capital') || a.id.localeCompare(b.id));
        for (const fact of ordered) {
          const datedWeek = periodicWeek(fact.id, periodic);
          if (datedWeek !== null && (datedWeek !== context.week || fact.week !== context.week)) {
            throw new Error('A periodic receipt must use its actual settlement week. Expired charges cannot be replayed as new work.');
          }
          if (Object.hasOwn(next.postedFacts, fact.id)) continue;
          const company = next.companies[fact.companyId];
          let paidCents = fact.amountCents, unpaidCents = 0;
          if (fact.kind === 'receipt') {
            company.cashCents = checkedAdd(company.cashCents, fact.amountCents);
            company.lastWeek.cashChangeCents = checkedAdd(company.lastWeek.cashChangeCents, fact.amountCents);
            if (fact.category === 'revenue') {
              company.earnedRevenueCents = checkedAdd(company.earnedRevenueCents, fact.amountCents);
              company.lastWeek.revenueCents = checkedAdd(company.lastWeek.revenueCents, fact.amountCents);
            }
          } else {
            paidCents = Math.min(company.cashCents, fact.amountCents); unpaidCents = fact.amountCents - paidCents;
            company.cashCents -= paidCents;
            company.lastWeek.cashChangeCents = checkedAdd(company.lastWeek.cashChangeCents, -paidCents);
            company.arrearsCents = checkedAdd(company.arrearsCents, unpaidCents);
            if (fact.category !== 'capital' && fact.category !== 'financing') {
              company.totalOperatingExpenseCents = checkedAdd(company.totalOperatingExpenseCents, fact.amountCents);
              company.lastWeek.operatingExpenseCents = checkedAdd(company.lastWeek.operatingExpenseCents, fact.amountCents);
            }
          }
          next.postedFacts[fact.id] = true;
          next.ledger.push({ ...fact, paidCents, unpaidCents });
        }
        // Loan repayments, old unpaid bills, and the recovery window, the same for every
        // company. A rival's crisis is public news: the player sees when it starts and ends.
        const crisisMessages: NonNullable<DomainResult['messages']> = [...loanPayoffs.skipped];
        for (const company of Object.values(next.companies)) {
          // A bankrupt company has left the market; its records stay as they were.
          if (isBankrupt(company)) continue;
          const payoff = loanPayoffs.funded.get(company.id);
          if (payoff) {
            const settled = next.ledger.find(entry => entry.id === payoff.id);
            if (settled?.paidCents !== payoff.amountCents) throw new Error('An early loan payoff must be paid in full.');
            crisisMessages.push(closeEarlyLoan(company, payoff, context.week));
          }
          crisisMessages.push(...settleCompanyFinance(company, state, context.week, loanPayoffs.facts));
          const player = company.id === state.playerCompanyId;
          const repayment = loanPayoffs.facts.find(fact => fact.id === `${company.id}:loan-repayment:${context.week}`);
          if (company.loan && repayment) {
            company.loan.remainingCents = Math.max(0, company.loan.remainingCents - repayment.amountCents);
            if (company.loan.remainingCents === 0) { delete company.loan; if (player) crisisMessages.push({ category: 'finance', companyId: company.id, message: 'The emergency loan is fully repaid.' }); }
          }
          const settledCents = Math.min(company.cashCents, company.arrearsCents);
          if (settledCents > 0) {
            // Cash left after this week's bills pays down the older unpaid ones.
            company.cashCents -= settledCents; company.arrearsCents -= settledCents;
            company.lastWeek.cashChangeCents = checkedAdd(company.lastWeek.cashChangeCents, -settledCents);
            // No ledger line: those bills are already in the ledger from the week they were
            // charged, marked unpaid. The journal records that they are now settled.
            if (player) crisisMessages.push({ category: 'finance', companyId: company.id, message: `${formatMoney(settledCents)} of earlier unpaid bills paid.` });
          }
          if (company.arrearsCents > 0) {
            if (!company.crisis) {
              company.crisis = { sinceWeek: context.week, deadlineWeek: context.week + CRISIS_WEEKS };
              crisisMessages.push(player
                ? { category: 'finance', companyId: company.id, message: `Cash crisis: ${formatMoney(company.arrearsCents)} of bills went unpaid. You have until the end of Week ${company.crisis.deadlineWeek} to clear them by cutting costs or borrowing. Operations continue meanwhile.` }
                : { category: 'market', public: true, companyId: company.id, message: `${company.name} has unpaid bills (${formatMoney(company.arrearsCents)}). It has until the end of Week ${company.crisis.deadlineWeek} to pay them or go bankrupt. It keeps serving customers meanwhile.` });
            } else if (context.week >= company.crisis.deadlineWeek) {
              company.bankruptWeek = context.week;
              crisisMessages.push(player
                ? { category: 'finance', companyId: company.id, message: `${formatMoney(company.arrearsCents)} of bills were still unpaid when the recovery window closed. ${BANKRUPT_MESSAGE}` }
                : { category: 'market', public: true, companyId: company.id, message: `${company.name} went bankrupt with ${formatMoney(company.arrearsCents)} of bills unpaid. It has stopped operating, and its customers will look for other providers.` });
            } else if (player) {
              crisisMessages.push({ category: 'finance', companyId: company.id, message: `Cash crisis: ${formatMoney(company.arrearsCents)} still unpaid. ${company.crisis.deadlineWeek - context.week} week${company.crisis.deadlineWeek - context.week === 1 ? '' : 's'} left to clear it.` });
            }
          } else if (company.crisis) {
            delete company.crisis;
            crisisMessages.push(player
              ? { category: 'finance', companyId: company.id, message: 'The unpaid bills are cleared and the cash crisis is over.' }
              : { category: 'market', public: true, companyId: company.id, message: `${company.name} paid its unpaid bills and has recovered.` });
          }
        }
        next.ledger = next.ledger.slice(-200);
        const agentJobs = Object.values(state.slices.agents.jobs);
        const retained = new Set([
          ...next.ledger.map(entry => entry.id),
          ...state.slices.products.invoices.map(invoice => invoice.id),
          ...state.slices.products.commercialInvoices.map(invoice => invoice.id),
          ...(state.slices.products.assuranceInvoices ?? []).map(invoice => invoice.id),
          ...(state.slices.products.batchInvoices ?? []).map(invoice => invoice.id),
          ...Object.values(state.slices.products.batchJobs ?? {}).map(job => job.admission.publicInvoiceId),
          ...state.slices.agents.invoices.map(invoice => invoice.id),
          ...Object.values(state.slices.data.feedbackStudies ?? {}).flatMap(study => study.weeks.flatMap(row => row.paidUsage.invoiceId ? [row.paidUsage.invoiceId] : [])),
          ...Object.values(state.slices.compute.costReports ?? {}).flatMap(history => history.flatMap(report => report.ledgerFacts.map(fact => fact.id))),
          ...agentJobs.flatMap(job => [`agent-fee:${job.id}`, ...(job.invoiceId ? [job.invoiceId] : []), ...(job.penaltyCents > 0 && job.completedWeek !== null ? [`agent-penalty:${job.id}:${job.completedWeek}`] : [])]),
        ]);
        for (const id of Object.keys(next.postedFacts)) {
          if (retained.has(id)) continue;
          const datedWeek = periodicWeek(id, periodic);
          if (datedWeek !== null && datedWeek < context.week) delete next.postedFacts[id];
          // Closed order claims and command receipts still prevent replay after its bounded history expires.
          if (id.startsWith('agent-fee:') && !Object.hasOwn(state.slices.agents.jobs, id.slice('agent-fee:'.length))) delete next.postedFacts[id];
          if (id.startsWith('overhaul:') && !Object.hasOwn(state.slices.industry.overhauls, id.slice('overhaul:'.length))) delete next.postedFacts[id];
        }
        const company = next.companies[state.playerCompanyId];
        const promotions = settleStaffCareers(next, state.playerCompanyId, context.week, context.resources).map(member => {
          const rank = CAREER_RANKS[careerLevel(member.career?.experience)];
          const definition = content.staff.find(role => role.id === member.role)!;
          const team = getEmployeeTeamSpecialty(state, member);
          const points = rank.primaryBonus * (team ? TEAM_SPECIALTIES[team].outputPercent / 100 : 1);
          return { category: 'project' as const, companyId: member.companyId, message: `${staffDisplayName(member)} (${definition.name}) reached ${rank.name}. Starting next week, +${points} ${WORK_POINT_LABELS[member.role]} points and ${formatMoney(careerSalary(member, definition.weeklyCents, team))} weekly pay.${canChooseStaffSpecialty(member) ? ' Choose a specialty in Team output.' : ''}` };
        });
        return { updates: { company: next }, messages: [...promotions, ...crisisMessages, { category: 'finance', message: company.arrearsCents > 0
          ? `Week ${context.week} settled with ${formatMoney(company.arrearsCents)} unpaid.`
          : `Week ${context.week} settled: ${formatMoney(company.lastWeek.revenueCents)} earned revenue and ${formatMoney(company.lastWeek.operatingExpenseCents)} expenses.` }] };
      },
    },
  };
}
