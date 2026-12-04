'use client';

import { useMemo } from 'react';
import type { CommandPayload, GameState } from '../contracts/types';
import { formatUnits } from '../core/math';
import { getTrainingCloudUpgrade } from '../modules/training-memory-cloud';
import type { TrainingPlacement, TrainingReadiness } from '../modules/training-readiness';
import { ActionControl } from './components';

export function TrainingCloudMemoryAction({ game, placement, readiness, canAct, onQueue }: {
  game: GameState; placement: TrainingPlacement; readiness: TrainingReadiness; canAct: boolean;
  onQueue: (payload: CommandPayload) => void;
}) {
  const upgrade = useMemo(() => getTrainingCloudUpgrade(game, placement, readiness), [game, placement, readiness]);
  if (!upgrade) return null;
  if (upgrade.kind === 'pending') return <p className="small-note">A cloud capacity change is already scheduled. Advance a week to see the updated training estimate.</p>;
  if (upgrade.kind === 'limit') return <p className="small-note">The general cloud rental limit does not provide enough free memory for this draft.</p>;
  if (upgrade.kind !== 'offer') return <p className="small-note">This workload’s cloud expansion could not be confirmed. Review the current Compute plan for alternatives.</p>;
  return <div className="training-cloud-memory-action">
    <p className="small-note">Add {formatUnits(upgrade.additionalMemoryMU)} MU to General cloud. This leaves about {formatUnits(upgrade.projectedFreeMU)} MU free under the current workload. The weekly rental continues until you reduce it.</p>
    <ActionControl game={game} payload={upgrade.payload} canAct={canAct} onQueue={onQueue} label="Rent more cloud memory" compact />
  </div>;
}
