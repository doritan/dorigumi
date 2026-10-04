import validateSchema from './schema-validator.mjs';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const normalizeLines = (text) => text.replace(/\r\n/g, '\n').split('\n');
export const manifestText = (files) => [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0).map(f => `${f.path}\0${f.sha256}`).join('\n');
export const safePath = (path) => !/[:\\]/.test(path) && ![...path].some(c => c.charCodeAt(0) < 32) && path.split('/').every(part => part !== '' && part !== '.' && part !== '..');

/** Check structure and internal consistency, not semantic truth. */
export function validateMap(data) {
  if (!validateSchema(data)) return (validateSchema.errors ?? []).slice(0, 30).map(e => `${e.instancePath || '/'}: ${e.message}${e.params?.missingProperty ? ` (${e.params.missingProperty})` : ''}`);
  const errors = [];
  const fail = (path, message) => errors.push(`${path}: ${message}`);
  const index = (items, name) => {
    const map = new Map();
    items.forEach((item, i) => { if (map.has(item.id)) fail(`/${name}/${i}/id`, 'duplicate ID'); map.set(item.id, item); });
    return map;
  };
  const files = index(data.files, 'files');
  const nodes = index(data.nodes, 'nodes');
  const snippets = index(data.snippets, 'snippets');
  const features = index(data.features, 'features');
  index(data.edges, 'edges');
  const paths = new Set();
  data.files.forEach((f, i) => {
    if (!safePath(f.path)) fail(`/files/${i}/path`, 'must be a safe project-relative POSIX path');
    if (paths.has(f.path)) fail(`/files/${i}/path`, 'duplicate path');
    paths.add(f.path);
  });
  const range = (item, path) => {
    const file = files.get(item.fileId);
    if (!file) fail(path, 'unknown fileId');
    if (item.startLine > item.endLine) fail(path, 'reversed source range');
    if (file && item.endLine > file.lineCount) fail(path, 'source range exceeds file');
  };
  const inside = (small, big) => small.fileId === big.fileId && small.startLine >= big.startLine && small.endLine <= big.endLine;
  data.snippets.forEach((s, i) => {
    range(s, `/snippets/${i}`);
    if (normalizeLines(s.code).length !== s.endLine - s.startLine + 1) fail(`/snippets/${i}/code`, 'line count does not match snippet range');
  });
  data.nodes.forEach((n, i) => {
    range(n, `/nodes/${i}`);
    n.snippetIds.forEach(id => {
      const s = snippets.get(id);
      if (!s) fail(`/nodes/${i}/snippetIds`, 'unknown snippet ID');
      else if (!inside(s, n)) fail(`/nodes/${i}/snippetIds`, 'snippet must be inside node source range');
    });
  });
  data.edges.forEach((edge, i) => {
    const source = nodes.get(edge.source), target = nodes.get(edge.target);
    if (!source || !target) fail(`/edges/${i}`, 'unknown source or target node');
    if (['extends', 'implements'].includes(edge.kind)) {
      if (edge.source === edge.target) fail(`/edges/${i}`, 'type cannot inherit or implement itself');
      if (edge.kind === 'extends' && (!['class', 'interface'].includes(source?.kind) || source?.kind !== target?.kind)) fail(`/edges/${i}`, 'extends requires class-to-class or interface-to-interface');
      if (edge.kind === 'implements' && (source?.kind !== 'class' || target?.kind !== 'interface')) fail(`/edges/${i}`, 'implements requires class-to-interface');
    }
    if (edge.callsite) edge.callsite.arguments.forEach((arg, j) => {
      if (arg.parameterIndex !== undefined && (!target?.signature || arg.parameterIndex >= target.signature.parameters.length)) fail(`/edges/${i}/callsite/arguments/${j}`, 'parameter index outside target signature');
    });
    range(edge.evidence, `/edges/${i}/evidence`);
    if (source && !inside(edge.evidence, source)) fail(`/edges/${i}/evidence`, 'evidence must be inside source node');
    if (edge.evidence.snippetId) {
      const s = snippets.get(edge.evidence.snippetId);
      if (!s || !inside(edge.evidence, s)) fail(`/edges/${i}/evidence/snippetId`, 'snippet must contain evidence range');
    }
    if (edge.kind === 'contains' && source && target && !inside(target, source)) fail(`/edges/${i}`, 'contained node must be inside parent');
  });
  data.features.forEach((f, i) => {
    f.nodeIds.forEach(id => { if (!nodes.has(id)) fail(`/features/${i}/nodeIds`, 'unknown node'); });
    f.entryNodeIds.forEach(id => { if (!f.nodeIds.includes(id)) fail(`/features/${i}/entryNodeIds`, 'entry must be a feature member'); });
  });
  data.analysis.unresolvedCalls.forEach((u, i) => {
    range(u, `/analysis/unresolvedCalls/${i}`);
    const node = nodes.get(u.nodeId);
    if (!node || !inside(u, node)) fail(`/analysis/unresolvedCalls/${i}`, 'unresolved call must be inside its caller');
  });
  if (data.userState) {
    const state = data.userState;
    for (const key of ['methodFavorites', 'readNodeIds']) for (const id of state[key] ?? []) {
      if (!['function', 'method'].includes(nodes.get(id)?.kind)) fail(`/userState/${key}`, 'unknown or non-callable node');
    }
    for (const id of state.favorites) if (!features.has(id)) fail('/userState/favorites', 'unknown feature');
    const renamed = new Set(), noted = new Set();
    state.featureNames.forEach(item => { if (!features.has(item.featureId) || renamed.has(item.featureId)) fail('/userState/featureNames', 'unknown or duplicate feature'); renamed.add(item.featureId); });
    state.notes.forEach(item => { if (!nodes.has(item.nodeId) || noted.has(item.nodeId)) fail('/userState/notes', 'unknown or duplicate node'); noted.add(item.nodeId); });
    const view = state.view;
    if ((view.kind === 'overview' && view.id !== null) || (view.kind === 'feature' && !features.has(view.id)) || (view.kind === 'node' && !nodes.has(view.id))) fail('/userState/view', 'invalid view target');
  }
  return errors.slice(0, 50);
}

export async function manifestFingerprint(files) {
  const buffer = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(manifestText(files)));
  return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function parseMap(text) {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('文件超过 20 MiB，请缩小分析范围。');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('不是有效的 JSON 文件。'); }
  const errors = validateMap(data);
  if (errors.length) throw new Error(`地图校验失败：\n${errors.join('\n')}`);
  if (await manifestFingerprint(data.files) !== data.project.fingerprint) throw new Error('项目指纹与文件清单不匹配。');
  return data;
}
