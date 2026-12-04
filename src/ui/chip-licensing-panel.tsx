'use client';

import { useId, useState } from 'react';
import { CHIP_LICENSE_RULES } from '../content/industry/chip-licensing';
import { formatMoney } from '../core/math';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 5;

export function ChipLicensingPanel({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>) {
  const id = useId(), owner = game.playerCompanyId;
  const [designId, setDesign] = useState<string>(), [rivalId, setRival] = useState<string>(), [tab, setTab] = useState('overview'), [page, setPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const designs = Object.values(game.slices.compute.chipDesigns).filter(design => design.companyId === owner && design.status === 'validated');
  const contracts = Object.values(game.slices.industry.chipLicenses).filter(licence => licence.licensorId === owner);
  const rivals = Object.values(game.slices.markets.rivals).filter(rival => !rival.withdrawn);
  const design = designs.find(row => row.id === designId) ?? designs[0];
  const rival = rivals.find(row => row.companyId === rivalId) ?? rivals[0];
  const records = contracts.filter(row => row.designId === design?.id).sort((a, b) => b.startWeek - a.startWeek || a.id.localeCompare(b.id));
  const deliveries = Object.values(game.slices.compute.chipBatches).filter(batch => batch.companyId === owner && batch.status === 'delivered');
  const current = Math.min(page, Math.max(0, Math.ceil(designs.length / PAGE_SIZE) - 1));
  const history = Math.min(historyPage, Math.max(0, Math.ceil(records.length / PAGE_SIZE) - 1));
  return <SystemWorkspace id={id} label="Chip design licensing" listLabel="Qualified chip designs" selectedId={design?.id ?? null}
    onSelect={value => { setDesign(value); setTab('overview'); setHistoryPage(0); }}
    groups={[{ id: 'designs', items: designs.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(row => ({
      id: row.id, title: row.name, meta: deliveries.some(batch => batch.designId === row.id) ? 'Production delivered' : 'Needs a delivered batch',
    })) }]}
    empty={<p>Qualify a prototype and deliver a production batch to offer a design licence.</p>}
    listFooter={<WorkspacePager label="Licensed chip designs" page={current} count={designs.length} size={PAGE_SIZE} onChange={setPage} />}
    detail={design ? { title: design.name, eyebrow: 'Chip design', tabsLabel: 'Chip licence details', activeTab: tab, onTabChange: setTab,
      tabs: [
        { id: 'overview', label: 'Overview', content: <>
          <Metrics><Metric label="Delivered batches">{deliveries.filter(batch => batch.designId === design.id).length}</Metric><Metric label="Active licences">{records.filter(row => row.status === 'active').length}</Metric>
            <Metric label="Royalties earned">{formatMoney(records.reduce((total, row) => total + row.earnedCents, 0))}</Metric></Metrics>
          <p>A licensed rival can order foundry racks using this design for {CHIP_LICENSE_RULES.termWeeks} weeks. Royalties are based on this design and the buyer’s budget.</p>
        </> },
        { id: 'history', label: 'History', content: records.length ? <>
          <ul className="industry-history">{records.slice(history * PAGE_SIZE, (history + 1) * PAGE_SIZE).map(row => <li key={row.id}>
            <strong>{game.slices.company.companies[row.licenseeId]?.name ?? row.licenseeId}</strong>
            <span>{row.status} · started Week {row.startWeek} · {row.weeksPaid} / {row.termWeeks} weeks paid · {formatMoney(row.earnedCents)} earned</span>
          </li>)}</ul><WorkspacePager label="Chip licence history" page={history} count={records.length} size={PAGE_SIZE} onChange={setHistoryPage} />
        </> : <p>No licence agreements for this design.</p> },
      ],
      action: tab === 'overview' ? <>
        <label className="line-control">Licence to<select value={rival?.companyId ?? ''} onChange={event => setRival(event.target.value)}>
          <option value="" disabled>Choose a rival</option>{rivals.map(row => <option key={row.companyId} value={row.companyId}>{game.slices.company.companies[row.companyId]?.name ?? row.companyId}</option>)}
        </select></label>
        <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={rival ? { kind: 'license_chip_design', designId: design.id, rivalId: rival.companyId } : null} label="License chip design" emptyReason="Choose an active rival to review its terms." />
      </> : null,
    } : null} />;
}
