'use client';

import { useMemo } from 'react';
import type { StudioIntent, StudioPanelId } from '../core/studio-tasks';
import type { GameState } from '../contracts/types';
import { getGameSectionVisibility } from './guide-links';
import { useStudioTaskActions, useStudioTechnologyTrialSelection } from './studio-interaction-context';
import { getStudioPanelLock } from './studio-navigation';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { StudioResearchTree, type DiscoverySelection } from './studio-research-tree';

/** What the Discoveries list should open for one navigation into the section:
 * a discovery, an era, a trial, the architecture program or the list of
 * discoveries still waiting on a trial. Plain navigation keeps the last view. */
export function getDiscoverySelection(game: GameState, requestedPanel: StudioPanelId | null, intent: StudioIntent | null, requestId: number): DiscoverySelection | null {
  if (intent?.kind === 'research-method') return { requestId, researchId: intent.researchId };
  if (intent?.kind === 'research-era') return { requestId, era: intent.era };
  if (intent?.kind === 'technology-trial') {
    const trial = intent.trialId ? game.slices.research.technologyTrials[intent.trialId] : undefined;
    if (intent.trialId && !trial) return { requestId, focus: 'trials', unavailableReason: 'That trial is no longer in this save. Discoveries that still need a trial are listed.' };
    return { requestId, focus: 'trial', ...(intent.trialId ? { trialId: intent.trialId } : {}), ...(intent.researchId ?? trial?.researchId ? { researchId: intent.researchId ?? trial?.researchId } : {}) };
  }
  if (intent?.kind === 'task' && intent.task === 'architecture-research') return { requestId, focus: 'architecture' };
  if (intent?.kind === 'task' && intent.task === 'technology-trial') return { requestId, focus: 'trials' };
  if (requestedPanel === 'research-programs') return { requestId, focus: 'architecture' };
  if (requestedPanel === 'sandboxes-trials') return { requestId, focus: 'trials' };
  return null;
}

/** Discoveries: every technology in one list beside its detail, where it is
 * funded, proven with a trial and followed to its prerequisites. */
export function DiscoveriesScreen({ game, view, canAct, onQueue, requestedPanel, intent, requestId, onOpenPanel }: StudioSectionScreenProps) {
  const actions = useStudioTaskActions();
  const trialSelection = useStudioTechnologyTrialSelection();
  const selection = useMemo(() => {
    const base = getDiscoverySelection(game, requestedPanel, intent, requestId);
    return base && trialSelection?.unavailableReason && intent?.kind === 'technology-trial' ? { ...base, unavailableReason: trialSelection.unavailableReason } : base;
    // The game changes every week; a selection is read once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, requestedPanel, intent]);
  const catalogLock = getStudioPanelLock('research', getGameSectionVisibility(game, view));
  const openPanel = (panelId: string, researchId?: string) => actions?.applyResearch ? actions.applyResearch(panelId, researchId) : onOpenPanel(panelId as StudioPanelId);
  return <StudioResearchTree initialFilter={selection || catalogLock?'all':'available'} game={game} canAct={canAct} onQueue={onQueue} onOpenPanel={openPanel} catalogLock={catalogLock} selection={selection} />;
}

export default DiscoveriesScreen;
