/** Install the locked prebuilt Host once, then supervise a loopback-only process owned by this app. */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { dirname, delimiter, join } from 'node:path'
import { createInterface } from 'node:readline'
import { kitInputs } from '../../../deploy/nuc/kit-contents.mjs'

const cli = 'node_modules/@deepseek-ai/dsh/lib/bin.js'
const pnpm = 'node_modules/pnpm/bin/pnpm.mjs'

function processResult(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
}

function launchEnvironment(node, directory, home) {
  const env = { ...process.env }
  // Windows treats Path and PATH as the same variable, but spawn selects the first sorted spelling.
  const key = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
  env[key] = [dirname(node), join(directory, 'node_modules', '.bin'), env[key]].filter(Boolean).join(delimiter)
  env.DSH_HOME = home
  return env
}

async function stopInstaller(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    // npm may own lifecycle-script grandchildren; terminate only this installation tree.
    const tree = spawn(join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'],
      { windowsHide: true, stdio: 'ignore' })
    try { await processResult(tree) } catch { child.kill() }
  } else {
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* The stage may already have exited. */ }
  }
}

async function install(options, kit, node, npm, home, signal, progress) {
  const hash = createHash('sha256')
  hash.update(process.platform + '/' + process.arch)
  for (const file of kitInputs) hash.update(await readFile(join(kit, file)))
  const runtimes = join(options.userData, 'local-runtime')
  const target = join(runtimes, hash.digest('hex'))
  try {
    await Promise.all([cli, pnpm, 'node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html']
      .map(file => access(join(target, file))))
    return target
  } catch { /* First launch, changed kit, or an incomplete runtime. */ }
  await mkdir(runtimes, { recursive: true })
  const stage = await mkdtemp(join(runtimes, 'install-'))
  try {
    progress('installing')
    await mkdir(join(stage, 'packages'))
    for (const file of kitInputs) await copyFile(join(kit, file), join(stage, file))
    signal.throwIfAborted()
    const child = spawn(node, [npm, 'ci', '--omit=dev', '--engine-strict', '--no-audit', '--no-fund',
      '--cache', join(options.userData, 'npm-cache')], {
      env: launchEnvironment(node, stage, home), cwd: stage, stdio: 'ignore',
      windowsHide: true, detached: process.platform !== 'win32',
    })
    const cancel = () => { void stopInstaller(child) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const result = await processResult(child)
      signal.throwIfAborted()
      if (result.code !== 0) throw new Error('npm ci failed')
    } finally { signal.removeEventListener('abort', cancel) }
    await Promise.all([cli, pnpm].map(file => access(join(stage, file))))
    // Only the single-instance process installs into this app-owned, digest-named directory.
    await rm(target, { recursive: true, force: true })
    await rename(stage, target)
    return target
  } finally { await rm(stage, { recursive: true, force: true }) }
}

/**
 * @param options - Packaged Node/Host resources and persistent desktop userData.
 * @param signal - Cancel installation or startup when the progress window closes.
 * @param progress - Reflect first-run dependency installation and Host startup.
 * @returns Private token URL, exit notification and an idempotent graceful stop.
 */
export async function startLocalHost(options, signal, progress) {
  const resources = options.resources
  const runtime = join(resources, 'workbench-node')
  const windows = process.platform === 'win32'
  const node = join(runtime, windows ? 'node.exe' : 'bin/node')
  const npm = join(runtime, windows ? 'node_modules/npm/bin/npm-cli.js' : 'lib/node_modules/npm/bin/npm-cli.js')
  const home = join(options.userData, 'local-host-data')
  const workspace = join(options.userData, 'workspace')
  const kit = join(resources, 'workbench-host')
  const project = await install(options, kit, node, npm, home, signal, progress)
  await Promise.all([home, workspace].map(path => mkdir(path, { recursive: true })))
  signal.throwIfAborted()
  progress('starting')
  const child = spawn(node, [options.owner, join(project, cli), join(project, pnpm)], {
    env: launchEnvironment(node, project, home), cwd: workspace, windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore', 'ipc'],
  })
  const exited = processResult(child)
  let stopping
  const stop = () => stopping ??= (async () => {
    if (child.connected) child.send('stop', () => {})
    const timer = setTimeout(() => { child.kill('SIGKILL') }, 8000)
    try { await exited } finally { clearTimeout(timer) }
  })()
  const ready = Promise.withResolvers()
  const lines = createInterface({ input: child.stdout })
  lines.on('line', line => {
    const matched = /^dsh web: (http:\/\/127\.0\.0\.1:[0-9]+\/\?token=[A-Za-z0-9_-]+)$/u.exec(line)
    if (matched) ready.resolve(new URL(matched[1]))
  })
  // Pipe output is consumed and the launch token never leaves main-process memory or goes to a log.
  const deadline = setTimeout(() => ready.reject(new Error('Host did not start in time')), 120000)
  const abort = () => ready.reject(new Error('Local startup cancelled'))
  signal.addEventListener('abort', abort, { once: true })
  try {
    const url = await Promise.race([ready.promise, exited.then(() => { throw new Error('Host exited before readiness') })])
    signal.throwIfAborted()
    return { url, stop, exited }
  } catch (error) {
    await stop().catch(() => {})
    throw error
  } finally {
    clearTimeout(deadline)
    signal.removeEventListener('abort', abort)
    lines.close()
    child.stdout.resume()
  }
}
