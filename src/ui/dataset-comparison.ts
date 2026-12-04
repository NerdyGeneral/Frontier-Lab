import type { DataPacket, GameState } from '../contracts/types';
import { datasetAvailableForNewWork } from '../modules/dataset-availability';
import { packetSources } from '../modules/lab-planner';

export type DatasetRelationship = 'newer' | 'earlier' | 'branch' | 'shared-sources';

function datasetLineage(packets: readonly DataPacket[]) {
  const byId = new Map(packets.map(packet => [packet.id, packet]));
  const sourceKey = new Map(packets.map(packet => [packet.id, JSON.stringify(packetSources(packet))]));

  // A matching source set groups comparisons. Only a recorded parent chain
  // establishes that one exact version succeeds another.
  function ancestors(packet: DataPacket) {
    const result = new Set<string>(), seen = new Set([packet.id]);
    let parentId = packet.parentPacketId;
    while (parentId && !seen.has(parentId)) {
      const parent = byId.get(parentId);
      if (!parent || sourceKey.get(parentId) !== sourceKey.get(packet.id)) break;
      result.add(parentId);
      seen.add(parentId);
      parentId = parent.parentPacketId;
    }
    return result;
  }

  return { ancestors, sourceKey };
}

export function compareDatasetVersions(packets: readonly DataPacket[], selected: DataPacket) {
  const { ancestors, sourceKey } = datasetLineage(packets), earlier = ancestors(selected);
  const rank: Record<DatasetRelationship, number> = { newer: 0, earlier: 1, branch: 2, 'shared-sources': 3 };
  return packets.filter(packet => packet.id !== selected.id && sourceKey.get(packet.id) === sourceKey.get(selected.id)).map(packet => {
    const lineage = ancestors(packet);
    const relation: DatasetRelationship = lineage.has(selected.id) ? 'newer' : earlier.has(packet.id) ? 'earlier'
      : [...lineage].some(id => earlier.has(id)) ? 'branch' : 'shared-sources';
    return { packet, relation };
  }).sort((left, right) => rank[left.relation] - rank[right.relation]
    || Number(!!left.packet.archived) - Number(!!right.packet.archived)
    || Number(right.packet.prepared) - Number(left.packet.prepared)
    || (right.packet.revision ?? 0) - (left.packet.revision ?? 0)
    || left.packet.name.localeCompare(right.packet.name) || left.packet.id.localeCompare(right.packet.id));
}

export function getDatasetArchiveCandidates(game: GameState, packets: readonly DataPacket[]) {
  const { ancestors } = datasetLineage(packets), successors = new Map<string, DataPacket>();
  const readyRevisions = packets.filter(packet => packet.parentPacketId && packet.prepared && packet.readyUnits > 0
    && datasetAvailableForNewWork(game, game.playerCompanyId, packet.id));
  readyRevisions.sort((left, right) => right.qualityBps - left.qualityBps
    || (right.revision ?? 0) - (left.revision ?? 0) || left.id.localeCompare(right.id));
  for (const packet of readyRevisions) {
    for (const id of ancestors(packet)) {
      if (!successors.has(id)) successors.set(id, packet);
    }
  }
  // An unprepared packet can be an archive candidate without having a successor.
  const candidates = new Map<string, DataPacket | null>();
  for (const packet of packets) {
    if (packet.archived) continue;
    const successor = successors.get(packet.id);
    if (!packet.prepared || successor) candidates.set(packet.id, successor ?? null);
  }
  return candidates;
}
