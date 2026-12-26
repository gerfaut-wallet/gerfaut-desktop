#!/usr/bin/env bash
# What build.sh does with the directory --out names, on a throwaway
# repository and with a stand-in for the container engine: nothing is
# built and nothing is downloaded.
#
#   reproducible/build.test.sh
set -euo pipefail
cd "$(dirname "$0")"
exec python3 -I - "$PWD" <<'PYTHON'
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

recipe = pathlib.Path(sys.argv[1])

# Writes one artefact where a real engine would: in the folder mounted on
# /out, or nowhere on this machine when -v names a volume.
ENGINE = r"""#!/usr/bin/env bash
set -eu
[ "$1" = run ] || exit 0
out="" phase=""
for arg in "$@"; do
    case "$arg" in
        *:/out) out="${arg%:/out}" ;;
        fetch|build) phase="$arg" ;;
    esac
done
if [ "$phase" = fetch ] && [ -n "${LANDS_DURING_FETCH:-}" ]; then
    echo mine > "$LANDS_DURING_FETCH"
fi
if [ "$phase" = build ]; then
    case "$out" in /*) echo built > "$out/artefact" ;; esac
fi
"""


def git(folder, *args):
    identity = ["-c", "user.name=test", "-c", "user.email=test@example.org"]
    done = subprocess.run(
        ["git", "-C", folder, *identity, "-c", "commit.gpgsign=false", *args],
        check=True, capture_output=True, text=True,
    )
    return done.stdout.strip()


def commit(folder):
    git(folder, "init", "-q")
    git(folder, "add", ".")
    git(folder, "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "test")
    return git(folder, "rev-parse", "HEAD")


class Bench:
    def __init__(self, root):
        self.root = pathlib.Path(root).resolve()
        core = self.root / "gerfaut-core"
        core.mkdir()
        (core / "file").write_text("core\n")
        pin = commit(core)
        self.repo = self.root / "gerfaut-desktop"
        shutil.copytree(recipe, self.repo / "reproducible", ignore=shutil.ignore_patterns("out"))
        (self.repo / ".github").mkdir()
        (self.repo / ".github/gerfaut-core.rev").write_text(pin + "\n")
        (self.repo / "rust-toolchain.toml").write_text('channel = "1.0.0"\n')
        (self.repo / ".gitignore").write_text("reproducible/out/\n")
        commit(self.repo)
        self.engine = self.root / "engine"
        self.engine.write_text(ENGINE)
        self.engine.chmod(0o755)
        self.work = self.root / "work"
        self.work.mkdir()

    def build(self, *args, **env):
        return subprocess.run(
            ["bash", self.repo / "reproducible/build.sh", "linux", "--skip-image", *args],
            cwd=self.work, capture_output=True, text=True,
            env={**os.environ, "GERFAUT_ENGINE": str(self.engine), **env},
        )


def keeps_what_a_folder_holds(b):
    out = b.work / "Downloads"
    (out / "sub").mkdir(parents=True)
    (out / "sub/letter").write_text("mine\n")
    (out / ".hidden").write_text("mine\n")
    run = b.build("--out", str(out))
    assert (out / "sub/letter").read_text() == "mine\n", "a file was removed"
    assert (out / ".hidden").read_text() == "mine\n", "a hidden file was removed"
    assert run.returncode == 1 and "not empty" in run.stderr, run
    assert not (out / "artefact").exists(), "built into a folder that was refused"


def keeps_what_lands_during_the_downloads(b):
    late = b.work / "out/late"
    run = b.build("--out", "out", LANDS_DURING_FETCH=str(late))
    assert late.read_text() == "mine\n", "a file was removed"
    assert run.returncode == 1 and "not empty" in run.stderr, run


def fills_an_empty_folder(b):
    out = b.work / "empty"
    out.mkdir()
    run = b.build("--out", str(out))
    assert run.returncode == 0, run
    assert (out / "artefact").exists(), run


def fills_a_relative_folder(b):
    run = b.build("--out", "dist")
    assert run.returncode == 0, run
    assert (b.work / "dist/artefact").exists(), run
    assert f"artefacts in {b.work / 'dist'}" in run.stdout, run


def fills_the_default_folder(b):
    run = b.build()
    assert run.returncode == 0, run
    assert (b.repo / "reproducible/out/linux/artefact").exists(), run


failed = 0
for case in (
    keeps_what_a_folder_holds,
    keeps_what_lands_during_the_downloads,
    fills_an_empty_folder,
    fills_a_relative_folder,
    fills_the_default_folder,
):
    with tempfile.TemporaryDirectory() as root:
        try:
            case(Bench(root))
            print(f"ok    {case.__name__}")
        except (AssertionError, OSError) as error:
            failed += 1
            print(f"FAIL  {case.__name__}: {error}")
sys.exit(1 if failed else 0)
PYTHON
