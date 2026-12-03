import { basename } from 'node:path'

// The desktop app and NUC install the same fork packages over the pinned Harness runtime.
export const forkPackages = [
  'apps/web', 'packages/bundle/web-app', 'packages/host/frontend-static',
  'packages/client/ui-assistant-home', 'packages/client/ui-settings-general',
]
export const archiveFor = directory => `packages/${basename(directory)}.tgz`
export const kitInputs = ['package.json', 'package-lock.json', ...forkPackages.map(archiveFor)]
