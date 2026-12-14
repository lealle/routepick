"""JaCoCo XML 보고서에서 전체 줄·분기 커버리지를 읽어 GitHub Actions 요약에 적습니다 (표준 라이브러리만 사용)."""
import os
import sys
import xml.etree.ElementTree as ET


def main(path: str) -> None:
    if not os.path.exists(path):
        print(f"커버리지 보고서가 없습니다: {path}")
        return
    root = ET.parse(path).getroot()
    rows = []
    for counter in root.findall("counter"):
        kind = counter.get("type")
        if kind not in ("LINE", "BRANCH", "METHOD", "CLASS"):
            continue
        missed, covered = int(counter.get("missed")), int(counter.get("covered"))
        total = missed + covered
        pct = 100.0 * covered / total if total else 0.0
        rows.append(f"| {kind} | {covered}/{total} | {pct:.1f}% |")
    text = "### 테스트 커버리지 (JaCoCo)\n\n| 종류 | 덮은 수/전체 | 비율 |\n|---|---|---|\n" + "\n".join(rows) + "\n"
    print(text)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(text)


if __name__ == "__main__":
    main(sys.argv[1])
