'use client';

import { useEffect, useRef, useState } from 'react';
import { regionalEnergyTerms } from '../content/facility-regions';
import { AI_LAWS, JURISDICTION_IDS } from '../content/governance/jurisdictions';
import { WORLD_REGIONS, WORLD_REGION_JURISDICTIONS } from '../content/industry/world-regions';
import type { JurisdictionId } from '../contracts/world';
import { formatMoney } from '../core/math';
import { effectiveGovernance } from '../modules/governance-profile';
import { getIndustryEnergyView } from '../modules/industry-energy';
import { getGovernmentView } from '../modules/world-certificates';
import { ActionControl, Metric, Metrics, Section } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { WorldLockedNote } from './world-unlock';
import { afterNavigation } from './scroll-after-navigation';
import { ScreenTabs, screenPanel } from './screen-tabs';

type GovernmentView = ReturnType<typeof getGovernmentView>;
const ACCESS_ROWS = 5;

function JurisdictionSiteRates({ game, jurisdictionId }: Pick<PanelProps, 'game'> & { jurisdictionId: JurisdictionId }) {
  const energy = getIndustryEnergyView(game), owner = game.playerCompanyId;
  const regions = WORLD_REGIONS.filter(region => WORLD_REGION_JURISDICTIONS[region.id] === jurisdictionId);
  const owned = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner);
  return <>
    <p>Regional electricity rates affect operating sites. Actual bills also reflect your tariff and usage.</p>
    <div className="table-scroll"><table className="compact-table world-rates-table"><caption>Regional site and electricity rates</caption>
      <thead><tr><th scope="col">Region</th><th scope="col">Electricity basis</th><th scope="col">Owned sites</th><th scope="col">{energy.latestBill ? 'Electricity · Week ' + energy.latestBill.week : 'Last electricity bill'}</th></tr></thead>
      <tbody>{regions.map(region => {
        const bill = energy.regions.find(item => item.id === region.id);
        const sites = owned.filter(site => regionalEnergyTerms(site.region).worldRegion === region.id);
        return <tr key={region.id}>
          <th scope="row"><a href={'#world-map/' + region.id}>{region.name}</a></th>
          <td>{bill ? percent(bill.energyBasisBps) + (bill.maximumEnergyBasisBps === bill.energyBasisBps ? '' : '–' + percent(bill.maximumEnergyBasisBps)) : percent(region.energyBasisBps)}</td>
          <td>{sites.length ? sites.map(site => <a className="world-site-link" key={site.id} href={'#sites/' + encodeURIComponent(site.id)}>{site.name}</a>) : 'None'}</td>
          <td>{bill ? formatMoney(bill.chargedCents) : 'No recorded charge'}</td>
        </tr>;
      })}</tbody></table></div>
    <div className="world-record-links"><a href="#energy">Open electricity rates and bills</a><a href="#sites">Compare site construction and overhead</a></div>
  </>;
}

/** Pick the model to certify or put forward for the grant: buttons for a few models, a list for many. */
function ModelChoice({ exact, value, onChange }: { exact: GovernmentView; value: string; onChange: (modelId: string) => void }) {
  const valid = new Set(exact.certificates.filter(item => item.status === 'valid' && item.level >= exact.requestedLevel).map(item => item.modelId));
  const note = (model: GovernmentView['models'][number]) => valid.has(model.modelId) ? 'Certified' : model.certificationReason ? 'Check requirements' : 'Eligible';
  if (!exact.models.length) return <p className="small-note">You have no model that can be put forward here yet. <a href="#models">Open Models</a></p>;
  if (exact.models.length >= 4) return <label className="line-control world-model-picker">Model<select value={value} onChange={event => onChange(event.target.value)}>
    {exact.models.map(model => <option key={model.modelId} value={model.modelId}>{model.name} · {note(model)}</option>)}
  </select></label>;
  return <fieldset className="world-model-choice"><legend>Model</legend>{exact.models.map(model => <label key={model.modelId}>
    <input type="radio" name={'jurisdiction-model-' + exact.definition.id} value={model.modelId} checked={value === model.modelId} onChange={() => onChange(model.modelId)} />
    <span>{model.name}</span><small>{note(model)}</small></label>)}</fieldset>;
}

type JurisdictionTab = 'law' | 'access' | 'analyst';
const jurisdictionTabId = (tab: JurisdictionTab) => 'jurisdiction-' + tab;

function JurisdictionDetail({ game, canAct, onQueue, exact }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { exact: GovernmentView }) {
  const [draftModel, setDraftModel] = useState<string>();
  const [allAccess, setAllAccess] = useState(false);
  const [tab, setTab] = useState<JurisdictionTab>('law');
  const validCertificates = new Set(exact.certificates.filter(item => item.status === 'valid' && item.level >= exact.requestedLevel).map(item => item.modelId));
  const preferred = exact.models.find(item => validCertificates.has(item.modelId)) ?? exact.models.find(item => !item.certificationReason) ?? exact.models[0];
  const model = exact.models.find(item => item.modelId === draftModel) ?? preferred;
  const measured = model ? effectiveGovernance(game, model.modelId) : null;
  const certificate = model ? exact.certificates.find(item => item.modelId === model.modelId) : undefined;
  const law = AI_LAWS[exact.requestedLevel];
  const regions = WORLD_REGIONS.filter(region => WORLD_REGION_JURISDICTIONS[region.id] === exact.definition.id);
  const id = exact.definition.id;
  return <>
    <header className="jurisdiction-detail-header">
      <h3 id="jurisdiction-detail-title">{exact.definition.name}</h3>
      <span className={'system-workspace-badge tone-' + (exact.jurisdiction.proposal ? 'warning' : 'neutral')}>Tier {exact.jurisdiction.level} · {AI_LAWS[exact.jurisdiction.level].name}</span>
      <p className="world-record-links" aria-label="Regions under this law">{regions.map(region => <a key={region.id} href={'#world-map/' + region.id}>{region.name}</a>)}</p>
    </header>
    <ScreenTabs label={exact.definition.name} value={tab} onChange={setTab} panelId={jurisdictionTabId}
      tabs={[{ id: 'law', label: 'Law & certification' }, { id: 'access', label: 'Market access' }, { id: 'analyst', label: 'Policy analyst' }]} />
    <div className="jurisdiction-tab jurisdiction-law" {...screenPanel(jurisdictionTabId('law'), tab === 'law')}>
    <section aria-labelledby={id + '-law'}>
      <h4 id={id + '-law'}>Law</h4>
      <Metrics><Metric label="Market population share">{exact.definition.marketWeight}%</Metric>
        <Metric label="Government readiness">{percent(exact.jurisdiction.readinessBps)}</Metric>
        <Metric label="Best product access here">{exact.jurisdictionAccessBps != null ? percent(exact.jurisdictionAccessBps) : 'No active product'}</Metric>
        <Metric label="Public budget">{formatMoney(exact.jurisdiction.budgetCents)}</Metric></Metrics>
      {exact.jurisdiction.proposal && <p className="bottleneck">Tier {exact.jurisdiction.proposal.level} ({AI_LAWS[exact.jurisdiction.proposal.level].name}) takes effect in Week {exact.jurisdiction.proposal.effectiveWeek}.</p>}
    </section>
    <section className="jurisdiction-certify" aria-labelledby={id + '-certify'}>
      <h4 id={id + '-certify'}>Certification and grant</h4>
      <p>Tier {exact.requestedLevel} certification needs {percent(law.minAlignmentBps)} effective alignment and {percent(law.minRobustnessBps)} effective robustness, measured by a paid Character audit. A certificate covers one model version in this jurisdiction.</p>
      <ModelChoice exact={exact} value={model?.modelId ?? ''} onChange={setDraftModel} />
      {model && <>
        <Metrics><Metric label="Certificate">{certificate ? `Tier ${certificate.level} · ${certificate.status}` : 'None here'}</Metric>
          <Metric label="Effective alignment / robustness">{measured ? percent(measured.alignment) + ' / ' + percent(measured.robustness) : 'Paid Character audit needed'}</Metric>
          <Metric label="Certification fee">{formatMoney(model.certificationFeeCents)}</Metric>
          <Metric label="Research grant">{exact.grant ? 'Claimed Week ' + exact.grant.week : formatMoney(exact.definition.grantCents)}</Metric></Metrics>
        {certificate?.reason && <p className="small-note">{certificate.reason}</p>}
        <div className="world-record-links">
          <a href={model.auditReportId ? '#models/report/' + encodeURIComponent(model.auditReportId) : '#models/audit/' + encodeURIComponent(model.modelId)}>{model.auditReportId ? 'View Character audit' : 'Open Character evaluation'}</a>
          <a href={'#world-governments/' + id + '/design'}>Design for this law tier</a>
        </div>
      </>}
      <div className="jurisdiction-actions">
        <ActionControl game={game} payload={model ? { kind: 'certify_model', jurisdictionId: id, modelId: model.modelId } : null}
          label="Certify model" taskAction="world-certification" canAct={canAct} onQueue={onQueue} emptyReason="Choose an owned model with the required audit and evidence." />
        {!exact.grant && <ActionControl game={game} payload={model ? { kind: 'claim_government_grant', jurisdictionId: id, modelId: model.modelId } : null}
          label="Claim grant" taskAction="world-certification" canAct={canAct} onQueue={onQueue} emptyReason="Choose an owned model that meets this law." />}
      </div>
    </section>
    <section aria-labelledby={id + '-tenders'}>
      <h4 id={id + '-tenders'}>Tenders</h4>
      <p>Government tenders are bid for with your other contracts. <a href="#contracts-tenders">Open contracts and tenders</a></p>
    </section>
    <details className="inline-details"><summary>Certificate history · {exact.certificates.length}</summary>
      {exact.certificates.length ? <ul className="world-record-list" aria-label="Certificate history">{exact.certificates.map(item => <li key={item.id}>
        <a href={'#models/report/' + encodeURIComponent(item.auditReportId)}>{game.slices.models.versions[item.modelId]?.name ?? 'Saved model'} · Tier {item.level}</a>
        <span>Week {item.issuedWeek} · {item.status}{item.reason && ' · ' + item.reason}</span>
      </li>)}</ul> : <p>Certificates appear after a model qualifies and the certification is paid.</p>}
    </details>
    </div>
    <div className="jurisdiction-tab" {...screenPanel(jurisdictionTabId('access'), tab === 'access')}>
    <section aria-labelledby={id + '-access'}>
      <h4 id={id + '-access'} className="visually-hidden">Market access</h4>
      <p className="small-note">The share of each product&apos;s traffic its models qualify to serve. <a href="#world-containment/exposed-models">Serving controls are under Safety</a>.</p>
      {exact.productAccess.length ? <><div className="table-scroll"><table className="compact-table world-rates-table"><caption>Market access by product</caption>
        <thead><tr><th scope="col">Product</th><th scope="col">Here</th><th scope="col">All jurisdictions</th></tr></thead>
        <tbody>{exact.productAccess.slice(0, allAccess ? undefined : ACCESS_ROWS).map(product => <tr key={product.productId}>
          <th scope="row">{product.name}</th><td>{percent(product.jurisdictionAccessBps)}</td><td>{percent(product.accessBps)}</td>
        </tr>)}</tbody></table></div>
        {!allAccess && exact.productAccess.length > ACCESS_ROWS && <button type="button" className="secondary-button" onClick={() => setAllAccess(true)}>Show all {exact.productAccess.length} products</button>}</>
        : <p>No active products.</p>}
    </section>
    <details className="inline-details"><summary>Sites and electricity rates</summary><JurisdictionSiteRates game={game} jurisdictionId={id} /></details>
    </div>
    <div className="jurisdiction-tab" {...screenPanel(jurisdictionTabId('analyst'), tab === 'analyst')}>
    <section aria-labelledby={id + '-analyst'}>
      <h4 id={id + '-analyst'} className="visually-hidden">Policy analyst</h4>
      <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="world.policy-analyst" />
    </section>
    </div>
  </>;
}

/** World → Jurisdictions: every jurisdiction's law, certification, grant and market access as one list and
 * one detail with three tabs. Regions link to the map; tenders link to Contracts. */
export function GovernmentsPanel({ game, canAct, onQueue }: PanelProps) {
  const intent = useStudioWorldSelection();
  const [selectedId, setSelectedId] = useState<string>(JURISDICTION_IDS[0]);
  const [seen, setSeen] = useState<number | null>(null);
  const detailRef = useRef<HTMLElement>(null);
  const [scrollKey, setScrollKey] = useState(0);
  if (intent?.kind === 'world-jurisdiction' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.jurisdictionId); setScrollKey(key => key + 1);
  }
  useEffect(() => {
    if (!scrollKey) return;
    return afterNavigation(() => {
      // Beside the list on a wide screen, below it on a phone: bring the detail into view either way.
      const detail = detailRef.current;
      if (!detail) return;
      const wide = window.matchMedia?.('(min-width: 761px)').matches;
      if (!wide) detail.scrollIntoView({ block: 'start', behavior: 'auto' });
      detail.focus({ preventScroll: true });
    });
  }, [scrollKey]);
  if (game.slices.world.unlockedWeek === null) return <Section id="world-governments" title="Jurisdictions" className="world-workspace"><WorldLockedNote game={game} /></Section>;
  const rows = JURISDICTION_IDS.map(jurisdictionId => getGovernmentView(game, jurisdictionId));
  const exact = rows.find(row => row.definition.id === selectedId);
  const certificates = rows.flatMap(row => row.certificates);
  const proposal = rows.flatMap(row => row.jurisdiction.proposal ? [{ name: row.definition.name, ...row.jurisdiction.proposal }] : []).sort((a, b) => a.effectiveWeek - b.effectiveWeek)[0];
  const select = (id: string) => { setSelectedId(id); setScrollKey(key => key + 1); };
  return <Section id="world-governments" title="Jurisdictions" className="world-workspace jurisdictions">
    <div className="jurisdictions-layout">
      <div className="jurisdictions-side">
      <p className="jurisdictions-summary" role="status">
        {certificates.length ? `${certificates.filter(item => item.status === 'valid').length} of ${certificates.length} certificates valid` : 'No certificates yet'} · {proposal ? `Next law change: ${proposal.name}, Week ${proposal.effectiveWeek}` : 'No law change announced'}
      </p>
      <ol className="jurisdictions-list" aria-label="Jurisdictions">{rows.map(row => {
        const certified = row.certificates.filter(item => item.status === 'valid').length;
        return <li key={row.definition.id}><button type="button" aria-current={row.definition.id === exact?.definition.id || undefined} aria-controls="jurisdiction-detail" onClick={() => select(row.definition.id)}>
          <strong>{row.definition.name}</strong>
          <span>Tier {row.jurisdiction.level} · {AI_LAWS[row.jurisdiction.level].name}</span>
          <small>{row.jurisdiction.proposal ? `Tier ${row.jurisdiction.proposal.level} from Week ${row.jurisdiction.proposal.effectiveWeek}` : certified ? certified + ' certified ' + (certified === 1 ? 'model' : 'models') : row.grant ? 'Grant claimed' : 'No certificate'}</small>
        </button></li>;
      })}</ol>
      </div>
      <article className="jurisdiction-detail" id="jurisdiction-detail" ref={detailRef} tabIndex={-1} aria-labelledby={exact ? 'jurisdiction-detail-title' : undefined}>
        {exact ? <JurisdictionDetail key={exact.definition.id} game={game} canAct={canAct} onQueue={onQueue} exact={exact} />
          : <p role="status">This jurisdiction is unavailable. Choose one from the list.</p>}
      </article>
    </div>
  </Section>;
}
