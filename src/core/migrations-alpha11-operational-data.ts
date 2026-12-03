import type { GameState } from '../contracts/types';
import type { ResearchAssistant } from '../contracts/wave4-research';
import { legacyAssistantAssignment, legacyAssistantCapabilityReport, legacyAssistantMigrationId } from '../modules/legacy-research-assistant';

export function backfillAlpha11OperationalData(state: GameState): void {
  state.slices.data.operationalLogs ??= {};
  const { research, fleet } = state.slices;
  research.legacyAssistants ??= {};
  research.legacyAssistantCommands ??= {};
  // Only the pre-Fleet saved shape can supply a legacy authorization.
  const oldResearch = research as typeof research & { assistantsByCompany?: Record<string, ResearchAssistant> };
  for (const [companyId, assistant] of Object.entries(oldResearch.assistantsByCompany ?? {})) {
    const report = legacyAssistantCapabilityReport(state, companyId, assistant.modelId);
    if (!report) throw new Error('The legacy research assistant has no held-out capability report.');
    research.legacyAssistants[companyId] = { assistant, reportId: report.id, migratedWeek: state.week };
    const id = `${companyId}:research-assistant`;
    fleet.assignments[id] = legacyAssistantAssignment(companyId, state.week, legacyAssistantMigrationId(companyId), {
      kind: 'configure_research_assistant', modelId: assistant.modelId, maxAssistedFte: assistant.maxAssistedFte, enabled: assistant.enabled,
    }, report.id, undefined);
  }
  for (const command of state.queuedCommands) {
    if (command.payload.kind === 'configure_research_assistant') {
      research.legacyAssistantCommands[command.id] = {
        companyId: command.companyId, issuedForWeek: command.issuedForWeek, payload: structuredClone(command.payload),
      };
    }
  }
  delete oldResearch.assistantsByCompany;
}
