import assert from 'node:assert/strict';
import type { CommandPayload, GameState } from '../../src/contracts/types';
import type { StudioCommandFlow } from '../../src/ui/studio-interaction-context';

/** A Studio command flow for static rendering. Rendering must never submit,
 * pause, navigate or withdraw; the confirmation rows render as a marker. */
export function renderOnlyCommandFlow(): StudioCommandFlow {
  const never = () => assert.fail('Rendering must never act on the company');
  return {
    submit: () => never(),
    pause: never,
    viewQueue: never,
    withdraw: never,
    renderReview: ({ payload }) => <div data-test-review={payload.kind} />,
  };
}

/** Studio's in-place command path for retained-hook UI tests: the press is
 * checked against the state the player saw and queued at once. */
export function queueingCommandFlow(state: () => GameState, queue: (payload: CommandPayload) => void): StudioCommandFlow {
  return {
    submit: (payload, quotedState) => {
      assert.equal(quotedState, state(), 'The Studio command flow receives the actual quoted state');
      const week = state().week;
      queue(payload);
      return Promise.resolve({ status: 'accepted', commandId: 'test-' + payload.kind, effectiveWeek: week + 1 });
    },
    pause: () => undefined,
    viewQueue: () => undefined,
    renderReview: ({ payload }) => <div data-test-review={payload.kind} />,
  };
}
