#!/usr/bin/env python3
"""Configure only this project's GitHub Actions values, without displaying them."""
import argparse
import base64
import json
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

REPO = "doritan/dorigumi"
PROJECT_URL = "https://lieattnufnvlzgpergiu.supabase.co"


def frontend_values(path):
    values = {}
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if line.startswith("export "):
            line = line[7:]
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip("\"'")
    url, key = values.get("VITE_SUPABASE_URL"), values.get("VITE_SUPABASE_ANON_KEY")
    if url != PROJECT_URL or urlsplit(url).scheme != "https" or not key:
        raise ValueError("Use this project's actual frontend URL and public key.")
    if key.startswith("eyJ"):
        try:
            payload = key.split(".")[1]
            role = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))["role"]
        except (ValueError, IndexError, KeyError, UnicodeDecodeError) as error:
            raise ValueError("Invalid frontend JWT.") from error
        if role != "anon":
            raise ValueError("Frontend JWT must have the anon role.")
    elif not key.startswith("sb_publishable_"):
        raise ValueError("Frontend key must be publishable or anon.")
    return {"VITE_SUPABASE_URL": url, "VITE_SUPABASE_ANON_KEY": key}


def configure(path, ssh_key=None, check_only=False):
    variables = frontend_values(path)
    if ssh_key:
        check = subprocess.run(["ssh-keygen", "-y", "-P", "", "-f", str(ssh_key)], capture_output=True)
        if check.returncode:
            raise RuntimeError("The explicitly selected SSH identity cannot be used noninteractively.")
    if not check_only:
        for name, value in variables.items():
            result = subprocess.run(["gh", "variable", "set", name, "--repo", REPO], input=value, text=True, capture_output=True)
            if result.returncode:
                raise RuntimeError(f"GitHub variable write failed for {name}; check api.github.com access and repository permissions. No values were displayed.")
        if ssh_key:
            with ssh_key.open("rb") as source:
                result = subprocess.run(["gh", "secret", "set", "DEPLOY_SSH_PRIVATE_KEY", "--repo", REPO], stdin=source, capture_output=True)
            if result.returncode:
                raise RuntimeError("GitHub SSH Secret write failed; check network and repository permissions. No value was displayed.")
    return {"repository": REPO, "mode": "check-only" if check_only else "configured",
            "variables": list(variables), "secrets": ["DEPLOY_SSH_PRIVATE_KEY"] if ssh_key else []}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frontend-env", type=Path, required=True)
    parser.add_argument("--ssh-key", type=Path, help="Explicit authorized deployment identity; optional")
    parser.add_argument("--check-only", action="store_true")
    args = parser.parse_args()
    try:
        print(json.dumps(configure(args.frontend_env, args.ssh_key, args.check_only)))
    except (ValueError, OSError, RuntimeError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    main()
