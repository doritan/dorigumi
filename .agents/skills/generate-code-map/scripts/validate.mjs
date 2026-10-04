#!/usr/bin/env node
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseMap, normalizeLines, MAX_FILE_BYTES } from './contract.mjs';

export async function verifySource(map, root) {
  const errors = [], contents = new Map();
  const base = await realpath(root);
  for (const file of map.files) {
    try {
      const actual = await realpath(resolve(base, file.path));
      const rel = relative(base, actual);
      if (isAbsolute(rel) || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\')) throw new Error('source escapes project root');
      const bytes = await readFile(actual);
      if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) errors.push(`${file.path}: SHA-256 mismatch`);
      const lines = normalizeLines(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (lines.length !== file.lineCount) errors.push(`${file.path}: line count mismatch`);
      contents.set(file.id, lines);
    } catch (e) { errors.push(`${file.path}: ${e.message}`); }
  }
  for (const snippet of map.snippets) {
    const lines = contents.get(snippet.fileId);
    if (lines && lines.slice(snippet.startLine - 1, snippet.endLine).join('\n') !== snippet.code.replace(/\r\n/g, '\n')) errors.push(`${snippet.id}: snippet does not match source`);
  }
  return errors;
}

async function main() {
  const [file, flag, root, ...extra] = process.argv.slice(2);
  if (!file || (flag && (flag !== '--source-root' || !root)) || extra.length) throw new Error('Usage: node validate.mjs <map.codemap.json> [--source-root <project>]');
  if ((await stat(file)).size > MAX_FILE_BYTES) throw new Error('File exceeds 20 MiB');
  const map = await parseMap(await readFile(file, 'utf8'));
  if (root) {
    const errors = await verifySource(map, root);
    if (errors.length) throw new Error(errors.join('\n'));
  }
  console.log(`PASS: ${map.nodes.length} nodes, ${map.edges.length} edges. ${root ? 'Source fingerprints and snippets checked.' : 'Original source correspondence NOT checked.'} Semantic correctness/completeness is not certified.`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exitCode = 1; });
