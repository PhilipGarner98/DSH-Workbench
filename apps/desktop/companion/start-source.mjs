/** Prepare and start the full Electron application from a Windows checkout or Git source archive. */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../../..')
const desktop = join(root, 'apps', 'desktop')
const tool = join(process.env.WORKBENCH_TOOLS, 'node_modules', 'pnpm', 'bin', 'pnpm.mjs')
const state = join(desktop, '.desktop-build', 'source-launch')
const git = args => spawnSync('git', args, { cwd: root, encoding: 'utf8' })
const revision = git(['rev-parse', '--show-toplevel', 'HEAD'])
const lines = revision.stdout?.trimEnd().split(/\r?\n/u) ?? []
const checkout = revision.status === 0 && resolve(lines[0]) === root
const commit = checkout ? lines[1] : readFileSync(join(import.meta.dirname, 'source-revision.txt'), 'utf8').trim()
if (!/^[\da-f]{40}$/i.test(commit)) throw new Error('Open Workbench from its Git checkout or exported source ZIP.')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const tree = checkout ? git(['status', '--porcelain', '--untracked-files=normal']) : undefined
const clean = !tree || (tree.status === 0 && tree.stdout === '')
const stamp = join(state, 'revision.txt')
const marker = `${commit}/${version}/${process.version}`
const current = clean && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === marker
  && ['apps/desktop/lib/main.js', 'apps/desktop-host/lib/index.js', 'apps/web/dist/index.html',
    'packages/boot/app-boot/lib/index.js', 'packages/util/home-paths/lib/index.js',
    'node_modules/.modules.yaml'].every(path => existsSync(join(root, path)))
const env = { ...process.env, DSH_CLIENT_COMMIT_HASH: commit, DSH_DESKTOP_OPEN_DEVTOOLS: '0', DSH_DESKTOP_WINDOWS_INSPECTORS: '0' }
function pnpm(...args) {
  const child = spawnSync(process.execPath, [tool, ...args], { cwd: root, env, stdio: 'inherit' })
  if (child.error) throw child.error
  if (child.status !== 0) process.exit(child.status ?? 1)
}
if (!current) {
  console.log('Preparing the local desktop app. The first build downloads the locked packages and runtime.')
  pnpm('install', '--frozen-lockfile')
}
pnpm('run', current ? 'start:desktop' : 'dev:desktop')
if (!current && clean) {
  mkdirSync(state, { recursive: true })
  writeFileSync(stamp, marker + '\n')
}
