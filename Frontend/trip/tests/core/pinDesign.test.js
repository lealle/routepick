// 날짜 색이 서로 구분되는지지 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY_COLORS, UNASSIGNED_COLOR } from '../../src/lib/routePalette.js';

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
// 색각 이상을 흉내 내는 행렬(Machado 외 2009, 심함 1.0). 선형 RGB에 곱한다.
const VISION = {
  보통: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  적색약: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  녹색약: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  청색약: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function oklab(hex, matrix) {
  const seen = rgb(hex);
  const [r, g, b] = matrix.map((row) => Math.min(1, Math.max(0, row.reduce((sum, m, i) => sum + m * seen[i], 0))));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
// OKLab 거리의 100배
function distance(a, b, matrix) {
  const other = oklab(b, matrix);
  return 100 * Math.hypot(...oklab(a, matrix).map((v, i) => v - other[i]));
}
const whiteContrast = (hex) => {
  const [r, g, b] = rgb(hex);
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};
// Google 기본 지도의 땅, 도로, 물, 공원, 큰길에 가까운 색
const MAP_GROUND = ['#F5F5F5', '#FFFFFF', '#AADAFF', '#90DAEE', '#C3ECB2', '#D3F8E2', '#FDE293', '#E8EAED'];

for (const [vision, matrix] of Object.entries(VISION)) {
  test(`날짜 색 다섯 개가 서로, 미지정 회색, 지도 배경과 구분된다: ${vision}`, () => {
    DAY_COLORS.forEach((color, i) => {
      for (const other of DAY_COLORS.slice(i + 1)) {
        assert.ok(distance(color, other, matrix) >= 12, `${color} ${other}: ${distance(color, other, matrix).toFixed(1)}`);
      }
      assert.ok(distance(color, UNASSIGNED_COLOR, matrix) >= 9, `${color} 회색: ${distance(color, UNASSIGNED_COLOR, matrix).toFixed(1)}`);
    });
    for (const color of [...DAY_COLORS, UNASSIGNED_COLOR]) for (const ground of MAP_GROUND) {
      assert.ok(distance(color, ground, matrix) >= 20, `${color} 배경 ${ground}`);
    }
  });
}

test('핀 색 위의 흰 글자는 대비가 4.5 이상이다', () => {
  for (const color of [...DAY_COLORS, UNASSIGNED_COLOR]) assert.ok(whiteContrast(color) >= 4.5, `${color} ${whiteContrast(color)}`);
});
