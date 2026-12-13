/**
 * Erlang C (M/M/c queue) in the browser, for the dock-count what-if.
 *
 * Analytic approximation: treats each hour as a steady-state queue with
 * Poisson arrivals (lambda trucks/h), exponential service (mu trucks/h per
 * dock) and c docks. Real docks never reach steady state within an hour and
 * service is less variable than exponential, so this is a quick sizing tool
 * shown next to the (more faithful) Python simulation.
 */

export interface ErlangResult {
  stable: boolean; // false when arrivals >= total dock capacity (queue grows without limit)
  pWait: number; // probability a truck has to wait
  avgWaitMin: number; // mean wait in queue
  p90WaitMin: number; // 90th percentile wait
  utilisation: number; // lambda / (c * mu)
}

export function erlangC(lambda: number, mu: number, c: number): ErlangResult {
  const a = lambda / mu; // offered load in "erlangs" (docks' worth of work)
  const rho = a / c;
  if (lambda <= 0) return { stable: true, pWait: 0, avgWaitMin: 0, p90WaitMin: 0, utilisation: 0 };
  if (rho >= 1) return { stable: false, pWait: 1, avgWaitMin: Infinity, p90WaitMin: Infinity, utilisation: rho };

  // Sum_{k<c} a^k/k!, built iteratively to avoid huge factorials.
  let term = 1; // a^0 / 0!
  let sum = 1;
  for (let k = 1; k < c; k++) {
    term *= a / k;
    sum += term;
  }
  const top = term * (a / c) * (c / (c - a)); // a^c / c! * c / (c - a)
  const pWait = top / (sum + top);

  const drain = c * mu - lambda; // trucks/hour the docks clear beyond arrivals
  const avgWaitMin = (pWait / drain) * 60;
  // For M/M/c, P(wait > t) = pWait * exp(-drain * t)  =>  solve for 10% tail.
  const p90WaitMin = pWait <= 0.1 ? 0 : (Math.log(pWait / 0.1) / drain) * 60;
  return { stable: true, pWait, avgWaitMin, p90WaitMin, utilisation: rho };
}
