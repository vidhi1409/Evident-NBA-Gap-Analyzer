import { spawnSync } from 'node:child_process';

function docker(args, quiet = false) {
  return spawnSync('docker', args, { stdio: quiet ? 'ignore' : 'inherit' });
}

let engine = docker(['info', '--format', '{{.OSType}}'], true);
if (engine.error) {
  console.error('Docker is required. Install Docker Desktop or Docker Engine with Compose, then run npm start.');
  process.exit(1);
}
if (engine.status !== 0 && ['win32', 'darwin'].includes(process.platform)) {
  docker(['desktop', 'start', '--timeout', '60']);
  engine = docker(['info', '--format', '{{.OSType}}'], true);
}
if (engine.status !== 0) {
  console.error('Docker is unavailable. Start Docker and run npm start again.');
  process.exit(1);
}

console.log('Starting Evident at http://localhost:8080. The first build and ClamAV startup may take a few minutes.');
const stack = docker(['compose', '-f', 'compose.local.yml', 'up', '--build']);
process.exitCode = stack.status ?? 1;
