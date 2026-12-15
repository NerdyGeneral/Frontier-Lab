import type { GameState } from '../contracts/types';
import { REGIONS, TERRITORIES } from '../content/global-markets';
import { fixedCosts } from '../modules/expansion-projects';
import { formatMoney } from '../core/math';

export function ServiceExposure({ game: s, offer, links }: { game: GameState; offer: string; links?: boolean }) {
  const id = s.playerCompanyId;
  const regions = REGIONS.flatMap((r) => {
    const m = s.slices.products.expansion?.markets[r],
      d = m?.desks[id];
    return m && d?.active && d.config.offer === offer
      ? [
          {
            r,
            accounts: d.accounts,
            buyer: m.buyer.owner === id && m.buyer.through > s.week ? TERRITORIES[r].buyer : '',
            cost: fixedCosts(s, r, id, d.config, s.week + 1),
          },
        ]
      : [];
  });
  if (!regions.length) return null;
  const buyers = regions.map((q) => q.buyer).filter(Boolean);
  return (
    <div className="global-notice">
      <strong>
        {regions.reduce((v, t) => v + t.accounts, 0).toLocaleString('en-US')} accounts across {regions.length} linked markets
      </strong>
      <p>
        Pausing stops regional requests. Fixed bills continue at {formatMoney(regions.reduce((v, t) => v + t.cost, 0))} next
        week. {buyers.length ? 'Agreements at risk include ' + buyers.join(', ') + '.' : ''}
      </p>
      {links && (
        <p>
          Manage one region instead{' '}
          {regions.map((t) => (
            <a key={t.r} href={'#global-markets/' + t.r}>
              {' '}
              · {t.r.replace('-', ' ')} ↗
            </a>
          ))}
        </p>
      )}
    </div>
  );
}
