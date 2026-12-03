// Prep runs in the background: each week starts when the plan is built; a changed week is re-planned when approved.
// One worker, one job at a time (the local model server takes one request at a time), made at load outside any graph run so it can't
// inherit a node's checkpointer. A result is { ok, sheet } or { ok: false, error }: an unawaited rejection would stop the server.
const keyOf = (threadId, week) => `${threadId}:${week}`;

// run: async (input, signal) -> { sheet, trace, error }; the signal aborts when the job is replaced
function makePrepJobs(run) {
  const jobs = new Map();
  const queue = [];
  let wake = null;

  (async function worker() {
    for (;;) {
      if (!queue.length) await new Promise(resolve => { wake = resolve; });
      const job = queue.shift();
      job.status = 'running';
      let result;
      try {
        result = { ok: true, ...(await run(job.input, job.stop.signal)) };
      } catch (error) {
        result = { ok: false, error: error.message || String(error) };
      }
      job.status = result.ok ? 'ready' : 'failed';
      job.result = result;
      job.finish(result);
    }
  })();

  function put(job) {
    if (!job.first) { queue.push(job); return; }
    const at = queue.findIndex(j => !j.first);
    queue.splice(at < 0 ? queue.length : at, 0, job);
  }

  function enqueue(threadId, week, input, tries = 1, first = false) {
    const job = { threadId, week, input, sameAs: JSON.stringify(input), status: 'waiting', result: null, tries, first, stop: new AbortController() };
    job.done = new Promise(resolve => { job.finish = resolve; });
    const old = jobs.get(keyOf(threadId, week));
    // a stale job still in the queue is dropped; one already running is stopped (its result is ignored either way)
    if (old?.status === 'waiting') { queue.splice(queue.indexOf(old), 1); old.status = 'replaced'; old.finish({ ok: false, error: 'replaced' }); }
    if (old?.status === 'running') old.stop.abort();
    jobs.set(keyOf(threadId, week), job);
    put(job);
    if (wake) { const w = wake; wake = null; w(); }
    return job;
  }

  return {
    has: (threadId, week) => jobs.has(keyOf(threadId, week)),

    // start a week's prep unless already started from the same meals (a node that runs twice starts nothing new);
    // changed meals start again. first: ahead of waiting jobs. started: whether a new run was queued
    start(threadId, week, input, { first = false } = {}) {
      const job = jobs.get(keyOf(threadId, week));
      if (job && job.sameAs === JSON.stringify(input)) {
        // the same meals: nothing new, but an approved week still waiting moves up
        if (first && !job.first && job.status === 'waiting') { queue.splice(queue.indexOf(job), 1); job.first = true; put(job); }
        return { job, started: false };
      }
      return { job: enqueue(threadId, week, input, 1, first), started: true };
    },

    // a week's finished prep: started now if it never was, and run once more if it failed
    async ensure(threadId, week, makeInput) {
      const key = keyOf(threadId, week);
      for (;;) {
        // (checked each time round: a job dropped while it was awaited is started again)
        if (!jobs.has(key)) enqueue(threadId, week, await makeInput());
        const job = jobs.get(key);
        const result = await job.done;
        // replaced while it ran: wait for the newer one
        if (jobs.get(key) !== job) continue;
        if (!result.ok && job.tries < 2) { enqueue(threadId, week, job.input, job.tries + 1, job.first); continue; }
        return result;
      }
    },

    // a week's prep isn't wanted any more (a rebuild made the week again, or dropped it): a waiting job leaves the
    // queue, a running one is stopped, and any result is forgotten. -> whether there was a job
    drop(threadId, week) {
      const key = keyOf(threadId, week);
      const job = jobs.get(key);
      if (!job) return false;
      if (job.status === 'waiting') { queue.splice(queue.indexOf(job), 1); job.status = 'replaced'; job.finish({ ok: false, error: 'dropped' }); }
      if (job.status === 'running') job.stop.abort();
      jobs.delete(key);
      return true;
    },

    // a finished week's result ({ ok, sheet } or { ok: false, error }), or null while it runs or if it never started
    result: (threadId, week) => jobs.get(keyOf(threadId, week))?.result ?? null,

    status(threadId) {
      const out = {};
      for (const job of jobs.values()) if (job.threadId === threadId) out[job.week] = job.status;
      return out;
    }
  };
}

// The app's job store, made when this module loads. The prep graph is required on first use
// (lib/prep/graph -> lib/graph/deps -> here would otherwise be a require loop).
const prepJobs = makePrepJobs((input, signal) => require('./graph').runPrep(input, signal));

module.exports = { makePrepJobs, prepJobs };
