// Disk-backed Playwright file input, including saves above the 50 MiB buffer limit.
// Never attach, log, or commit the exported save. Call cleanup() in a finally block.
'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function stagePortableImport(text, filename) {
  if (typeof text !== 'string' || !text.length) throw new Error('Missing portable save text');
  if (!/^[a-z0-9._-]+\.json$/i.test(filename)) throw new Error('Unsafe portable save filename');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'chpcc-import-'));
  const filePath = path.join(directory, filename);
  try {
    await fs.writeFile(filePath, text, 'utf8');
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    path: filePath,
    cleanup: () => fs.rm(directory, { recursive: true, force: true })
  };
}
module.exports = { stagePortableImport };
