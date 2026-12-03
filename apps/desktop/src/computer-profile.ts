/** Persist the chosen execution computer separately from the Host profile and its credentials. */
import { randomUUID, createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type ComputerProfile = { mode: 'local' | 'choose' } | { mode: 'remote'; origin: string }

/**
 * Accept a Harness root address or its launch-token parameter.
 * @param input - Pasted administrator-provided address.
 * @returns Normalized target, or undefined for an unsupported transport, path or credential.
 */
export function parseComputerAddress(input: unknown): URL | undefined {
  if (typeof input !== 'string' || input.length > 4096) return
  let url: URL
  try { url = new URL(input.trim()) } catch { return }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return
  if (url.username || url.password || url.pathname !== '/' || url.hash) return
  if (url.search && (url.searchParams.size !== 1 || !url.searchParams.get('token'))) return
  return url
}

/**
 * @param origin - Canonical URL origin including any nondefault port.
 * @returns A Chromium cookie partition unique to this server.
 */
export function computerPartition(origin: string): string {
  return 'persist:agent-computer-' + createHash('sha256').update(origin).digest('hex')
}

/**
 * @param target - Outgoing request or document navigation.
 * @param origin - Selected HTTP(S) server origin.
 * @returns Whether this URL addresses the selected origin, including its equivalent socket carrier.
 */
export function belongsToComputer(target: string, origin: string): boolean {
  let url: URL
  try { url = new URL(target) } catch { return false }
  if (url.protocol === 'wss:') url.protocol = 'https:'
  if (url.protocol === 'ws:') url.protocol = 'http:'
  return !url.username && !url.password && url.origin === origin
}

/**
 * @param directory - Electron userData directory.
 * @returns The remembered choice; a missing or damaged file reopens the picker.
 */
export async function readComputerProfile(directory: string): Promise<ComputerProfile> {
  let raw: string
  try { raw = await readFile(join(directory, 'computer.json'), 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Cannot read the selected computer')
    return { mode: 'choose' }
  }
  try {
    const data: unknown = JSON.parse(raw)
    if (typeof data === 'object' && data !== null && 'mode' in data) {
      if (data.mode === 'local') return { mode: 'local' }
      if (data.mode === 'remote' && 'origin' in data && typeof data.origin === 'string') {
        const url = parseComputerAddress(data.origin)
        if (url?.origin === data.origin) return { mode: 'remote', origin: url.origin }
      }
    }
  } catch { /* Corrupt preferences return to the computer picker. */ }
  return { mode: 'choose' }
}

/**
 * @param directory - Electron userData directory.
 * @param profile - Computer choice. Only a canonical origin may be persisted.
 */
export async function saveComputerProfile(directory: string, profile: ComputerProfile): Promise<void> {
  if (profile.mode === 'remote' && parseComputerAddress(profile.origin)?.origin !== profile.origin) {
    throw new Error('Invalid computer origin')
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = join(directory, 'computer-' + randomUUID() + '.tmp')
  try {
    await writeFile(temp, JSON.stringify(profile) + '\n', { mode: 0o600, flag: 'wx' })
    await rename(temp, join(directory, 'computer.json'))
  } finally { await rm(temp, { force: true }) }
}
