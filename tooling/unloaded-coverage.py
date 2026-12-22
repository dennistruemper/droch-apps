"""Write LCOV with zero hits for source files that no coverage report contains.

Bun's coverage lists only files that a test loads. Without this, changed lines
in an unloaded file would be invisible to the changed-line gate instead of
counting as uncovered, as they did with Vitest's all-files coverage.

Usage: python3 unloaded-coverage.py OUTPUT REPORT...
"""

import re
import subprocess
import sys
from pathlib import Path

INCLUDE = re.compile(
    r"^(apps/[^/]+/src/.+\.tsx?|server/src/.+\.ts|shared/src/.+\.tsx?|tooling/.+\.(ts|mjs))$"
)
EXCLUDE = re.compile(r"(\.test\.ts|\.d\.ts)$|^tooling/bun/")
COMMENT = re.compile(r"^\s*(//|/\*|\*|\*/)")


def reported(paths: list[str], root: Path) -> set[str]:
    files = set()
    for report in paths:
        for line in Path(report).read_text().splitlines():
            if line.startswith("SF:"):
                path = Path(line[3:])
                if path.is_absolute() and path.is_relative_to(root):
                    path = path.relative_to(root)
                # Browser reports may use the container's checkout path.
                match = re.search(r"(?:^|/)((?:apps|server|shared|tooling)/.+)$", str(path))
                files.add(match.group(1) if match else str(path))
    return files


def code_lines(source: str) -> list[int]:
    """Approximate executable lines: everything except blank and comment lines."""
    return [
        number
        for number, text in enumerate(source.splitlines(), start=1)
        if text.strip() and not COMMENT.match(text)
    ]


def main() -> None:
    output, reports = sys.argv[1], sys.argv[2:]
    root = Path.cwd()
    tracked = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.splitlines()
    loaded = reported(reports, root)
    records = []
    for path in sorted(tracked):
        if not INCLUDE.match(path) or EXCLUDE.search(path) or path in loaded:
            continue
        if not Path(path).is_file():
            continue
        lines = code_lines(Path(path).read_text())
        body = "".join(f"DA:{number},0\n" for number in lines)
        records.append(f"SF:{path}\n{body}LF:{len(lines)}\nLH:0\nend_of_record\n")
    Path(output).write_text("".join(records))
    print(f"{len(records)} source files without coverage data are counted as uncovered")


main()
