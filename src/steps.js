/* Long work in small steps. The work is written as a generator that yields often. runNow()
   does all of it at once, as a race start needs; runSlowly() stops every few milliseconds, so
   the page can draw and answer clicks in between. */

const SLICE = 8; // ms

const channel = new MessageChannel();
const waiting = [];
channel.port1.onmessage = () => waiting.shift()?.();

/* Let the browser do what it has to do, then go on at once. */
export const breathe = () => new Promise((r) => { waiting.push(r); channel.port2.postMessage(0); });

export function runNow(work) {
  let r = work.next();
  while (!r.done) r = work.next();
  return r.value;
}

/* Resolves to undefined when wanted() turns false on the way. */
export async function runSlowly(work, wanted = () => true) {
  await breathe();
  if (!wanted()) return undefined;
  let from = performance.now();
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
    if (performance.now() - from > SLICE) {
      await breathe();
      if (!wanted()) return undefined;
      from = performance.now();
    }
  }
}

/* Work whose result everyone shares, like a picture. It is done once; when somebody needs it
   at once while it is still being made step by step, they finish it. */
export function shared(make) {
  let job = null;
  let done = false;
  let value;
  return function* steps() {
    job ||= make();
    while (!done) {
      const r = job.next();
      if (r.done) {
        done = true;
        value = r.value;
        job = null;
      } else yield;
    }
    return value;
  };
}
