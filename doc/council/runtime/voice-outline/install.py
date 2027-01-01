"""Check or install the native-runtime-safe Orca mail bypass."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone

SOURCE_SHA256 = "d3a3d790f3e759bf514454501f305ef7d327961335ecc352861f9a02e2960315"
V1_SHA256 = "3844b4d2e0b53b8bc7deee118e5cbbc1d296e25570bebc6384d68be9f6eaf5d7"
V2_SHA256 = "dd61993f1de62b52001758a4c85a17315907b7274a6f1ab3daaf275aaf895282"
V3_SHA256 = "4c31c44866fad046e43c31d1f1492b1f5704d3c60ae722d6fdfaf5ea226c9955"
HERE = Path(__file__).resolve().parent

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--install", action="store_true", help="Install after successful tests; default only checks")
parser.add_argument("--target", type=Path, default=Path.home() / ".claude/skills/voice-outline/hooks/register.ts",
                    help="Hook file (override for testing only)")
args = parser.parse_args()
target = args.target.resolve(strict=True)
original = target.read_bytes()
source_hash = hashlib.sha256(original).hexdigest()
if source_hash not in (SOURCE_SHA256, V1_SHA256, V2_SHA256, V3_SHA256):
    raise SystemExit(f"Refusing to patch {target}: original hash differs. Review/rebase the patch; nothing written.")

with tempfile.TemporaryDirectory(prefix="voice-outline-check-") as directory:
    root = Path(directory)
    (root / "hooks").mkdir()
    (root / ".claude-plugin").mkdir()
    candidate = root / "hooks/register.ts"
    shutil.copy2(target, candidate)
    (root / "hooks/hooks.json").write_text('{"modules":["./register.ts"]}\n')
    (root / ".claude-plugin/plugin.json").write_text('{"name":"voice-outline","version":"0.1.0","description":"Temporary native hook test"}\n')
    shutil.copy2(HERE / "native.test.ts", root / "native.test.ts")
    diffs = []
    if source_hash == SOURCE_SHA256:
        diffs.append("orca-agent-mail.patch")
    if source_hash in (SOURCE_SHA256, V1_SHA256):
        diffs.append("orca-agent-mail-native.patch")
    if source_hash != V3_SHA256:
        diffs.append("orca-agent-mail-preamble.patch")
    for name in diffs:
        with (HERE / name).open("rb") as diff:
            subprocess.run(["patch", str(candidate)], stdin=diff, check=True)
    if hashlib.sha256(candidate.read_bytes()).hexdigest() != V3_SHA256:
        raise SystemExit("Candidate hash differs; nothing written.")
    subprocess.run(["claude", "plugin", "test", str(root)], check=True)
    if source_hash == V3_SHA256:
        print(f"CHECK PASSED. V3 already installed: {target}")
        raise SystemExit(0)
    if not args.install:
        print(f"CHECK PASSED. Not installed: {target}")
        raise SystemExit(0)

    # Create the backup and staged replacement beside the real file, not
    # beside the ~/.claude/skills symlink. The final rename is atomic.
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    backup = target.with_name(f"{target.name}.before-orca-mail-v3.{stamp}.bak")
    if target.read_bytes() != original:
        raise SystemExit("Hook changed during testing; nothing written.")
    with backup.open("xb") as file:
        file.write(original)
        file.flush()
        os.fsync(file.fileno())
    shutil.copystat(target, backup)
    fd, staged_name = tempfile.mkstemp(prefix=".voice-outline-", dir=target.parent)
    os.close(fd)
    staged = Path(staged_name)
    try:
        shutil.copy2(target, staged)
        with staged.open("wb") as file:
            file.write(candidate.read_bytes())
            file.flush()
            os.fsync(file.fileno())
        if target.read_bytes() != original:
            raise SystemExit(f"Hook changed during staging; not replaced. Backup: {backup}")
        os.replace(staged, target)
        assert target.read_bytes() == candidate.read_bytes()
    finally:
        staged.unlink(missing_ok=True)
    print(f"INSTALLED: {target}")
    print(f"BACKUP: {backup}")
    print("Start fresh Council and ordinary human Claude Code sessions before the live smoke test.")
