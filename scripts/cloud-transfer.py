#!/usr/bin/env python3
"""Transfer local agent context; separate credentials; report cloud readiness."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile

SKIP_DIRS = {'.git', 'node_modules', 'dist', 'dist-server', '.cache', '.cloud-handoff', '__pycache__', '.venv'}
SECRET_NAMES = {'auth.json', 'credentials.json', 'access-token', 'id_rsa', 'id_ed25519', '.dev.vars'}
VARIABLES = ('VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_URL',
             'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_PROJECT_REF', 'SUPABASE_ACCESS_TOKEN', 'BANGUMI_TOKEN')
SECRET_PATTERN = re.compile(rb'sbp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----')
JWT_PATTERN = re.compile(rb'eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+')
LOCAL_PATTERN = re.compile(rb'/Users/|[A-Za-z]:\\|powershell|\.CMD\b|\.exe\b')
LIMIT = 128 * 1024 * 1024


def sha(data):
    return hashlib.sha256(data).hexdigest()


def privileged_content(data):
    if SECRET_PATTERN.search(data):
        return True
    for match in JWT_PATTERN.finditer(data):
        try:
            payload = json.loads(base64.urlsafe_b64decode(match[1] + b'=' * (-len(match[1]) % 4)))
            if payload.get('role') == 'service_role':
                return True
        except (ValueError, AttributeError):
            pass
    return any(os.environ.get(k) and os.environ[k].encode() in data
               for k in ('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ACCESS_TOKEN', 'BANGUMI_TOKEN'))


def walk(root):
    root = root.resolve()
    if not root.is_dir():
        return
    for current, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            p = Path(current) / name
            yield p, p.relative_to(root)


def write_archive(path, entries, modes=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive creation prevents following an existing symlink or overwriting.
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as output:
        with tarfile.open(fileobj=output, mode='w:gz') as archive:
            for name, data in sorted(entries.items()):
                item = tarfile.TarInfo(name)
                item.size, item.mode = len(data), (modes or {}).get(name, 0o600)
                archive.addfile(item, io.BytesIO(data))


def export_local(args):
    project, home = args.project.resolve(), Path.home()
    public, private, problems, modes = {}, {}, [], {}

    def collect(path, name, private_only=False):
        if path.is_symlink():
            problems.append({'path': name, 'reason': 'symlink requires explicit dependency transfer'})
            return
        if not path.is_file():
            return
        data = path.read_bytes()
        sensitive = private_only or path.name.startswith('.env') or path.name in SECRET_NAMES or path.suffix in {'.pem', '.key'} or privileged_content(data)
        if sensitive:
            private[name] = data
            if not private_only:
                problems.append({'path': name, 'reason': 'kept in private archive; review before restoring as agent context'})
        else:
            public[name] = data
            modes[name] = 0o700 if path.stat().st_mode & 0o111 else 0o600

    for p, rel in walk(project):
        if p.name in {'AGENTS.md', 'AGENTS.override.md'}:
            collect(p, 'project/' + rel.as_posix())
    ancestors = []
    for index, parent in enumerate(reversed(project.parents)):
        for name in ('AGENTS.md', 'AGENTS.override.md'):
            p = parent / name
            if p.is_file():
                destination = f'context/ancestors/{index:02d}/{name}'
                collect(p, destination)
                ancestors.append({'source_directory': str(parent), 'file': destination})
    codex_home = args.codex_dir or Path(os.environ.get('CODEX_HOME', home / '.codex'))
    for name in ('AGENTS.md', 'AGENTS.override.md'):
        collect(codex_home / name, 'context/global/' + name)
    skill_roots = [
        (project / '.agents/skills', 'project/.agents/skills'),
        (project / '.codex/skills', 'project/.codex/skills'),
        (home / '.agents/skills', 'skills/global-agents'),
        (codex_home / 'skills', 'skills/global-codex'),
    ]
    skill_roots += [(p, f'skills/extra-{i}') for i, p in enumerate(args.skill_dir)]
    seen = set()
    for root, destination in skill_roots:
        if root.resolve() in seen:
            continue
        seen.add(root.resolve())
        # Include entire skill directories, including scripts, assets and references.
        if not root.is_dir():
            continue
        # Common skill installations link a top-level skill directory. Copy the
        # selected package's resolved contents, never emit a tar symlink.
        for child in sorted(root.iterdir()):
            if child.is_dir():
                for p, rel in walk(child):
                    collect(p, destination + '/' + child.name + '/' + rel.as_posix())
                for current, dirs, _ in os.walk(child.resolve(), followlinks=False):
                    for name in dirs:
                        linked = Path(current) / name
                        if linked.is_symlink():
                            problems.append({'path': destination + '/' + child.name + '/' + str(linked.relative_to(child.resolve())),
                                             'reason': 'nested directory symlink requires explicit dependency transfer'})
            else:
                collect(child, destination + '/' + child.name)
    # Configuration may contain tokens and local-only paths. Keep exact snapshots
    # private; do not auto-install an arbitrary client configuration in cloud.
    for path, label in [(codex_home / 'config.toml', 'config/codex.toml'),
                        (project / '.mcp.json', 'config/project-mcp.json')]:
        collect(path, label, True)
    for name in ('.env', '.env.local', '.env.production.local', '.dev.vars'):
        collect(project / name, 'env/' + name, True)
    for i, p in enumerate(args.env_file):
        if not p.is_file():
            raise ValueError(f'Missing selected environment file: {p}')
        collect(p, f'env/extra-{i}.env', True)
    selected = {k: os.environ[k] for k in VARIABLES if os.environ.get(k)}
    if args.supabase_token_file:
        selected['SUPABASE_ACCESS_TOKEN'] = args.supabase_token_file.read_text().strip()
    if selected:
        private['env/selected-variables.json'] = json.dumps(selected, ensure_ascii=False).encode()
    for path, label in [(args.ssh_key, 'ssh/deploy_key'),
                        (args.known_hosts, 'ssh/known_hosts'),
                        (args.ssh_config, 'ssh/config')]:
        if path:
            if not path.is_file() or path.is_symlink():
                raise ValueError(f'Missing or symlinked selected SSH file: {path}')
            collect(path, label, True)
    manifest = {
        'format': 1, 'kind': 'local-agent-context', 'source_project': str(project),
        'ancestors': ancestors,
        'files': {k: sha(v) for k, v in public.items()}, 'modes': modes,
        'private_files': list(sorted(private)), 'review_required': problems,
        'path_review': [k for k, v in public.items() if LOCAL_PATTERN.search(v)],
        'binary_presence': {k: bool(shutil.which(k)) for k in ('node', 'pnpm', 'python3', 'ssh', 'scp', 'supabase', 'rg')},
        'connections_require_account_authentication': True,
    }
    public['manifest.json'] = json.dumps(manifest, ensure_ascii=False, indent=2).encode()
    args.out.mkdir(parents=True, exist_ok=True)
    write_archive(args.out / 'dorigumi-local-transfer.tgz', public, modes)
    if private:
        write_archive(args.out / 'dorigumi-private.tgz', private)
    print(json.dumps({'agent_files': len(manifest['files']), 'private_files': len(private),
                      'review_items': len(problems), 'local_path_review_files': len(manifest['path_review']),
                      'out': str(args.out.resolve())}, ensure_ascii=False))


def read_context_archive(path):
    entries, size = {}, 0
    with tarfile.open(path, 'r:gz') as archive:
        for item in archive:
            p = Path(item.name)
            if not item.isfile() or p.is_absolute() or '..' in p.parts or item.name in entries:
                raise ValueError('Unsafe or duplicate archive member')
            size += item.size
            if size > LIMIT:
                raise ValueError('Transfer archive exceeds the unpacked size limit')
            entries[item.name] = archive.extractfile(item).read()
    manifest = json.loads(entries.pop('manifest.json'))
    if manifest.get('format') != 1 or manifest.get('kind') != 'local-agent-context':
        raise ValueError('Not a local agent context archive')
    if {k: sha(v) for k, v in entries.items()} != manifest['files']:
        raise ValueError('Archive integrity manifest mismatch')
    return entries, manifest


def import_local(args):
    project = args.project.resolve()
    entries, manifest = read_context_archive(args.archive)
    pending, conflicts, backups, target_modes = {}, [], {}, {}
    inherited = [k for k in entries if k.startswith('context/') and Path(k).name in {'AGENTS.md', 'AGENTS.override.md'}]
    scope_note = ''
    if inherited:
        scope_note = '\n\n## Imported local guidance\n\nRead `.cloud-handoff/local-manifest.json` and the following inherited local instructions. '
        scope_note += 'Apply global instructions first, then ancestor instructions in manifest order; project-specific instructions take precedence. '
        scope_note += 'For each directory, AGENTS.override.md takes precedence over AGENTS.md.\n\n'
        scope_note += '\n'.join('- `.cloud-handoff/' + k + '`' for k in sorted(inherited)) + '\n'
    for name, data in entries.items():
        parts = Path(name).parts
        if parts[0] == 'project':
            rel = Path(*parts[1:])
            if not (rel.name in {'AGENTS.md', 'AGENTS.override.md'} or rel.parts[:2] in {('.agents', 'skills'), ('.codex', 'skills')}):
                raise ValueError('Unexpected project file in agent archive')
            dest = project / rel
            if rel.as_posix() in {'AGENTS.md', 'AGENTS.override.md'}:
                data += scope_note.encode()
        elif parts[0] == 'skills' and len(parts) >= 3:
            dest = project / '.agents/skills' / Path(*parts[2:])
        elif parts[0] == 'context':
            dest = project / '.cloud-handoff' / name
        else:
            raise ValueError('Unexpected archive namespace')
        if not dest.resolve().is_relative_to(project) or dest.is_symlink():
            raise ValueError('Destination escapes project or uses a symlink')
        existing_differs = dest.exists() and dest.read_bytes() != data
        if existing_differs and args.prefer_local_agents and parts[0] == 'project' and dest.name in {'AGENTS.md', 'AGENTS.override.md'}:
            backups[dest] = dest.read_bytes()
        elif existing_differs:
            conflicts.append(str(dest.relative_to(project)))
        if dest in pending and pending[dest] != data:
            conflicts.append(str(dest.relative_to(project)))
        pending[dest] = data
        target_modes[dest] = manifest.get('modes', {}).get(name, 0o600) & 0o700
    if conflicts:
        raise ValueError('Conflicting existing files; preserve and reconcile before import: ' + ', '.join(sorted(set(conflicts))))
    for dest in backups:
        backup = project / '.cloud-handoff/backups' / dest.relative_to(project)
        if backup.exists():
            raise ValueError('An instruction backup already exists; reconcile before another replacement')
    # Nothing is written until archive integrity, destination scope, and all
    # conflicts have been checked. Credential archive members are never restored.
    for dest, data in pending.items():
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest in backups:
            backup = project / '.cloud-handoff/backups' / dest.relative_to(project)
            backup.parent.mkdir(parents=True, exist_ok=True)
            with backup.open('xb') as output:
                output.write(backups[dest])
            backup.chmod(0o600)
        if not dest.exists() or dest in backups:
            dest.write_bytes(data)
            dest.chmod(target_modes[dest])
    context = project / '.cloud-handoff'
    context.mkdir(exist_ok=True)
    (context / 'local-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(json.dumps({'imported_files': len(pending), 'path_review_files': len(manifest['path_review']),
                      'private_files_restored': 0, 'manifest': str(context / 'local-manifest.json')}))


def check(args):
    project = args.project.resolve()
    receipt_path = project / '.cloud-handoff/import-receipt.json'
    receipt = json.loads(receipt_path.read_text()) if receipt_path.is_file() else {}
    report = {
        'local_baseline_imported': (project / '.cloud-handoff/local-manifest.json').is_file() or bool(receipt.get('verified_payload_files')),
        'verified_local_payload_files': receipt.get('verified_payload_files', 0),
        'imported_local_skills': receipt.get('imported_skills', []),
        'project_agents_present': (project / 'AGENTS.md').is_file(),
        'saved_frontend_env_present': (project / '.cloud-handoff/frontend.env').is_file(),
        'skills': [str(p.relative_to(project)) for p, _ in walk(project / '.agents/skills') if p.name == 'SKILL.md'],
        'binaries': {k: bool(shutil.which(k)) for k in ('node', 'pnpm', 'python3', 'ssh', 'scp', 'rg')},
        'application_variables_present': {k: bool(os.environ.get(k)) for k in VARIABLES[:4]},
        'cli_token_present': bool(os.environ.get('SUPABASE_ACCESS_TOKEN')),
        'workspace_ssh_config_present': (project / '.cloud-handoff/ssh/config').is_file(),
        'ssh_files_present': {k: bool(os.environ.get(k)) and Path(os.environ[k]).is_file()
                              for k in ('DORIGUMI_SSH_KEY_FILE', 'DORIGUMI_SSH_KNOWN_HOSTS_FILE')},
        'ssh_transport_verified': False,
        'development_parity_verified': False,
    }
    policy = Path('/etc/codex/network-policy.json')
    if policy.is_file():
        data = json.loads(policy.read_text())
        http = data.get('http_network_policy', {})
        hosts = {x.get('host') for x in http.get('egress_rules', [])}
        required = ('api.bgm.tv', 'next.bgm.tv', 'lain.bgm.tv', 'lieattnufnvlzgpergiu.supabase.co')
        report['network'] = {'version': data.get('version'), 'vpn_configured': data.get('vpn_configured'),
                             'http_policy_type': http.get('type'),
                             'required_http_hosts_present': {k: k in hosts for k in required},
                             'tcp_grants': data.get('tcp_network_access')}
    context = project / '.cloud-handoff/local-manifest.json'
    if context.is_file():
        baseline = json.loads(context.read_text())
        report['local_path_review_files'] = baseline.get('path_review', [])
        report['local_export_review_items'] = baseline.get('review_required', [])
    report['note'] = 'Presence checks only. Plugin authentication, real requests, browser sandbox, local instruction compatibility and deployment must be verified separately.'
    print(json.dumps(report, ensure_ascii=False, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    export = sub.add_parser('export', help='Run on the local computer; export agent context and a separate private archive')
    export.add_argument('--project', type=Path, required=True)
    export.add_argument('--out', type=Path, required=True)
    export.add_argument('--codex-dir', type=Path, help='Explicit local Codex configuration directory when using a nondefault installation')
    for flag in ('ssh-key', 'known-hosts', 'ssh-config', 'supabase-token-file'):
        export.add_argument('--' + flag, type=Path)
    for flag in ('skill-dir', 'env-file'):
        export.add_argument('--' + flag, type=Path, action='append', default=[])
    restore = sub.add_parser('import', help='Restore only the agent context archive, preserving existing files')
    restore.add_argument('--project', type=Path, required=True)
    restore.add_argument('--archive', type=Path, required=True)
    restore.add_argument('--prefer-local-agents', action='store_true', help='Back up differing AGENTS files and restore the local originals; skill conflicts still stop')
    status = sub.add_parser('check', help='Report configuration presence without showing credentials')
    status.add_argument('--project', type=Path, required=True)
    args = parser.parse_args()
    try:
        if not args.project.is_dir():
            raise ValueError('Project directory is missing')
        {'export': export_local, 'import': import_local, 'check': check}[args.command](args)
    except (OSError, ValueError, KeyError, tarfile.TarError) as error:
        print(f'Transfer failed: {error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
