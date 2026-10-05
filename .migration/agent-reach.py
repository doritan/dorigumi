#!/usr/bin/env python3
"""Run the official CLI with its configuration in a writable workspace path."""
import os
from pathlib import Path

from agent_reach.config import Config
from agent_reach.cli import main

root = Path(__file__).resolve().parent.parent
config_file = Path(os.environ.get(
    "DORIGUMI_AGENT_REACH_CONFIG_FILE",
    root / ".cloud-handoff/agent-reach/config.yaml",
)).resolve()
config_file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
Config.CONFIG_DIR = config_file.parent
Config.CONFIG_FILE = config_file

if __name__ == "__main__":
    main()
