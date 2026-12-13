#!/usr/bin/env node
import { appendFileSync, closeSync, mkdirSync, openSync, writeSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { createRng, initRngState } from '../../src/engine/core/rng.js';
import { bots } from './bots.mjs';
import { data, simulate } from './simulation.mjs';

if (!isMainThread) {
  parentPort.on('message', (job) => {
    const baseline = simulate(job, null, (issue) => parentPort.postMessage({ issue }));
    if (job.compare && baseline.status === 'age_limit') {
      const rng = createRng(initRngState(`checkpoint:${job.seed}`));
      const saveTurn = rng.int(1, baseline.finalTurn - 1);
      const resumed = simulate({ ...job, saveTurn });
      baseline.saveTest = {
        turn: saveTurn, saved: resumed.saved, resumedStatus: resumed.status, resumedError: resumed.error,
        sameState: baseline.stateHash === resumed.stateHash,
        sameTimeline: baseline.traceHash === resumed.traceHash,
        firstDifference: baseline.turnHashes.find((entry, index) => entry.hash !== resumed.turnHashes[index]?.hash) ?? null,
        resumedStateHash: resumed.stateHash,
        resumedTraceHash: resumed.traceHash,
      };
    }
    parentPort.postMessage({ result: baseline });
  });
} else {
  const { values: args } = parseArgs({ options: {
    bot: { type: 'string', default: bots.slice(0, 6).join(',') },
    games: { type: 'string', default: '100' },
    seed: { type: 'string', default: '1' },
    age: { type: 'string', default: '85' },
    'max-turns': { type: 'string', default: '15000' },
    'save-tests': { type: 'string', default: '0' },
    workers: { type: 'string', default: String(Math.min(2, availableParallelism())) },
    'timeout-ms': { type: 'string', default: '90000' },
    out: { type: 'string', default: 'docs/qa/data/session7_runs.jsonl' },
    trace: { type: 'string' },
    'load-turn': { type: 'string', default: '0' },
    'target-job': { type: 'string' },
    fit: { type: 'boolean', default: false },
  } });
  const positive = (key, min = 1) => {
    const n = Number(args[key]);
    if (!Number.isSafeInteger(n) || n < min) throw new Error(`--${key} must be an integer >= ${min}`);
    return n;
  };
  const active = args.bot.split(',');
  if (active.some((b) => !bots.includes(b)) || new Set(active).size !== active.length) throw new Error(`--bot accepts ${bots.join(', ')}`);
  const n = positive('games');
  const first = positive('seed');
  const workers = positive('workers');
  const timeout = positive('timeout-ms');
  const ageLimit = positive('age');
  const maxTurns = positive('max-turns');
  const loadTurn = positive('load-turn', 0);
  if ((args.trace || loadTurn) && n * active.length !== 1) throw new Error('--trace and --load-turn require one game');
  const targetJob = args['target-job'] ?? null;
  if (targetJob && (args.bot !== 'career' || !data.jobs.jobs.some((j) => j.id === targetJob && !j.deprecated && j.family !== 'transition'))) throw new Error('--target-job requires --bot career and a valid career wish');
  if (args.fit && !targetJob) throw new Error('--fit requires --target-job');
  const schedule = Array.from({ length: n * active.length }, (_, i) => ({
    bot: active[i % active.length], seed: first + i, ageLimit, maxTurns, saveTurn: loadTurn, targetJob, fit: args.fit,
  }));
  const sample = [...schedule];
  const checkRng = createRng(initRngState(`save-sample:${first}`));
  const tests = Math.min(positive('save-tests', 0), schedule.length);
  for (let i = 0; i < tests; i++) {
    const j = checkRng.int(i, sample.length - 1);
    [sample[i], sample[j]] = [sample[j], sample[i]];
    sample[i].compare = true;
  }
  const out = args.out;
  const issues = out.replace(/(?:\.jsonl)?$/, '.issues.jsonl');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, '');
  writeFileSync(issues, '');
  const writeResult = (r) => appendFileSync(out, JSON.stringify(r) + '\n');
  const writeIssue = (r) => appendFileSync(issues, JSON.stringify(r) + '\n');
  if (args.trace) {
    mkdirSync(dirname(args.trace), { recursive: true });
    const fd = openSync(args.trace, 'w');
    try {
      writeResult(simulate(schedule[0], (s) => writeSync(fd, JSON.stringify(s) + '\n'), writeIssue));
    } finally {
      closeSync(fd);
    }
  } else {
    let dispatched = 0;
    let completed = 0;
    const started = performance.now();
    async function lane() {
      let worker = new Worker(new URL(import.meta.url));
      while (dispatched < schedule.length) {
        const job = schedule[dispatched++];
        const run = await new Promise((resolve) => {
          const done = (result) => {
            clearTimeout(timer);
            worker.off('message', onMessage);
            worker.off('error', onError);
            resolve(result);
          };
          const onMessage = ({ result, issue }) => issue ? writeIssue(issue) : done(result);
          const onError = (error) => done({ ...job, status: 'worker_error', error: error.stack });
          const timer = setTimeout(() => done({ ...job, status: 'timeout' }), timeout);
          worker.on('message', onMessage);
          worker.once('error', onError);
          worker.postMessage(job);
        });
        writeResult(run);
        if (run.status === 'timeout' || run.status === 'worker_error') {
          writeIssue(run);
          await worker.terminate();
          worker = new Worker(new URL(import.meta.url));
        }
        completed++;
        if (completed % 30 === 0 || completed === schedule.length) {
          console.error(`${completed}/${schedule.length} · ${Math.round((performance.now() - started) / 1000)}s`);
        }
      }
      await worker.terminate();
    }
    await Promise.all(Array.from({ length: Math.min(workers, schedule.length) }, lane));
  }
}
