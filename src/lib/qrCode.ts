/**
 * Zero-dependency offline ISO/IEC 18004 QR Code encoder (Byte mode, EC Level M, Versions 1–10).
 * Keeps share URLs strictly on-device with zero external QR image API requests.
 */

interface QrVersionSpec {
  version: number;
  size: number;
  byteCapacity: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1DataWords: number;
  g2Blocks: number;
  g2DataWords: number;
  alignmentCenters: readonly number[];
  remainderBits: number;
}

// ISO/IEC 18004 Table 7 & Table 9 — Error Correction Level M (15% recovery), Byte Mode.
const VERSION_SPECS_M: readonly QrVersionSpec[] = [
  { version: 1, size: 21, byteCapacity: 14, ecPerBlock: 10, g1Blocks: 1, g1DataWords: 16, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [], remainderBits: 0 },
  { version: 2, size: 25, byteCapacity: 26, ecPerBlock: 16, g1Blocks: 1, g1DataWords: 28, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [6, 18], remainderBits: 7 },
  { version: 3, size: 29, byteCapacity: 42, ecPerBlock: 26, g1Blocks: 1, g1DataWords: 44, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [6, 22], remainderBits: 7 },
  { version: 4, size: 33, byteCapacity: 62, ecPerBlock: 18, g1Blocks: 2, g1DataWords: 32, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [6, 26], remainderBits: 7 },
  { version: 5, size: 37, byteCapacity: 84, ecPerBlock: 24, g1Blocks: 2, g1DataWords: 43, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [6, 30], remainderBits: 7 },
  { version: 6, size: 41, byteCapacity: 106, ecPerBlock: 16, g1Blocks: 4, g1DataWords: 27, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [6, 34], remainderBits: 7 },
  { version: 7, size: 45, byteCapacity: 122, ecPerBlock: 18, g1Blocks: 4, g1DataWords: 31, g2Blocks: 0, g2DataWords: 0, alignmentCenters: [6, 22, 38], remainderBits: 0 },
  { version: 8, size: 49, byteCapacity: 152, ecPerBlock: 22, g1Blocks: 2, g1DataWords: 38, g2Blocks: 2, g2DataWords: 39, alignmentCenters: [6, 24, 42], remainderBits: 0 },
  { version: 9, size: 53, byteCapacity: 180, ecPerBlock: 22, g1Blocks: 3, g1DataWords: 36, g2Blocks: 2, g2DataWords: 37, alignmentCenters: [6, 26, 46], remainderBits: 0 },
  { version: 10, size: 57, byteCapacity: 213, ecPerBlock: 26, g1Blocks: 4, g1DataWords: 43, g2Blocks: 1, g2DataWords: 44, alignmentCenters: [6, 28, 50], remainderBits: 0 },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const msg = new Uint8Array(data.length + ecCount);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      msg[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return msg.slice(data.length);
}

function computeFormatBits(mask: number): number {
  // EC Level M = 00
  const data = (0 << 3) | (mask & 0x7);
  let rem = data << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if ((rem >>> (i + 10)) & 1) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 5; i >= 0; i -= 1) {
    if ((rem >>> (i + 12)) & 1) {
      rem ^= 0x1f25 << i;
    }
  }
  return (version << 12) | rem;
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function buildDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const totalDataWords = spec.g1Blocks * spec.g1DataWords + spec.g2Blocks * spec.g2DataWords;
  const bits: number[] = [];

  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Byte mode indicator = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for V1-V9, 16 bits for V10+
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }

  const maxBits = totalDataWords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < termLen; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(totalDataWords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) {
      val = (val << 1) | bits[i + b];
    }
    out[byteIdx] = val;
    byteIdx += 1;
  }

  let padToggle = 0;
  while (byteIdx < totalDataWords) {
    out[byteIdx] = padToggle === 0 ? 0xec : 0x11;
    padToggle = 1 - padToggle;
    byteIdx += 1;
  }

  return out;
}

function buildFinalBitStream(dataWords: Uint8Array, spec: QrVersionSpec): number[] {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const block = dataWords.slice(offset, offset + spec.g1DataWords);
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecPerBlock));
    offset += spec.g1DataWords;
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const block = dataWords.slice(offset, offset + spec.g2DataWords);
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecPerBlock));
    offset += spec.g2DataWords;
  }

  const maxDataLen = Math.max(spec.g1DataWords, spec.g2DataWords);
  const interleaved: number[] = [];
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const block of dataBlocks) {
      if (col < block.length) interleaved.push(block[col]);
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col += 1) {
    for (const block of ecBlocks) {
      interleaved.push(block[col]);
    }
  }

  const bits: number[] = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i -= 1) {
      bits.push((byte >>> i) & 1);
    }
  }
  for (let i = 0; i < spec.remainderBits; i += 1) bits.push(0);
  return bits;
}

function makeEmptyMatrix(size: number): { modules: boolean[][]; reserved: boolean[][] } {
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  return { modules, reserved };
}

function setReserved(
  modules: boolean[][],
  reserved: boolean[][],
  row: number,
  col: number,
  dark: boolean,
): void {
  if (row < 0 || col < 0 || row >= modules.length || col >= modules.length) return;
  modules[row][col] = dark;
  reserved[row][col] = true;
}

function placeFinder(modules: boolean[][], reserved: boolean[][], topRow: number, leftCol: number): void {
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = topRow + r;
      const cc = leftCol + c;
      if (rr < 0 || cc < 0 || rr >= modules.length || cc >= modules.length) continue;
      const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
      const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      setReserved(modules, reserved, rr, cc, inOuter && (onBorder || inCenter));
    }
  }
}

function placeAlignment(modules: boolean[][], reserved: boolean[][], centerRow: number, centerCol: number): void {
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      setReserved(modules, reserved, centerRow + r, centerCol + c, dark);
    }
  }
}

function reserveFormatAndVersion(modules: boolean[][], reserved: boolean[][], spec: QrVersionSpec): void {
  const n = spec.size;
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setReserved(modules, reserved, 8, i, false);
      setReserved(modules, reserved, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setReserved(modules, reserved, 8, n - 1 - i, false);
  }
  for (let i = 0; i < 7; i += 1) {
    setReserved(modules, reserved, n - 1 - i, 8, false);
  }
  // Dark module
  setReserved(modules, reserved, n - 8, 8, true);

  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = Boolean((vBits >>> i) & 1);
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setReserved(modules, reserved, b, a, dark);
      setReserved(modules, reserved, a, b, dark);
    }
  }
}

function writeFormatBits(modules: boolean[][], mask: number): void {
  const n = modules.length;
  const bits = computeFormatBits(mask);

  // First copy: around top-left finder
  const topLeftCoords: Array<[number, number]> = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i += 1) {
    const dark = Boolean((bits >>> (14 - i)) & 1);
    const [r, c] = topLeftCoords[i];
    modules[r][c] = dark;
  }

  // Second copy: bottom-left vertical & top-right horizontal
  for (let i = 0; i < 7; i += 1) {
    modules[n - 1 - i][8] = Boolean((bits >>> (14 - i)) & 1);
  }
  for (let i = 0; i < 8; i += 1) {
    modules[8][n - 8 + i] = Boolean((bits >>> (7 - i)) & 1);
  }
}

function maskMatches(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function computePenalty(modules: boolean[][]): number {
  const n = modules.length;
  let penalty = 0;

  // Rule 1: runs of 5+ same-color modules
  for (let r = 0; r < n; r += 1) {
    let run = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === modules[r][c - 1]) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let run = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === modules[r - 1][c]) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark/light ratio balance
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const pct = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export interface QrCodeMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

export function encodeQrMatrix(text: string): QrCodeMatrix | null {
  const bytes = utf8Bytes(text);
  if (bytes.length === 0) return null;
  const spec = VERSION_SPECS_M.find((s) => s.byteCapacity >= bytes.length);
  if (!spec) return null;

  const dataWords = buildDataCodewords(bytes, spec);
  const stream = buildFinalBitStream(dataWords, spec);

  const { modules: base, reserved } = makeEmptyMatrix(spec.size);
  placeFinder(base, reserved, 0, 0);
  placeFinder(base, reserved, 0, spec.size - 7);
  placeFinder(base, reserved, spec.size - 7, 0);

  // Timing patterns
  for (let i = 8; i < spec.size - 8; i += 1) {
    const dark = i % 2 === 0;
    setReserved(base, reserved, 6, i, dark);
    setReserved(base, reserved, i, 6, dark);
  }

  // Alignment patterns (skip corners overlapping finder patterns)
  for (const r of spec.alignmentCenters) {
    for (const c of spec.alignmentCenters) {
      if (reserved[r][c]) continue;
      placeAlignment(base, reserved, r, c);
    }
  }

  reserveFormatAndVersion(base, reserved, spec);

  // Place data bits in upward/downward 2-column zig-zag
  let bitIdx = 0;
  let upward = true;
  for (let col = spec.size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1; // skip vertical timing column
    for (let step = 0; step < spec.size; step += 1) {
      const row = upward ? spec.size - 1 - step : step;
      for (const offset of [0, 1]) {
        const cc = col - offset;
        if (reserved[row][cc]) continue;
        base[row][cc] = bitIdx < stream.length ? stream[bitIdx] === 1 : false;
        bitIdx += 1;
      }
    }
    upward = !upward;
  }

  // Select best mask by penalty score
  let bestModules: boolean[][] = base;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row) => [...row]);
    for (let r = 0; r < spec.size; r += 1) {
      for (let c = 0; c < spec.size; c += 1) {
        if (!reserved[r][c] && maskMatches(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    writeFormatBits(candidate, mask);
    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  return { version: spec.version, size: spec.size, modules: bestModules };
}

export function buildQrSvgPath(matrix: QrCodeMatrix, quietZone = 4): { viewBoxSize: number; path: string } {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return {
    viewBoxSize: matrix.size + quietZone * 2,
    path: parts.join(''),
  };
}
