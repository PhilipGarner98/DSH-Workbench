/** Package the Windows desktop with a local Harness host kit and support for remote hosts. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, openSync, writeSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { downloadArtifact } from '@electron/get'
import extractZip from 'extract-zip'
import { Zip, ZipDeflate } from 'fflate'
import { x as extractTar } from 'tar'
import { build } from 'vite'
import { kitInputs } from '../../../deploy/nuc/kit-contents.mjs'

const desktop = resolve(import.meta.dirname, '..')
const repository = resolve(desktop, '..', '..')
const { values } = parseArgs({ options: {
  'electron-zip': { type: 'string' }, 'node-zip': { type: 'string' }, kit: { type: 'string' }, out: { type: 'string' },
} })
const filename = 'DSH-Workbench-win-x64.zip'
const destination = resolve(values.out ?? join(desktop, '.desktop-build', 'companion', filename))
const scratch = await mkdtemp(join(tmpdir(), 'dsh-workbench-remote-'))
const runtime = join(scratch, 'runtime')
const appDirectory = join(runtime, 'resources', 'app')
const require = createRequire(import.meta.url)

async function verifyArchive(path, expected) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  if (hash.digest('hex') !== expected) throw new Error(`Checksum mismatch for ${path}`)
}

async function installNodeRuntime() {
  const lock = JSON.parse(await readFile(join(repository, 'scripts', 'primary-runtime', 'lock.json'), 'utf8'))
  const base = `node-v${lock.nodeVersion}-win-x64`
  let archive = values['node-zip']
  if (!archive) {
    const response = await fetch(`https://nodejs.org/dist/v${lock.nodeVersion}/${base}.zip`, { signal: AbortSignal.timeout(300000) })
    if (!response.ok) throw new Error(`Node download failed: HTTP ${response.status}`)
    archive = join(scratch, `${base}.zip`)
    await writeFile(archive, new Uint8Array(await response.arrayBuffer()))
  }
  await verifyArchive(archive, lock.targets['win-x64'].nodeSha256)
  await extractZip(archive, { dir: scratch })
  await rename(join(scratch, base), join(runtime, 'resources', 'workbench-node'))
}

async function installHostKit() {
  const archive = values.kit ?? join(scratch, 'host.tar.gz')
  if (!values.kit) execFileSync(process.execPath, [join(repository, 'deploy', 'nuc', 'package-kit.mjs'), archive], { stdio: 'inherit' })
  const kit = join(runtime, 'resources', 'workbench-host')
  const entries = new Set(kitInputs)
  await mkdir(join(kit, 'packages'), { recursive: true })
  await extractTar({ file: archive, cwd: kit, strip: 1, strict: true,
    filter: (path, entry) => entry.type === 'File' && path.startsWith('dsh-workbench-nuc/') && entries.has(path.slice('dsh-workbench-nuc/'.length)),
  })
  const manifest = JSON.parse(await readFile(join(kit, 'package.json'), 'utf8'))
  if (manifest.os && !manifest.os.includes('win32')) throw new Error('The host kit does not support Windows')
  for (const name of entries) await readFile(join(kit, name))
}

async function bundle(entry, output, format) {
  await build({
    configFile: false, publicDir: false, logLevel: 'warn',
    build: {
      ssr: true, target: 'es2024', outDir: appDirectory, emptyOutDir: false, minify: false,
      rollupOptions: {
        input: join(desktop, entry), external: id => id === 'electron' || id.startsWith('node:'),
        output: { format, inlineDynamicImports: true, entryFileNames: output },
      },
    },
  })
}

// Keep the runtime and its licenses intact. Stream the uncompressed Electron executable to bound memory.
async function archiveDirectory(root, archive) {
  const file = openSync(archive, 'wx')
  try {
    const zip = new Zip((error, chunk) => {
      if (error) throw error
      let offset = 0
      while (offset < chunk.length) offset += writeSync(file, chunk, offset, chunk.length - offset)
    })
    for (const entry of (await readdir(root, { withFileTypes: true, recursive: true }))) {
      if (!entry.isFile()) continue
      const path = join(entry.parentPath, entry.name)
      const compressed = new ZipDeflate(relative(root, path).split(sep).join('/'), { level: 5 })
      zip.add(compressed)
      for await (const chunk of createReadStream(path)) compressed.push(chunk)
      compressed.push(new Uint8Array(), true)
    }
    zip.end()
  } finally { closeSync(file) }
}

await mkdir(dirname(destination), { recursive: true })
const publication = await mkdtemp(join(dirname(destination), '.workbench-'))
try {
  const version = require('electron/package.json').version
  const checksums = require('electron/checksums.json')
  const key = `electron-v${version}-win32-x64.zip`
  const archive = values['electron-zip'] ?? await downloadArtifact({ version, platform: 'win32', arch: 'x64', artifactName: 'electron', checksums })
  await verifyArchive(archive, checksums[key])
  await extractZip(archive, { dir: runtime })
  await rename(join(runtime, 'electron.exe'), join(runtime, 'DSH Workbench.exe'))
  await installNodeRuntime()
  await installHostKit()
  await rm(join(runtime, 'resources', 'default_app.asar'), { force: true })
  await mkdir(join(appDirectory, 'renderer'), { recursive: true })
  await bundle('companion/main.mjs', 'main.mjs', 'es')
  await bundle('src/preload-computer.ts', 'preload-computer.cjs', 'cjs')
  await copyFile(join(desktop, 'companion', 'host-owner.mjs'), join(appDirectory, 'host-owner.mjs'))
  for (const ext of ['html', 'js', 'css']) {
    const name = `computer-picker.${ext}`
    await copyFile(join(desktop, 'renderer', name), join(appDirectory, 'renderer', name))
  }
  await copyFile(join(repository, 'apps/web/public/nod-logo.png'), join(appDirectory, 'renderer/nod-logo.png'))
  const product = JSON.parse(await readFile(join(desktop, 'package.json'), 'utf8'))
  await writeFile(join(appDirectory, 'package.json'), JSON.stringify({
    name: 'dsh-workbench', productName: 'DSH Workbench', version: product.version, type: 'module', main: 'main.mjs',
  }, null, 2) + '\n')
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) await copyFile(join(repository, name), join(appDirectory, name))
  const notices = join(appDirectory, 'licenses/nod')
  await mkdir(notices, { recursive: true })
  for (const name of ['LICENSE', 'NOTICE']) await copyFile(join(repository, 'apps/web/public/licenses/nod', name), join(notices, name))
  await copyFile(join(repository, 'deploy', 'nuc', 'Connect-to-NUC.cmd'), join(runtime, 'Connect-to-NUC.cmd'))
  await copyFile(join(desktop, 'companion', 'START-HERE.txt'), join(runtime, 'START-HERE.txt'))
  await archiveDirectory(runtime, join(publication, filename))
  await rename(join(publication, filename), destination)
  console.log(destination)
} finally {
  await rm(scratch, { recursive: true, force: true })
  await rm(publication, { recursive: true, force: true })
}
