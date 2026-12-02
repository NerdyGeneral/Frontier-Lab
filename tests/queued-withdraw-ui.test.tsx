import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { createInitialState, submitCommand } from '../src/core/index';
import { JournalPanel } from '../src/ui/journal-panel';

function queuedGame() {
  const queued = submitCommand(createInitialState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id }, CONTENT, 'prepare');
  assert.ok(queued.accepted, queued.reason?.message);
  return queued.state;
}
const withdrawButtons = (html: string) => [...html.matchAll(/<button\b([^>]*)>Withdraw<\/button>/g)].map(match => match[1]);

test('each queued change in the company log offers Withdraw when the player controls the lab', () => {
  const game = queuedGame();
  const html = renderToStaticMarkup(<JournalPanel game={game} canAct onWithdraw={() => assert.fail('Rendering must not withdraw anything.')} />);
  const buttons = withdrawButtons(html);
  assert.equal(buttons.length, 1);
  assert.match(buttons[0], /aria-label="Withdraw [^"]+"/);
  assert.doesNotMatch(buttons[0], /\bdisabled=/);
});

test('Withdraw is disabled for an observer and absent where no handler is given', () => {
  const game = queuedGame();
  const observer = withdrawButtons(renderToStaticMarkup(<JournalPanel game={game} canAct={false} onWithdraw={() => undefined} />));
  assert.equal(observer.length, 1);
  assert.match(observer[0], /\bdisabled=/);
  assert.equal(withdrawButtons(renderToStaticMarkup(<JournalPanel game={game} />)).length, 0);
  assert.equal(withdrawButtons(renderToStaticMarkup(<JournalPanel game={createInitialState()} canAct onWithdraw={() => undefined} />)).length, 0);
});
