# Code map 1.0

The canonical contract is `codemap.schema.json`. All arrays are required, even when empty. Additional fields are rejected to catch misspelled or incompatible contracts. The only optional top-level field is `userState`.

## Identity and source

IDs are nonempty opaque strings unique within their collections. A convenient node ID is `src/file.ts:Class.method:12`. References use IDs, not display names. File paths are relative POSIX paths: no drive, leading slash, backslash, empty, `.` or `..` components. Every node has `fileId`, `startLine`, `endLine`; line numbers are 1-based inclusive. `files.lineCount` counts `text.replace(/\r\n/g, '\n').split('\n').length`, including a final empty line. Text is UTF-8. Snippets use the same newline normalization and exact complete lines; no ellipses or Markdown fences.

`files.sha256` hashes original bytes with SHA-256, represented as 64 lowercase hex digits. `project.fingerprint` hashes UTF-8 text made by sorting files by path with ordinal comparison and joining `path + '\0' + sha256` using `\n` (no trailing newline). The browser checks this manifest fingerprint; CLI source validation checks the actual bytes too. Fingerprints detect mismatch, not authenticity.

## Nodes, edges, features

Node kinds: `module`, `class`, `interface`, `function`, `method`. Node `summary` explains responsibility. `snippetIds` may be empty. Every referenced snippet must be inside that node and file.

Type edges: `extends` points from subclass to superclass, or child interface to parent interface. `implements` points from class to interface. Self-relations and invalid endpoint kinds are rejected. Evidence is the source type declaration, including generic arguments in its snippet/explanation. Type edges cannot carry callsite data. Record only resolved declarations; missing external types are analysis limitations. No inherited method duplication or runtime dispatch is implied. These additive 1.0 kinds require an updated viewer; old maps remain accepted.

Edges have `source`, `target`, `kind` (`contains`, `imports`, `calls`), and `evidence`: `status` (`static`, `manual`, `inferred`), a source `fileId`, inclusive line range, `explanation`, and optional `snippetId`. Evidence must fit inside the source node. Referenced evidence snippet must contain the evidence lines. A manual inspection is not a static-tool result. Inferred edges are hidden by default; runtime-unresolved calls may simply be listed under analysis.

Features contain `entryNodeIds`, `nodeIds`, `name`, `description`, and `origin` (`ai`, `manual`, `static`). Entry nodes must be included in member nodes. Features select a subgraph; membership does not assert call order.

`analysis` includes `coverage` (`partial` or `complete`), `scope` (human-readable description), `excluded`, `limitations`, `unresolvedCalls` (caller `nodeId`, `fileId`, lines, and `reason`). Empty lists are valid; the scope statement must be truthful.

## Viewer state

Optional `userState` contains `featureNames: [{featureId,name}]`, `favorites` (feature IDs), `notes: [{nodeId,text}]`, and `view: {kind: "overview"|"feature"|"node", id: string|null}`. Overview uses a null ID; other views require existing IDs. Original feature names/descriptions, code and evidence remain unchanged when exporting user edits.

## Limits and validation

Import size: 20 MiB. Schema limits prevent unbounded node/edge/snippet counts. Layouts show up to 100 nodes at once, with a visible truncation notice and focused exploration. Unknown schema versions are rejected. Errors are reported by field path. Missing snippets are valid and displayed as missing. Invalid references, duplicates, invalid paths, reversed/out-of-file lines and source mismatches are errors.

Run `node scripts/validate.mjs example.codemap.json [--source-root path/to/project]` from the skill directory. Exit 0 means validation passed; exit 1 means validation failed. Without source root, only contract, internal ranges, snippet shape and manifest fingerprint are checked. Source-root mode also checks symlink containment, file hashes, line counts and snippet contents against original source. This does not prove each call target or feature explanation semantically correct.

## Method inputs and outputs

Function and method nodes may contain `signature`. Existing 1.0 files without it remain valid; new signature fields require the updated viewer. Module/class nodes cannot carry it.

- `parameters`: ordered array of `{name, type, typeSource, optional, rest, defaultValue?, description?}`. Names preserve destructuring. Default values are source expressions stored as text, never evaluated. An empty array confirms zero parameters; omitted signature means unavailable.
- `returns`: `{type, typeSource, description?}`. `void` means no usable return value, `never` means no normal return, and `Promise<T>` remains asynchronous. It describes the return contract, not actual runtime output.
- `typeSource`: `declared` for explicit source annotations, `inferred` for justified static inference, `unknown` when unconfirmed (use type text `unknown`). Optional descriptions explain source-backed meaning in Chinese. Overload or inference gaps belong in analysis limitations.
- Signature evidence is the containing node source range/snippets. Schema validation does not prove that extracted types or descriptions match source semantics.

## Callsite and reading state extensions

Only `calls` edges may carry `callsite: {arguments, result}`. Each ordered argument contains `expression`, optional zero-based `parameterIndex` into the target signature, and optional `note`. Uncertain spread/overload mappings omit parameterIndex. Result contains `kind` (`assigned`, `returned`, `expression`, `unused`, `unknown`), optional source `expression`, `awaited` boolean and `note`. Text is never evaluated. Existing evidence covers these details; validation checks references, not semantic extraction accuracy.

Optional userState fields: `methodFavorites` and `readNodeIds` contain unique function/method IDs; `depth` is 1 or 2. Missing lists mean empty, missing depth means 1. They export with annotations and never modify the original analysis. Reading back/forward history is session-only. Updated readers accept older 1.0 files; older readers need updating for these additive fields.
