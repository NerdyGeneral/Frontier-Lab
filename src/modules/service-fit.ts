import { RESOURCE_SCALE as U, type GameContent, type GameState, type ProductOffer } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { getCompatibleComputePools } from './compute-pools';
import { productDemand, standardServingRequests } from './products';
import { commercialCapacityRequests } from './business';
import { pilotFollowOnRequests } from './pilot-follow-on';
import { rememberFor } from '../core/canonical';

/** One request must fit one compatible pool. Keep trial work, history and other live offers
 * reserved before scaling the current mix of paid accounts. This is an estimate, not admission. */
export function serviceFit(state: Readonly<GameState>, p: ProductOffer, modelId: string, content: GameContent = CONTENT) {
  const calculate = () => {
    const { products, compute } = state.slices, f = compute.fleets[p.companyId], deployment = products.deployments[p.deploymentId];
    const next = { ...state, slices: { ...state.slices, products: { ...products, deployments:
      { ...products.deployments, [deployment.id]: { ...deployment, modelId } } } } };
    const d = productDemand(next, p, content, state.week + 1);
    const requests = standardServingRequests(next, content, state.week + 1, p.companyId);
    if (p.companyId===state.playerCompanyId)
      requests.push(...commercialCapacityRequests(next,p.companyId),...pilotFollowOnRequests(next,state.week+1));
    const own = requests.find(r => r.taskId === p.id);
    const other = requests.filter(r => r.taskId !== p.id);
    const available = Math.max(0, f.allocation.serving - other.reduce((n,r) => n+r.normalizedWorkCUw,0));
    const pools = own ? getCompatibleComputePools(next,p.companyId,own,content) : [];
    const headroom = 1 + (own?.headroomBps ?? content.firstSale.servingHeadroomBps)/10000;
    const memoryEach = d.meter.sessionMemory + Math.ceil(d.historyMemory/Math.max(1,d.accounts));
    const fixedMemory = Math.max(0,d.memory - d.accounts * memoryEach);
    const workEach = d.accounts ? Math.ceil(d.paidWork/d.accounts) : d.contract.allowance*d.meter.work;
    const work = Math.ceil((d.paidWork+d.trialWork)*headroom);
    const options = pools.map(pool => {
      const cap = Math.min(available,pool.capacityCU)*pool.servingBps/10000;
      const memory = Math.max(0,pool.memoryMU - (pools.length === 1 ? other.reduce((n,r) => n+r.memoryMU,0) : 0));
      const byWork = Math.floor((cap/headroom-d.trialWork)/Math.max(1,workEach));
      const byMemory = Math.floor((memory-fixedMemory)/Math.max(1,memoryEach));
      return { memory, cap, capacity: Math.max(0, Math.min(byWork,byMemory)), fits: cap>=work && memory>=d.memory };
    }).sort((a,b)=>Number(b.fits)-Number(a.fits)||b.capacity-a.capacity||b.memory-a.memory);
    const best = options[0] ?? { memory:0, cap:0, capacity:0, fits:false };
    const bill = state.slices.products.lastUsage[p.id];
    const weeklyCost = Math.ceil(Math.max(work/U,d.memory/(2*U))*content.opening.rentCentsPerCUWeek);
    return { ...best, accounts:d.accounts, requiredMU:d.memory, work, weeklyCost, revenue:bill?.billedCents ?? 0,
      memoryFloor: Math.ceil(d.memory/(2*U))*U, viable: !d.accounts || (bill?.billedCents ?? 0) > weeklyCost };
  };
  return content===CONTENT ? rememberFor(state,'service-fit:'+p.id+':'+modelId,calculate) : calculate();
}
