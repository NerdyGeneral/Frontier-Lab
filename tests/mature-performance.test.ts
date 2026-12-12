import test from 'node:test';
import assert from 'node:assert/strict';
import { freezeDeep } from '../src/core/canonical';
import { advanceWeek } from '../src/core/engine';
import { nextAdmissions } from '../src/modules/admission-outlook';
import { readFileSync } from 'node:fs';
import { deserializeState } from '../src/core/snapshot';

test('mature weekly settlements stay within a CPU budget and cache one forecast per immutable state',()=>{
  const loaded=deserializeState(readFileSync('tests/fixtures/systems-036-active-published.json','utf8'));
  assert.ok(loaded.ok, loaded.ok?'':loaded.error);
  let game=loaded.state;
  assert.equal(game.week,574);
  const times=[];
  for(let i=0;i<5;i++){
    const current=freezeDeep(game);
    const forecast=nextAdmissions(current);
    assert.equal(nextAdmissions(current),forecast);
    const start=process.cpuUsage();
    const tick=advanceWeek(current);
    const cpu=process.cpuUsage(start);
    times.push((cpu.user+cpu.system)/1000);
    assert.ok(tick.accepted,tick.reason?.message);
    game=tick.state;
    assert.equal(current.week,574+i);
    for(const [id,value] of Object.entries(forecast)){
      const actual=game.slices.markets.trials.filter(t=>t.productId===id&&t.createdWeek===game.week);
      assert.equal(value.total,actual.reduce((sum,t)=>sum+t.count,0));
    }
  }
  // Allow for slower machines and debug checks. CPU time excludes time waiting on other suites.
  assert.ok(times.sort((a,b)=>a-b)[2]<650,'Unexpected mature CPU cost (ms) '+times.join(', '));
});
