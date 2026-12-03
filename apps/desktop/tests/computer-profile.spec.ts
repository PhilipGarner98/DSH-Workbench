import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { belongsToComputer, computerPartition, parseComputerAddress, readComputerProfile, saveComputerProfile } from '../src/computer-profile.ts'

describe('desktop computer selection', () => {
  it('accepts a pasted Harness link and restricts plain HTTP to loopback', () => {
    expect(parseComputerAddress('http://127.0.0.1:3080/?token=xyz')?.origin).toBe('http://127.0.0.1:3080')
    expect(parseComputerAddress('https://nuc.example:444')?.origin).toBe('https://nuc.example:444')
    expect(parseComputerAddress('http://[::1]:3080')?.origin).toBe('http://[::1]:3080')
    for (const value of ['file:///tmp/login', 'http://nuc', 'http://localhost.example', 'https://x/a', 'https://x/#a',
      'https://secret@x', 'https://x/?code=a', 'https://x/?token=a&token=b', 'https://x/?token=']) {
      expect(parseComputerAddress(value)).toBeUndefined()
    }
  })

  it('isolates sibling ports and reuses the saved server partition across app launches', () => {
    const origin = 'http://127.0.0.1:3080'
    expect(belongsToComputer('ws://127.0.0.1:3080/api/remote.mux', origin)).toBe(true)
    expect(belongsToComputer('http://127.0.0.1:3081/', origin)).toBe(false)
    expect(belongsToComputer('https://example.org/', origin)).toBe(false)
    expect(belongsToComputer('file:///etc/hosts', origin)).toBe(false)
    expect(computerPartition(origin)).toMatch(/^persist:agent-computer-[0-9a-f]{64}$/u)
    expect(computerPartition(origin)).not.toBe(computerPartition('http://127.0.0.1:3081'))
  })

  it('saves only a clean origin and recovers an invalid saved selection through the picker', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-computer-'))
    onTestFinished(() => rm(dir, { recursive: true, force: true }))
    expect(await readComputerProfile(dir)).toEqual({ mode: 'choose' })
    const profile = { mode: 'remote' as const, origin: 'https://server.example' }
    await saveComputerProfile(dir, profile)
    await expect(saveComputerProfile(dir, { ...profile, origin: profile.origin + '/?token=secret' })).rejects.toThrow()
    expect(await readComputerProfile(dir)).toEqual(profile)
    expect(await readFile(join(dir, 'computer.json'), 'utf8')).not.toContain('secret')
    await writeFile(join(dir, 'computer.json'), '{')
    expect(await readComputerProfile(dir)).toEqual({ mode: 'choose' })
    await saveComputerProfile(dir, { mode: 'local' })
    expect(await readComputerProfile(dir)).toEqual({ mode: 'local' })
  })
})
