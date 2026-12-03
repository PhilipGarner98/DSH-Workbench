/** Run the public Harness CLI and translate the desktop parent's IPC stop into its normal disposal path. */
import { pathToFileURL } from 'node:url'

const [cli, pnpm] = process.argv.slice(2)
process.argv = [process.execPath, cli, '--profile', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open']
let stopping = false
function stop() {
  if (stopping) return
  stopping = true
  if (process.listenerCount('SIGTERM')) process.emit('SIGTERM', 'SIGTERM')
  else process.exit(0) // The CLI has not installed its lifecycle or started the profile yet.
}
process.on('message', message => { if (message === 'stop') stop() })
process.once('disconnect', stop)
if (!process.connected) stop()
const { runCli } = await import(pathToFileURL(cli).href)
await runCli({ packageManager: { command: process.execPath, args: [pnpm], env: {} } })
