import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { submitCommand } from '../src/core/engine';
import { formatMoney } from '../src/core/math';
import { StudioQueuedChanges } from '../src/ui/studio-work-queue-groups';
import { createPlayerOnlyState } from './fixtures/player-only';

test('queued changes show the next billing boundary, the quoted fee, and a separate withdrawal choice', () => {
  const queued = submitCommand(createPlayerOnlyState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id });
  assert.ok(queued.accepted);
  const game = queued.state;
  game.queuedCommands.unshift({ ...game.queuedCommands[0], id: 'later-control', issuedForWeek: game.week + 3, reservedCents: 0 });
  const html = renderToStaticMarkup(<StudioQueuedChanges game={game} canAct={true} onWithdraw={assert.fail} onViewPlan={assert.fail} page={0}
    onPage={() => assert.fail('Rendering must not change the queue page.')} />);
  assert.match(html, /Scheduled for Week 1<small>1 change<\/small>/);
  assert.ok(html.includes(`${formatMoney(CONTENT.preparation.feeCents)} reserved for Week 1`));
  assert.match(html, />W1<\/span>/);
  assert.match(html, />W3<\/span>/);
  assert.match(html, /No upfront fee/);
  assert.ok(html.includes(`aria-label="Withdraw Prepare training data · ${CONTENT.starterData.name} · Week 1">Withdraw change`));
});
