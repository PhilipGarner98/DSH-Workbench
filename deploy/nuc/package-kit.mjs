import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { archiveFor, forkPackages } from './kit-contents.mjs'

// The Linux installer and Windows app consume the same npm runtime payload.
const repository = fileURLToPath(new URL('../../', import.meta.url))
const archive = resolve(process.argv[2] ?? 'dsh-workbench-nuc-linux-x64.tar.gz')
const stage = mkdtempSync(join(tmpdir(), 'workbench-kit-'))
const kit = join(stage, 'dsh-workbench-nuc')
const deployment = join(repository, 'deploy/nuc')
const { version, packageManager, engines } = JSON.parse(readFileSync(join(repository, 'package.json'), 'utf8'))
const dependencies = { '@deepseek-ai/dsh': version, pnpm: packageManager.split('@').at(-1) }
const overrides = {}

try {
  mkdirSync(join(kit, 'packages'), { recursive: true })
  mkdirSync(join(kit, 'deploy/nuc'), { recursive: true })
  for (const relativePath of forkPackages) {
    const cwd = join(repository, relativePath)
    const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
    const required = relativePath === 'apps/web' ? ['dist/index.html'] : [manifest.main, manifest.exports['./client']?.default].filter(Boolean)
    for (const entry of required) {
      if (!existsSync(join(cwd, entry))) throw new Error(`Build ${manifest.name} before packaging: ${entry} is missing`)
    }
    if (relativePath === 'apps/web' && !readFileSync(join(cwd, 'dist/index.html'), 'utf8').includes('name="dsh-workbench-client" content="nod"')) {
      throw new Error('Rebuild apps/web before packaging: its output does not contain the Nod entry.')
    }
    const packed = archiveFor(relativePath)
    execFileSync('pnpm', ['pack', '--out', join(kit, packed)], { cwd, stdio: 'inherit' })
    dependencies[manifest.name] = `file:${packed}`
    overrides[manifest.name] = `$${manifest.name}`
  }
  const manifest = {
    name: 'dsh-workbench-host', private: true, version, engines, os: ['linux', 'win32'], cpu: ['x64'],
    dependencies, overrides,
    allowScripts: { '@deepseek-ai/dsh-subprocess-local': true, koffi: true, 'node-pty': true, protobufjs: false },
  }
  writeFileSync(join(kit, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  execFileSync('npm', ['install', '--package-lock-only', '--prefer-offline', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'], { cwd: kit, stdio: 'inherit' })
  const lock = JSON.parse(readFileSync(join(kit, 'package-lock.json'), 'utf8'))
  for (const [location, spec] of Object.entries(lock.packages)) {
    if (!location) continue
    const source = spec.resolved
    const localPackage = typeof source === 'string' && source.startsWith('file:packages/') && Object.values(dependencies).includes(source)
    if (!spec.integrity || !(source?.startsWith('https://registry.npmjs.org/') || localPackage)) {
      throw new Error(`Unexpected dependency in the release kit: ${location}`)
    }
  }
  for (const name of ['install.sh', 'dsh-desk-host.service', 'Connect-to-NUC.cmd', 'tunnel-session.sh', 'README.md']) {
    copyFileSync(join(deployment, name), join(kit, 'deploy/nuc', name))
  }
  copyFileSync(join(deployment, 'install-kit.sh'), join(kit, 'install.sh'))
  const instructions = readFileSync(join(deployment, 'README.md'), 'utf8')
  writeFileSync(join(kit, 'README.md'), instructions.replace('(Connect-to-NUC.cmd)', '(deploy/nuc/Connect-to-NUC.cmd)'))
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) copyFileSync(join(repository, name), join(kit, name))
  mkdirSync(dirname(archive), { recursive: true })
  execFileSync('tar', ['-czf', archive, '-C', stage, basename(kit)])
  console.log(archive)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
