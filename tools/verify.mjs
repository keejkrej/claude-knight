#!/usr/bin/env node
/**
 * THE ORACLE. One command, one exit code, every gate.
 *
 * This is the command an autonomous loop runs after every change. It exists so
 * that "is the game still correct?" has exactly one answer that cannot be
 * talked around, and so that an agent cannot accidentally verify only the
 * subsystem it happened to be thinking about.
 *
 * Gate order is chosen so the cheapest and most diagnostic failure comes first:
 * if the game does not boot, nothing else's output is worth reading.
 *
 *   build     — does it compile
 *   playtest  — does it boot, accept input, move, and render without errors
 *   feel      — do the movement numbers still match FEEL_TARGETS
 *   replay    — is the simulation still deterministic and unchanged
 *   solvable  — can a bot still finish the level
 *   shots     — do all the review frames still capture without errors
 *   pixels    — is every review frame bit-identical to the blessed baseline
 *   profile   — frame time distribution and shader stalls  (--full only)
 *
 * `pixels` is the gate that catches the changes nobody described. It fails on
 * ANY moved pixel, which is the point: if a change was meant to alter what the
 * game looks like, saying so out loud is one command, `npm run bless`. A visual
 * diff that tolerates drift silently accumulates it.
 *
 *   node tools/verify.mjs              # everything except profile
 *   node tools/verify.mjs --fast       # build, playtest, feel, replay
 *   node tools/verify.mjs --full       # everything including profile
 *   node tools/verify.mjs --only=feel,replay
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, ensureServer, ROOT } from './lib/harness.mjs';

const args = parseArgs();
const PORT = Number(args.port ?? 5173);

const ALL = [
  { name: 'build', cmd: ['npm', 'run', '--silent', 'build'], parse: false, fast: true },
  { name: 'playtest', cmd: ['node', 'tools/playtest.mjs', `--port=${PORT}`], fast: true },
  { name: 'feel', cmd: ['node', 'tools/feel.mjs', `--port=${PORT}`], fast: true },
  { name: 'replay', cmd: ['node', 'tools/replay.mjs', `--port=${PORT}`], fast: true },
  { name: 'solvable', cmd: ['node', 'tools/solvable.mjs', `--port=${PORT}`] },
  // baseline, not shotset: the pixel gate needs the isolated lockstep capture,
  // and a review capture that is not reproducible cannot be diffed against.
  { name: 'shots', cmd: ['node', 'tools/baseline.mjs', `--port=${PORT}`, '--out=shots/verify'] },
  { name: 'pixels', cmd: ['node', 'tools/imagediff.mjs', '--a=shots/base', '--b=shots/verify'], needs: 'shots/base' },
  { name: 'profile', cmd: ['node', 'tools/profile.mjs', `--port=${PORT}`, '--frames=600'], full: true },
];

let gates = ALL.filter((g) => (args.full ? true : !g.full));
if (args.fast) gates = ALL.filter((g) => g.fast);
if (args.only) {
  const want = String(args.only).split(',').map((s) => s.trim());
  gates = ALL.filter((g) => want.includes(g.name));
}

function run(cmd) {
  return new Promise((done) => {
    const p = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (code) => done({ code, stdout, stderr }));
    p.on('error', (e) => done({ code: -1, stdout, stderr: String(e) }));
  });
}

// Own the server for the whole suite so seven tools do not each pay boot cost.
const server = await ensureServer(PORT);
const results = [];
const t0 = Date.now();

for (const gate of gates) {
  // A gate with no baseline to compare against has nothing to say. Skip it
  // loudly rather than failing, so a fresh clone is not blocked on blessing.
  if (gate.needs && !existsSync(resolve(ROOT, gate.needs))) {
    results.push({ gate: gate.name, ok: true, ms: 0, skipped: true, summary: `SKIPPED — no ${gate.needs} yet; run npm run bless` });
    console.error(`[SKIP] ${gate.name.padEnd(9)}      -  no ${gate.needs} yet; run npm run bless`);
    continue;
  }
  const t = Date.now();
  const { code, stdout, stderr } = await run(gate.cmd);
  const ms = Date.now() - t;

  let parsed = null;
  if (gate.parse !== false) {
    try {
      parsed = JSON.parse(stdout.slice(stdout.indexOf('{')));
    } catch {
      /* not every tool emits JSON (analyze does not) */
    }
  }

  const ok = code === 0 && parsed?.ok !== false;
  results.push({
    gate: gate.name,
    ok,
    ms,
    summary: parsed?.summary ?? (ok ? 'passed' : (stderr || stdout).trim().split('\n').slice(-6).join('\n')),
    ...(ok ? {} : { detail: parsed ?? { stdout: stdout.slice(-3000), stderr: stderr.slice(-2000) } }),
  });

  const mark = ok ? 'PASS' : 'FAIL';
  console.error(`[${mark}] ${gate.name.padEnd(9)} ${String(ms).padStart(6)}ms  ${results[results.length - 1].summary.split('\n')[0]}`);

  // A broken build or a game that will not boot makes every later gate's output
  // noise, so stop and report the thing that actually needs fixing.
  if (!ok && (gate.name === 'build' || gate.name === 'playtest')) {
    results.push({ gate: 'ABORTED', ok: false, summary: `stopped after ${gate.name} failed — later gates would only report the same cause` });
    break;
  }
}

server?.kill();

const ok = results.every((r) => r.ok);
const failed = results.filter((r) => !r.ok).map((r) => r.gate);
const out = {
  ok,
  gate: 'verify',
  totalMs: Date.now() - t0,
  ran: results.map((r) => r.gate),
  results,
  summary: ok ? `all ${results.length} gates pass` : `FAILED gates: ${failed.join(', ')}`,
};

console.log(JSON.stringify(out, null, 2));
process.exit(ok ? 0 : 1);
