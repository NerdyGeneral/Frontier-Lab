import { REGIONS } from '../content/global-markets';
import type { GameState, GameCommand, CommandQuote, Rejection } from '../contracts/types';
import { cycle, has } from './expansion-projects';
import { formatMoney } from '../core/math';

export function queueSupply(s: GameState, assess: (cmd: GameCommand) => { quote?: CommandQuote; rejection?: Rejection }) {
  const x = s.slices.products.expansion,
    id = s.playerCompanyId,
    week = s.week + 1;
  if (!x) return;
  for (const r of REGIONS) {
    const m = x.markets[r];
    if (!m?.supplierSize || week > m.supplierUntil || (m.supplierUntil - week) % 4 !== 0) continue;
    if (cycle(s, week).type === 4 && !has(x, 'supplier', week, r)) {
      m.supplierLog = 'Supplier disruption · shipment skipped without charge.';
      continue;
    }
    const cmd: GameCommand = {
      companyId: id,
      issuedForWeek: week,
      id: 'supplier-' + s.nextId,
      payload: {
        kind: 'buy_materials',
        region: r,
        commodity: 'kits',
        quantity: m.supplierSize,
        useContract: false,
      },
    };
    if (s.queuedCommands.length >= 128) {
      m.supplierLog = 'Queue full · shipment skipped.';
      continue;
    }
    const { quote, rejection } = assess(cmd);
    if (rejection || !quote) {
      m.supplierLog = rejection?.message ?? 'Shipment unavailable.';
      continue;
    }
    cmd.reservedCents = quote.upfrontCostCents;
    s.queuedCommands.push(cmd);
    s.nextId++;
    m.supplierLog = 'Order for Week ' + week + ' · ' + m.supplierSize + ' kits · ' + formatMoney(cmd.reservedCents);
  }
}
