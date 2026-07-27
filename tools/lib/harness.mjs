/**
 * Shared plumbing for every tool: argument parsing, the vite server, and a
 * GPU-backed Chromium that actually works on this machine.
 *
 * This exists because the alternative — each tool carrying its own copy of the
 * launch flags — means a fix to the GL backend lands in one tool and the other
 * five keep failing in a way that looks like a game bug.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function parseArgs(argv = process.argv.slice(2)) {
  return Object.fromEntries(
    argv.map((a) => {
      const m = a.match(/^--([^=]+)(?:=(.*))?$/);
      return m ? [m[1], m[2] ?? true] : [a, true];
    })
  );
}

export const portOpen = (port) =>
  new Promise((res) => {
    const s = net.connect({ port, host: '127.0.0.1' }, () => (s.destroy(), res(true)));
    s.on('error', () => res(false));
    s.setTimeout(400, () => (s.destroy(), res(false)));
  });

/**
 * Start vite if nothing is listening. Returns a handle with `.kill()`, or null
 * if an existing server was reused (in which case we must not kill it — an
 * agent usually has `npm run dev` open while the tools run).
 */
export async function ensureServer(port = 5173) {
  if (await portOpen(port)) return null;
  const proc = spawn(resolve(ROOT, 'node_modules/.bin/vite'), ['--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
    // No HMR: a file saved by a concurrently-working agent would reload the page
    // mid-run and every later page.evaluate dies with "context destroyed".
    env: { ...process.env, CK_NO_HMR: '1' },
  });
  for (let i = 0; i < 160; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (await portOpen(port)) return proc;
  }
  proc.kill();
  throw new Error(`vite failed to start on port ${port}`);
}

const BASE_ARGS = [
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--disable-frame-rate-limit',
  '--force-color-profile=srgb',
  '--force-device-scale-factor=1',
  '--hide-scrollbars',
  '--mute-audio',
];

function backendArgs(backend) {
  switch (backend) {
    case 'metal':
      return ['--use-angle=metal'];
    case 'vulkan':
      return ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan'];
    case 'gl':
      return ['--use-gl=angle', '--use-angle=gl'];
    case 'swiftshader':
      // Software rasteriser. Slow but universally available, which is what
      // makes CI and a GPU-less container able to run the visual gates at all.
      return ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
    default:
      return [];
  }
}

/** Backends to try, in order, for this platform. Override with CK_GL. */
function backendOrder() {
  if (process.env.CK_GL) return [process.env.CK_GL, 'swiftshader'];
  if (process.platform === 'darwin') return ['metal', 'swiftshader'];
  return ['gl', 'vulkan', 'swiftshader'];
}

async function hasWebGL2(browser) {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  try {
    return await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return null;
      const d = gl.getExtension('WEBGL_debug_renderer_info');
      return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
  } finally {
    await page.close();
  }
}

/**
 * Launch Chromium with a working WebGL2 backend, probing in platform order and
 * falling back to SwiftShader. Returns `{ browser, backend, renderer }`.
 *
 * The renderer string is worth logging in every report: a run that silently
 * fell back to software renders identical pixels but ten times slower, and a
 * perf number measured that way is worse than no number.
 */
export async function launchBrowser(extraArgs = []) {
  let lastErr = null;
  for (const backend of backendOrder()) {
    let browser = null;
    try {
      browser = await chromium.launch({
        headless: true,
        // `channel: 'chromium'` selects the full browser rather than
        // chrome-headless-shell, which Playwright would otherwise pick for
        // headless runs. The shell has no GPU stack, so every WebGL2 context
        // request fails and the game never boots.
        channel: 'chromium',
        args: [...BASE_ARGS, ...backendArgs(backend), ...extraArgs],
      });
      const renderer = await hasWebGL2(browser);
      if (renderer) return { browser, backend, renderer };
      await browser.close();
    } catch (e) {
      lastErr = e;
      await browser?.close().catch(() => {});
    }
  }
  throw new Error(`no Chromium GL backend produced a WebGL2 context${lastErr ? `: ${lastErr.message}` : ''}`);
}

/**
 * Navigate and wait for the game to signal readiness, turning a boot failure
 * into the actual stack trace instead of a 90-second timeout with no cause.
 */
export async function openGame(browser, { port = 5173, w = 1600, h = 900, dpr = 1, query = '', timeout = 90000 } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  const logs = [];
  page.on('console', (m) => m.type() !== 'debug' && logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.logs = logs;

  const url = `http://127.0.0.1:${port}/${query ? `?${query}` : ''}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
  try {
    await page.waitForFunction('window.__READY__ === true', null, { timeout });
  } catch (e) {
    const bootErr = await page.evaluate('window.__BOOT_ERROR__ ?? null').catch(() => null);
    const detail = bootErr ?? logs.filter((l) => /pageerror|\[error\]/.test(l)).slice(0, 8).join('\n');
    throw new Error(`game never became ready at ${url}\n${detail || '(no console output)'}`);
  }
  return page;
}

/** Console errors worth failing a gate over. */
export const errorLogs = (logs) => logs.filter((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'));

export function report(obj, { exitOnFail = true } = {}) {
  console.log(JSON.stringify(obj, null, 2));
  if (exitOnFail && obj.ok === false) process.exit(1);
}
