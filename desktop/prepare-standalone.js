const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const standaloneSrc = path.join(repoRoot, '.next', 'standalone');
const staticSrc = path.join(repoRoot, '.next', 'static');
const publicSrc = path.join(repoRoot, 'public');
const bundleDest = path.join(__dirname, 'standalone-bundle');

if (!fs.existsSync(path.join(standaloneSrc, 'server.js'))) {
  console.error(
    '[prepare-standalone] Missing .next/standalone/server.js. Run "npm run build" in the root directory first.'
  );
  process.exit(1);
}

console.log('[prepare-standalone] Cleaning previous standalone-bundle...');
fs.rmSync(bundleDest, { recursive: true, force: true });
fs.mkdirSync(bundleDest, { recursive: true });

console.log('[prepare-standalone] Copying Next.js standalone server...');
fs.cpSync(standaloneSrc, bundleDest, { recursive: true });

if (fs.existsSync(staticSrc)) {
  const staticDest = path.join(bundleDest, '.next', 'static');
  fs.mkdirSync(path.dirname(staticDest), { recursive: true });
  console.log('[prepare-standalone] Copying .next/static assets...');
  fs.cpSync(staticSrc, staticDest, { recursive: true });
}

if (fs.existsSync(publicSrc)) {
  const publicDest = path.join(bundleDest, 'public');
  console.log('[prepare-standalone] Copying public assets...');
  fs.cpSync(publicSrc, publicDest, { recursive: true });
}

// Strip any local secret files so distributable .exe installers stay clean
for (const secretFile of ['.env', '.env.local', '.env.production.local', '.lifeos-ai-vault.json']) {
  const target = path.join(bundleDest, secretFile);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { force: true });
  }
}

// Write parent-pipe watchdog entry so the embedded server exits immediately even if parent crashes
const entryCode = [
  "process.stdin.resume();",
  "process.stdin.on('end', () => process.exit(0));",
  "process.stdin.on('close', () => process.exit(0));",
  "process.stdin.on('error', () => process.exit(0));",
  "require('./server.js');",
  "",
].join('\n');
fs.writeFileSync(path.join(bundleDest, 'desktop-entry.js'), entryCode, 'utf8');

console.log('[prepare-standalone] Standalone bundle ready at:', bundleDest);
