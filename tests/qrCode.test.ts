import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQrSvgPath, encodeQrMatrix } from '../src/lib/qrCode.ts';

function isFinderPatternAt(modules: boolean[][], topRow: number, leftCol: number): boolean {
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
      const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      const expected = onBorder || inCenter;
      if (modules[topRow + r][leftCol + c] !== expected) return false;
    }
  }
  return true;
}

test('encodeQrMatrix handles short and typical RocketMoto share URLs', () => {
  const shortMatrix = encodeQrMatrix('https://x.co');
  assert.ok(shortMatrix);
  assert.equal(shortMatrix.version, 1);
  assert.equal(shortMatrix.size, 21);
  assert.ok(isFinderPatternAt(shortMatrix.modules, 0, 0));
  assert.ok(isFinderPatternAt(shortMatrix.modules, 0, 14));
  assert.ok(isFinderPatternAt(shortMatrix.modules, 14, 0));

  const shareUrl = 'https://rocketmoto.us/my-list?trip=AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  const shareMatrix = encodeQrMatrix(shareUrl);
  assert.ok(shareMatrix);
  assert.equal(shareMatrix.size, 17 + shareMatrix.version * 4);
  assert.ok(isFinderPatternAt(shareMatrix.modules, 0, 0));
  assert.ok(isFinderPatternAt(shareMatrix.modules, 0, shareMatrix.size - 7));
  assert.ok(isFinderPatternAt(shareMatrix.modules, shareMatrix.size - 7, 0));

  // Verify dark module at (4*v + 9, 8) === (size - 8, 8)
  assert.equal(shareMatrix.modules[shareMatrix.size - 8][8], true);

  // Verify horizontal & vertical timing patterns alternate
  for (let i = 8; i < shareMatrix.size - 8; i += 1) {
    assert.equal(shareMatrix.modules[6][i], i % 2 === 0);
    assert.equal(shareMatrix.modules[i][6], i % 2 === 0);
  }
});

test('encodeQrMatrix returns null for empty or oversized input and builds valid SVG path', () => {
  assert.equal(encodeQrMatrix(''), null);
  assert.equal(encodeQrMatrix('a'.repeat(300)), null);

  const matrix = encodeQrMatrix('https://rocketmoto.us/my-list?trip=0123456789abcdef0123456789abcdef');
  assert.ok(matrix);
  const svg = buildQrSvgPath(matrix, 4);
  assert.equal(svg.viewBoxSize, matrix.size + 8);
  assert.ok(svg.path.startsWith('M'));
  assert.ok(svg.path.includes('h1v1h-1z'));
});
