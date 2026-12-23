"""테스트가 읽는 모듈 밖 파일만 바뀌어도 CI가 시작되는지 확인합니다 (표준 라이브러리만 사용).

실행: python -m unittest discover -s .github/scripts
Python 테스트가 조립하는 경로(root / "dev" / ...)와 Compose 파일은 아직 다루지 않습니다.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
SPRING = "Backend/sts/SmartRoutePlanner"
WEB = "Frontend/trip"


def trigger_paths(text, event):
    """on.<event>.paths 목록. 이 저장소가 쓰는 블록 형식만 읽고, 다른 형식이면 실패합니다."""
    block = re.search(rf"^  {event}:\n((?:    .*\n|\s*\n)+)", text, re.M)
    paths = block and re.search(r"^    paths:\n((?:      .*\n)+)", block[1], re.M)
    if not paths:
        raise AssertionError(f"on.{event}.paths 를 찾지 못했습니다")
    result = []
    for line in paths[1].splitlines():
        item = re.fullmatch(r'      - "([\w./*-]+)"', line)
        if not item:
            raise AssertionError(f"지원하지 않는 paths 항목: {line.strip()}")
        result.append(item[1])
    return result


def matches(pattern, path):
    """GitHub 경로 필터: * 는 한 폴더 안, ** 는 하위 폴더까지."""
    parts = re.split(r"(\*\*|\*)", pattern)
    regex = "".join({"**": ".*", "*": "[^/]*"}.get(p, re.escape(p)) for p in parts)
    return re.fullmatch(regex, path) is not None


def workflow(name):
    return (WORKFLOWS / f"{name}.yml").read_text(encoding="utf-8")


def started_by(path):
    """path 하나만 바꾼 PR과 push가 시작하는 워크플로. 둘이 다르면 실패합니다."""
    started = {
        event: {name for name in ("backend-ci", "frontend-ci")
                if any(matches(p, path) for p in trigger_paths(workflow(name), event))}
        for event in ("pull_request", "push")
    }
    if started["pull_request"] != started["push"]:
        raise AssertionError(f"PR과 push의 경로가 다릅니다: {path} {started}")
    return started["push"]


def outside_files(module, sources, base_of):
    """테스트의 "../" 문자열 중 module 밖에 실제로 있는 파일."""
    found = set()
    for source in sources:
        for literal in re.findall(r"""["'`](\.\./[^"'`\s]+)["'`]""", source.read_text(encoding="utf-8")):
            target = (base_of(source) / literal).resolve()
            if target.is_file() and target.is_relative_to(ROOT) and not target.is_relative_to(ROOT / module):
                found.add(target.relative_to(ROOT).as_posix())
    return found


def spring_files():
    sources = (ROOT / SPRING / "src/test").rglob("*.java")
    return outside_files(SPRING, sources, lambda _: ROOT / SPRING)  # Gradle은 모듈 폴더에서 실행합니다.


def web_files():
    sources = [p for folder in ("src", "tests") for p in (ROOT / WEB / folder).rglob("*.js")]
    return outside_files(WEB, sources, lambda source: source.parent)


class ChangedFile(unittest.TestCase):
    def test_api_launch_script_starts_backend(self):
        self.assertEqual(started_by("dev/api.sh"), {"backend-ci"})

    def test_upgrade_sql_starts_backend(self):
        self.assertEqual(started_by("docs/upgrade/P1-place-photo-cleanup.sql"), {"backend-ci"})

    def test_preview_check_starts_frontend(self):
        self.assertEqual(started_by("dev/check-preview.mjs"), {"frontend-ci"})

    def test_preview_check_is_parsed_by_frontend(self):
        self.assertRegex(workflow("frontend-ci"), r"(?m)^ +run: node --check \S*dev/check-preview\.mjs$")

    def test_module_files_start_only_their_own_workflow(self):
        self.assertEqual(started_by(f"{SPRING}/build.gradle"), {"backend-ci"})
        self.assertEqual(started_by("Backend/python/server.py"), {"backend-ci"})
        self.assertEqual(started_by(f"{WEB}/src/map.jsx"), {"frontend-ci"})

    def test_documents_start_nothing(self):
        for path in ("README.md", "docs/LOCAL-PAIR.md", "docs/upgrade/R2-place-cache.md"):
            self.assertEqual(started_by(path), set(), path)


class FilesReadByTests(unittest.TestCase):
    def test_spring_files_start_backend(self):
        files = spring_files()
        self.assertIn("dev/api.sh", files)  # 빈 목록으로 통과하지 않게 합니다.
        self.assertEqual({f for f in files if "backend-ci" not in started_by(f)}, set())

    def test_spring_files_are_gradle_inputs(self):
        build = (ROOT / SPRING / "build.gradle").read_text(encoding="utf-8")
        inputs = re.findall(r"^\s*inputs\.file\('([^']+)'\)", build, re.M)
        declared = {(ROOT / SPRING / p).resolve().relative_to(ROOT).as_posix() for p in inputs}
        self.assertEqual(spring_files() - declared, set())

    def test_web_files_start_frontend(self):
        self.assertEqual({f for f in web_files() if "frontend-ci" not in started_by(f)}, set())


if __name__ == "__main__":
    unittest.main()
