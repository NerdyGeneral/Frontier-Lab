'use client';

import { useId, useMemo, useState } from 'react';
import { CONTENT } from '../content/catalog';
import type { CommandPayload, GameState } from '../contracts/types';
import { formatMoney } from '../core/math';
import { getHardwarePurchasePreview } from '../modules/hardware-purchase-preview';
import type { TrainingPlacement, TrainingReadiness } from '../modules/training-readiness';
import { ActionControl } from './components';
import { trainingMemory } from './training-readiness-summary';

interface TrainingMemoryRackProps {
  game: GameState;
  placement: TrainingPlacement;
  readiness: TrainingReadiness;
  infrastructureAvailable: boolean;
  canAct: boolean;
  onQueue: (payload: CommandPayload) => void;
}

const RACK_FIT_BLOCKERS = {
  'pinned-elsewhere': 'The draft is pinned to another pool.',
  'requires-fabric': 'This site needs active fast fabric for the draft.',
  workload: 'This pool does not support the draft’s training workload.',
  'model-fit': 'This hardware does not meet the draft’s fit requirement.',
};

export function TrainingMemoryRack(props: TrainingMemoryRackProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const awaitingInstallation = Object.values(props.game.slices.compute.racks).some(rack => rack.companyId === props.game.playerCompanyId
    && (rack.status === 'inventory' || rack.status === 'installing' || rack.status === 'ordered'));
  return <div className="training-memory-rack">
    <button type="button" className="training-text-action" aria-expanded={open} aria-controls={id} onClick={() => setOpen(current => !current)}>Preview a GPU rack</button>
    {!open && awaitingInstallation && <p className="small-note"><a href="#infrastructure">Review rack delivery and installation</a></p>}
    <div id={id} hidden={!open}>{open && <TrainingRackQuote {...props} />}</div>
  </div>;
}

function TrainingRackQuote({ game, placement, readiness, infrastructureAvailable, canAct, onQueue }: TrainingMemoryRackProps) {
  const owner = game.playerCompanyId;
  const [hardwareId, setHardwareId] = useState('memory-rich');
  const [selectedLocation, setLocation] = useState('');
  const facilities = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner).sort((a, b) => a.name.localeCompare(b.name));
  const defaultSite = readiness.requiresFastFabric ? facilities.find(site => site.status === 'active'
    && readiness.pools.some(pool => pool.id.startsWith(`owned:${site.id}:`))) : undefined;
  const location = selectedLocation || defaultSite?.id || 'colocation';
  const payload = { kind: 'order_rack' as const, hardwareId, location };
  const preview = useMemo(() => getHardwarePurchasePreview(game, { kind: 'order_rack', hardwareId, location }, CONTENT, placement),
    [game, hardwareId, location, placement]);
  const { training, destinationPool, arrivalWeek, earliestOnlineWeek } = preview;
  const currentPool = destinationPool && readiness.pools.find(pool => pool.id === destinationPool.id);
  const free = training?.freeMU ?? null;
  const helps = free !== null && free > (readiness.largestCompatibleFreeMU ?? readiness.largestCompatiblePoolMU);

  return <div className="training-rack-quote">
    <div className="training-rack-options">
      <label>Hardware<select value={hardwareId} onChange={event => setHardwareId(event.target.value)}>{CONTENT.hardware.map(hardware => <option key={hardware.id} value={hardware.id}>{hardware.name}</option>)}</select></label>
      <label>Destination<select value={location} onChange={event => setLocation(event.target.value)}><option value="colocation">Rented colocation</option>{facilities.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
    </div>
    {arrivalWeek !== null && <p className="small-note">{!helps && `${formatMoney(preview.upfrontCostCents)} · `}Delivery Week {arrivalWeek}. {earliestOnlineWeek === null ? 'Online date unavailable with the current site setup.' : `Online from Week ${earliestOnlineWeek} at the earliest, after installation.`}</p>}
    {destinationPool && training?.compatibilityReason && <p className="small-note">{destinationPool.name}. {RACK_FIT_BLOCKERS[training.compatibilityReason]}</p>}
    {destinationPool && training && free !== null && <p className="small-note"><strong>{destinationPool.name}</strong> would have {trainingMemory(free)} free after earlier work{currentPool?.freeMU != null ? `, compared with ${trainingMemory(currentPool.freeMU)} now` : readiness.pools.length ? ' in a separate pool' : ''}. {training.shortfallMU ? `Still short by ${trainingMemory(training.shortfallMU)}.` : 'The draft’s memory fits in this pool.'}</p>}
    {training?.grantReason && !training.grantedPoolName && free !== null && training.shortfallMU === 0 && <p className="small-note">{training.grantReason}</p>}
    {preview.destinationBottleneck && <p className="small-note">{preview.destinationBottleneck}</p>}
    {preview.outcome === 'tradeoff' && <p className="small-note">Some work would receive less compute or memory after installation with current resources.</p>}
    {preview.reason && !helps && <p className="small-note" role="status">{preview.reason.message}</p>}
    {!preview.reason && !training && <p className="small-note">Connected memory could not be estimated for this draft.</p>}
    {free !== null && !helps && readiness.largestCompatibleFreeMU !== null && <p className="small-note">The current setup already offers {trainingMemory(readiness.largestCompatibleFreeMU)} free in one pool.</p>}
    {helps && <ActionControl game={game} payload={payload} label="Order this GPU rack" canAct={canAct} onQueue={onQueue} compact />}
    {infrastructureAvailable ? <a href="#infrastructure">Review rack inventory and installation</a>
      : <p className="small-note">Rack delivery and installation appear in Infrastructure after an order is applied.</p>}
  </div>;
}
