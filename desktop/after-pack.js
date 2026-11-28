const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  const srcDir = path.join(__dirname, 'standalone-bundle');
  if (!fs.existsSync(path.join(srcDir, 'server.js'))) {
    throw new Error('[after-pack] standalone-bundle/server.js not found. Run prepare-standalone.js first.');
  }

  const destDir = path.join(context.appOutDir, 'resources', 'standalone');
  console.log('  • embedding standalone Next.js runtime into', destDir);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.cpSync(srcDir, destDir, { recursive: true });
};
