const $ = (id) => document.getElementById(id);
const canvas = $("preview");
const ctx = canvas.getContext("2d");

let timer = null;
let currentFrames = null;
let currentLeds = 0;
let currentFrameCount = 0;
let currentIndex = 0;
let currentLayout = "LINE";
let currentCols = 1;
let currentRows = 1;

const LAYOUT_IDS = {
  LINE: 0,
  ZIGZAG_Z: 1,
  SNAKE_S: 2,
  GRID: 3
};

const MAX_PROGRAM_BYTES = 0x7fffffff;
const PREVIEW_FRAMES = 120;
const PREVIEW_LEDS = 1200;
const PREVIEW_BYTES = 24 * 1024 * 1024;

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampByte(value) {
  return clamp(Math.round(value), 0, 255);
}

function parseHex(value) {
  const raw = String(value).trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) {
    throw new Error("Color must be in #RRGGBB format");
  }
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16)
  ];
}

function mix(from, to, amount) {
  const a = clamp(amount, 0, 1);
  return from * (1 - a) + to * a;
}

function hsvToRgb(hue, saturation, value) {
  const h = ((hue % 1) + 1) % 1;
  const scaled = h * 6;
  const sector = Math.floor(scaled) % 6;
  const f = scaled - Math.floor(scaled);
  const p = value * (1 - saturation);
  const q = value * (1 - f * saturation);
  const t = value * (1 - (1 - f) * saturation);
  let rgb;
  if (sector === 0) rgb = [value, t, p];
  else if (sector === 1) rgb = [q, value, p];
  else if (sector === 2) rgb = [p, value, t];
  else if (sector === 3) rgb = [p, q, value];
  else if (sector === 4) rgb = [t, p, value];
  else rgb = [value, p, q];
  return rgb.map((part) => part * 255);
}

function palette(colors, position) {
  const scaled = (((position % 1) + 1) % 1) * colors.length;
  const index = Math.floor(scaled);
  const fraction = scaled - index;
  const from = colors[index % colors.length];
  const to = colors[(index + 1) % colors.length];
  return from.map((part, i) => mix(part, to[i], fraction));
}

function mixAny(from, to, amount) {
  if (Array.isArray(from) && Array.isArray(to)) {
    return from.map((part, index) => mix(part, to[index], amount));
  }
  return mix(from, to, amount);
}

function fract(value) {
  return value - Math.floor(value);
}

function noise(a, b) {
  return fract(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453);
}

const FONT_5X7 = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  5: ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  6: ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  9: ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"]
};

function glyphPixel(text, gx, gy) {
  if (gx < 0 || gy < 0 || gy > 6) {
    return false;
  }
  const index = Math.floor(gx / 6);
  if (index >= text.length) {
    return false;
  }
  const column = gx % 6;
  if (column === 5) {
    return false;
  }
  const rows = FONT_5X7[text[index]];
  return Boolean(rows && rows[gy][column] === "1");
}

function glyphColumn(text, gx) {
  for (let row = 0; row < 7; row++) {
    if (glyphPixel(text, gx, row)) {
      return true;
    }
  }
  return false;
}

const PIXEL_W = 12;
const PIXEL_H = 8;
const DEFAULT_PIXEL_PATTERN = [
  "001100001100",
  "011110011110",
  "111111111111",
  "111111111111",
  "011111111110",
  "001111111100",
  "000111111000",
  "000011110000"
].join("");
const CUSTOM3D_DEFAULT = [
  "v 0 1.4 0",
  "v 1.05 0 0",
  "v 0 0 1.05",
  "v -1.05 0 0",
  "v 0 0 -1.05",
  "v 0 -1.4 0",
  "e 1 2",
  "e 1 3",
  "e 1 4",
  "e 1 5",
  "e 2 3",
  "e 3 4",
  "e 4 5",
  "e 5 2",
  "e 2 6",
  "e 3 6",
  "e 4 6",
  "e 5 6"
].join("\n");
const CUSTOM3D_PRESETS = {
  diamond: CUSTOM3D_DEFAULT,
  cube: [
    "v -1 -1 -1", "v 1 -1 -1", "v 1 1 -1", "v -1 1 -1",
    "v -1 -1 1", "v 1 -1 1", "v 1 1 1", "v -1 1 1",
    "e 1 2", "e 2 3", "e 3 4", "e 4 1",
    "e 5 6", "e 6 7", "e 7 8", "e 8 5",
    "e 1 5", "e 2 6", "e 3 7", "e 4 8"
  ].join("\n"),
  pyramid: [
    "v 0 1.4 0",
    "v -1 -1 -1", "v 1 -1 -1", "v 1 -1 1", "v -1 -1 1",
    "e 1 2", "e 1 3", "e 1 4", "e 1 5",
    "e 2 3", "e 3 4", "e 4 5", "e 5 2"
  ].join("\n"),
  prism: [
    "v -1 -1 -1", "v 1 -1 -1", "v 0 1 -1",
    "v -1 -1 1", "v 1 -1 1", "v 0 1 1",
    "e 1 2", "e 2 3", "e 3 1",
    "e 4 5", "e 5 6", "e 6 4",
    "e 1 4", "e 2 5", "e 3 6"
  ].join("\n"),
  star: [
    "v 0 1.5 0", "v 0 -1.5 0",
    "v 1.3 0 0", "v -1.3 0 0", "v 0 0 1.3", "v 0 0 -1.3",
    "e 1 3", "e 1 4", "e 1 5", "e 1 6",
    "e 2 3", "e 2 4", "e 2 5", "e 2 6",
    "e 3 5", "e 5 4", "e 4 6", "e 6 3"
  ].join("\n"),
  rocket: [
    "v 0 1.5 0",
    "v 0.7 0.7 0.7", "v -0.7 0.7 0.7", "v -0.7 0.7 -0.7", "v 0.7 0.7 -0.7",
    "v 0.7 -0.7 0.7", "v -0.7 -0.7 0.7", "v -0.7 -0.7 -0.7", "v 0.7 -0.7 -0.7",
    "v 0 -1.5 0",
    "e 1 2", "e 1 3", "e 1 4", "e 1 5",
    "e 2 3", "e 3 4", "e 4 5", "e 5 2",
    "e 2 6", "e 3 7", "e 4 8", "e 5 9",
    "e 6 7", "e 7 8", "e 8 9", "e 9 6",
    "e 6 10", "e 7 10", "e 8 10", "e 9 10"
  ].join("\n"),
  ring: [
    "v 1 0 0", "v 0.7 0 0.7", "v 0 0 1", "v -0.7 0 0.7",
    "v -1 0 0", "v -0.7 0 -0.7", "v 0 0 -1", "v 0.7 0 -0.7",
    "e 1 2", "e 2 3", "e 3 4", "e 4 5",
    "e 5 6", "e 6 7", "e 7 8", "e 8 1"
  ].join("\n")
};
const CUBE_VERTICES = [
  [-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]
];
const CUBE_EDGES = [
  [0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3],
  [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]
];
const PYRAMID_VERTICES = [
  [0, 1.25, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]
];
const PYRAMID_EDGES = [
  [0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]
];
const PRISM_VERTICES = [
  [-1, -1, -1], [1, -1, -1], [0, 1, -1],
  [-1, -1, 1], [1, -1, 1], [0, 1, 1]
];
const PRISM_EDGES = [
  [0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3],
  [0, 3], [1, 4], [2, 5]
];
const STAR_VERTICES = [
  [0, 1.3, 0], [0, -1.3, 0], [1.2, 0, 0], [-1.2, 0, 0],
  [0, 0, 1.2], [0, 0, -1.2]
];
const STAR_EDGES = [
  [0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 4], [4, 3], [3, 5], [5, 2]
];
const HELIX_STEPS = 14;
const HELIX_VERTICES = [];
const HELIX_EDGES = [];
for (let strand = 0; strand < 2; strand++) {
  for (let step = 0; step < HELIX_STEPS; step++) {
    const angle = step * 0.85 + strand * Math.PI;
    const y = -1.2 + (2.4 * step) / (HELIX_STEPS - 1);
    HELIX_VERTICES.push([0.75 * Math.cos(angle), y, 0.75 * Math.sin(angle)]);
  }
}
for (let strand = 0; strand < 2; strand++) {
  const base = strand * HELIX_STEPS;
  for (let step = 0; step < HELIX_STEPS - 1; step++) {
    HELIX_EDGES.push([base + step, base + step + 1]);
  }
}
for (let step = 0; step < HELIX_STEPS; step += 2) {
  HELIX_EDGES.push([step, HELIX_STEPS + step]);
}
const wireframeProjectionCaches = new Map();

function glyphPixelScaled(text, gx, gy, scale, spacing) {
  if (gx < 0 || gy < 0) {
    return false;
  }
  const step = scale * 5 + spacing;
  const index = Math.floor(gx / step);
  if (index >= text.length) {
    return false;
  }
  const localX = gx - index * step;
  if (localX >= scale * 5) {
    return false;
  }
  const col = Math.floor(localX / scale);
  const row = Math.floor(gy / scale);
  if (row > 6) {
    return false;
  }
  const rows = FONT_5X7[text[index]];
  return Boolean(rows && rows[row][col] === "1");
}

function glyphColumnScaled(text, gx, scale, spacing) {
  for (let gy = 0; gy < scale * 7; gy++) {
    if (glyphPixelScaled(text, gx, gy, scale, spacing)) {
      return true;
    }
  }
  return false;
}

function glyphWidth(text, scale, spacing) {
  return Math.max(1, text.length * (scale * 5 + spacing) - spacing);
}

function pixelPatternAt(pattern, x, y) {
  if (x < 0 || x >= PIXEL_W || y < 0 || y >= PIXEL_H) {
    return false;
  }
  return pattern[y * PIXEL_W + x] === "1";
}

function pixelColumnAt(pattern, x) {
  for (let y = 0; y < PIXEL_H; y++) {
    if (pixelPatternAt(pattern, x, y)) {
      return true;
    }
  }
  return false;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / lengthSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function rotateProjectVertices(vertices, t) {
  const ay = t * 0.7;
  const ax = t * 0.43;
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  return vertices.map(([x, y, z]) => {
    const rx = x * cy - z * sy;
    const rz = x * sy + z * cy;
    const ry = y * cx - rz * sx;
    const rz2 = y * sx + rz * cx;
    const perspective = 2.8 / (2.8 - rz2);
    return [
      0.5 + rx * 0.36 * perspective,
      0.5 + ry * 0.36 * perspective,
      rz2
    ];
  });
}

function projectedWireframe(name, vertices, t, cols, rows) {
  const key = `${name}:${Math.floor(t * 1000)}:${cols}:${rows}`;
  if (wireframeProjectionCaches.has(key)) {
    return wireframeProjectionCaches.get(key);
  }
  if (wireframeProjectionCaches.size > 120) {
    wireframeProjectionCaches.clear();
  }
  const points = rotateProjectVertices(vertices, t);
  wireframeProjectionCaches.set(key, points);
  return points;
}

function wireframeRgb(v, name, vertices, edges, colorOffset = 0) {
  const cols = Math.max(1, v.cols);
  const rows = Math.max(1, v.rows);
  const points = projectedWireframe(name, vertices, v.t, cols, rows);
  let distance = Infinity;
  let depth = 0;
  for (const [start, end] of edges) {
    const a = points[start];
    const b = points[end];
    const current = distanceToSegment(v.x, v.y, a[0], a[1], b[0], b[1]);
    if (current < distance) {
      distance = current;
      depth = (a[2] + b[2]) / 2;
    }
  }
  const width = Math.max(0.045, 1.8 / Math.max(cols, rows));
  const line = Math.pow(Math.max(0, 1 - distance / width), 1.7);
  const glow = Math.max(0, 1 - distance / (width * 3)) * 0.18;
  return palette(v.colors, depth * 0.12 + v.t * 0.04 + colorOffset)
    .map((part) => part * (line + glow + 0.035));
}

const EXTRA_EFFECTS = {
  TEXT3D(v) {
    const text = v.text || "OPENLED";
    const scale = v.textScale || 1;
    const spacing = Number.isFinite(v.textSpacing) ? v.textSpacing : 1;
    const depthSize = v.textDepth || 3;
    const width = glyphWidth(text, scale, spacing);
    const height = scale * 7;
    const horizontal = v.textDir === "RIGHT_LEFT" || v.textDir === "LEFT_RIGHT";
    const forward = v.textDir === "LEFT_RIGHT" || v.textDir === "TOP_BOTTOM";
    const axis = horizontal
      ? v.col - v.textOffsetX
      : v.row - v.textOffsetY;
    const depthAxis = horizontal
      ? v.row - v.textOffsetY
      : v.col - v.textOffsetX;
    const axisCount = horizontal ? v.cols : v.rows;
    const depthCount = horizontal ? v.rows : v.cols;
    const travel = axisCount + width + 2;
    const shift = Math.floor(v.t * 6) % travel;
    const gx = forward
      ? axis + shift - axisCount - 1
      : axis - shift + width + 1;
    const gy = depthAxis - Math.floor((depthCount - height) / 2);
    const flat = depthCount < height;
    const front = flat
      ? glyphColumnScaled(text, gx, scale, spacing)
      : glyphPixelScaled(text, gx, gy, scale, spacing);
    const shine = 0.72 + 0.28 * Math.sin(v.t * 4 + v.col * 0.25);
    if (front) {
      return palette(v.colors, gx / width + v.t * 0.04)
        .map((part) => part * shine);
    }
    for (let layer = 1; layer <= depthSize; layer++) {
      const side = flat ? false : glyphPixelScaled(text, gx + layer, gy - layer, scale, spacing);
      const top = flat ? false : glyphPixelScaled(text, gx + layer, gy + layer, scale, spacing);
      if (side) {
        return v.colors[5].map((part) => part * Math.max(0.18, 0.5 - layer * 0.04));
      }
      if (top) {
        return v.colors[4].map((part) => part * Math.max(0.24, 0.7 - layer * 0.06));
      }
    }
    return [2, 4, 10];
  },
  PIXEL3D(v) {
    const pattern = typeof v.pixelPattern === "string" && v.pixelPattern.length === PIXEL_W * PIXEL_H
      ? v.pixelPattern
      : DEFAULT_PIXEL_PATTERN;
    const depthSize = v.textDepth || 3;
    const cols = Math.max(1, v.cols);
    const rows = Math.max(1, v.rows);
    const travel = cols + PIXEL_W + depthSize + 2;
    const shift = Math.floor(v.t * 5) % travel;
    const ax = v.col - shift;
    const verticalSpace = rows - PIXEL_H;
    const bob = verticalSpace > 0
      ? Math.round(Math.sin(v.t * 2) * Math.min(2, Math.floor(verticalSpace / 3)))
      : 0;
    const ay = rows === 1
      ? Math.floor(PIXEL_H / 2)
      : verticalSpace >= 0
        ? v.row - Math.floor(verticalSpace / 2) + bob
        : Math.floor(v.row * PIXEL_H / rows);
    const front = rows === 1 ? pixelColumnAt(pattern, ax) : pixelPatternAt(pattern, ax, ay);
    const shine = 0.74 + 0.26 * Math.sin(v.t * 4 + ax * 0.4);
    if (front) {
      return palette(v.colors, ax / PIXEL_W + ay / PIXEL_H * 0.3 + v.t * 0.06)
        .map((part) => part * shine);
    }
    for (let layer = 1; layer <= depthSize; layer++) {
      const sideX = ax + layer;
      const sideY = rows === 1 ? ay : ay + layer;
      const topY = rows === 1 ? ay : ay - layer;
      const side = rows === 1 ? pixelColumnAt(pattern, sideX) : pixelPatternAt(pattern, sideX, sideY);
      const top = rows === 1 ? false : pixelPatternAt(pattern, sideX, topY);
      if (side) {
        return v.colors[5].map((part) => part * Math.max(0.2, 0.52 - layer * 0.04));
      }
      if (top) {
        return v.colors[4].map((part) => part * Math.max(0.26, 0.72 - layer * 0.06));
      }
    }
    return [1, 3, 7];
  },
  CUBE3D(v) {
    return wireframeRgb(v, "cube", CUBE_VERTICES, CUBE_EDGES);
  },
  PYRAMID3D(v) {
    return wireframeRgb(v, "pyramid", PYRAMID_VERTICES, PYRAMID_EDGES, 0.22);
  },
  TUNNEL3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const square = Math.max(Math.abs(dx), Math.abs(dy));
    const ring = fract(square * 4 - v.t * 0.9);
    const line = Math.pow(Math.max(0, 1 - Math.abs(ring - 0.5) * 9), 1.6);
    const spokes = Math.pow(Math.abs(Math.sin(Math.atan2(dy, dx) * 8)), 16) * 0.35;
    const intensity = Math.min(1, line + spokes * 0.18 + 0.035);
    return palette(v.colors, square * 0.8 + v.t * 0.05)
      .map((part) => part * intensity);
  },
  SPHERE3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const radiusSq = dx * dx + dy * dy;
    if (radiusSq > 1) {
      return palette(v.colors, v.t * 0.05).map((part) => part * 0.03);
    }
    const z = Math.sqrt(1 - radiusSq);
    const longitude = Math.atan2(dx, z) + v.t * 0.5;
    const latitude = Math.asin(dy);
    const lonLine = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(longitude * 5)) * 10), 2);
    const latLine = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(latitude * 6)) * 10), 2);
    const limb = Math.pow(radiusSq, 5) * 0.25;
    const light = clamp(0.2 + 0.8 * (-dx * 0.3 - dy * 0.25 + z * 0.75), 0.15, 1);
    const intensity = Math.min(1, (lonLine + latLine) * light + limb + 0.03);
    return palette(v.colors, longitude / (2 * Math.PI) + latitude * 0.12 + v.t * 0.03)
      .map((part) => part * intensity);
  },
  SPIRAL3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const radius = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const phase = angle * 3 - Math.log(radius + 0.08) * 7 + v.t * 2.4;
    const arm = Math.pow(Math.abs(Math.sin(phase)), 12);
    const core = Math.max(0, 1 - radius * 2.4);
    const intensity = Math.min(1, arm * 0.85 + core * 0.55 + 0.03);
    return palette(v.colors, phase / (2 * Math.PI) + v.t * 0.04)
      .map((part) => part * intensity);
  },
  RINGS3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const tilt = dy / (0.55 + 0.45 * Math.cos(v.t * 0.8));
    const radius = Math.hypot(dx, tilt);
    const z = fract(radius * 2.4 - v.t * 1.1);
    const ring = Math.pow(Math.max(0, 1 - Math.abs(z - 0.5) * 10), 2);
    const angle = Math.atan2(tilt, dx);
    const sweep = Math.pow(Math.abs(Math.sin(angle * 3 + v.t * 1.6)), 18) * 0.35;
    const intensity = Math.min(1, ring + sweep + 0.03 / (radius + 0.2));
    return palette(v.colors, radius * 0.55 + v.t * 0.05)
      .map((part) => part * intensity);
  },
  WAVE3D(v) {
    const x = (v.x - 0.5) * 2;
    const y = (v.y - 0.5) * 2;
    const height = Math.sin(x * 5 + v.t * 2.2) * Math.cos(y * 4.5 - v.t * 1.4);
    const crest = Math.pow(Math.abs(height), 3);
    const gridX = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(x * 7 + v.t * 0.8)) * 10), 2);
    const gridY = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(y * 7 - v.t * 0.6)) * 10), 2);
    const light = clamp(0.35 + height * 0.65, 0.1, 1);
    const intensity = Math.min(1, 0.05 + crest * 0.75 + Math.max(gridX, gridY) * 0.5 * light);
    return palette(v.colors, height * 0.25 + v.t * 0.04)
      .map((part) => part * intensity);
  },
  PRISM3D(v) {
    return wireframeRgb(v, "prism", PRISM_VERTICES, PRISM_EDGES, 0.42);
  },
  HELIX3D(v) {
    return wireframeRgb(v, "helix", HELIX_VERTICES, HELIX_EDGES, 0.78);
  },
  STAR3D(v) {
    return wireframeRgb(v, "star", STAR_VERTICES, STAR_EDGES, 0.6);
  },
  ORBIT3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const tilt = 0.42 + 0.18 * Math.sin(v.t * 0.7);
    const depth = dy / tilt;
    const radius = Math.hypot(dx, depth);
    const angle = Math.atan2(depth, dx);
    const ring = Math.pow(Math.max(0, 1 - Math.abs(radius - 0.78) * 13), 2);
    const inner = Math.pow(Math.max(0, 1 - Math.abs(radius - 0.34) * 16), 2);
    const comet = Math.pow(Math.max(0, Math.cos(angle - v.t * 2.1)), 26);
    const core = Math.max(0, 1 - radius * 2.6);
    const shading = clamp(0.45 + depth * 0.35, 0.2, 1);
    const intensity = Math.min(1, (ring * 0.55 + inner * 0.35) * shading + comet * 0.9 + core * 0.4 + 0.02);
    return palette(v.colors, angle / (Math.PI * 2) + radius * 0.3 + v.t * 0.05)
      .map((part) => part * intensity);
  },
  JUMP2025(v) {
    const step = Math.floor(v.t * 4);
    const band = Math.floor((v.x * 0.7 + v.y * 0.3) * 6 + step);
    const level = Math.pow(Math.abs(Math.sin(band * 1.7 + v.t * 2.5)), 3);
    const flash = Math.pow(Math.max(0, Math.sin(v.t * 8)), 24) * 0.45;
    const intensity = clamp(0.08 + level * 0.85 + flash, 0, 1);
    return palette(v.colors, (step + band * 0.17) * 0.13 + v.t * 0.02)
      .map((part) => part * intensity);
  },
  BLOCKS2025(v) {
    const size = 0.14;
    const gx = v.x / size;
    const gy = v.y / size;
    const bx = Math.floor(gx);
    const by = Math.floor(gy);
    const seed = fract(Math.sin(bx * 12.3 + by * 45.7 + Math.floor(v.t * 4) * 9.1) * 43758.5453);
    const edge = Math.min(fract(gx), 1 - fract(gx), fract(gy), 1 - fract(gy));
    const seam = edge < 0.08 ? 0.25 : 1;
    const intensity = (0.15 + seed * 0.85) * seam;
    return palette(v.colors, seed + v.t * 0.03)
      .map((part) => part * intensity);
  },
  GRADIENT2025(v) {
    const flow = fract(v.x * 0.5 + v.y * 0.25 + v.t * 0.18);
    const depth = clamp(0.55 + 0.45 * Math.sin(v.x * 7 + v.y * 5 - v.t * 1.8), 0.2, 1);
    const band = 0.35 + 0.65 * Math.pow(Math.abs(Math.sin(flow * Math.PI * 3)), 2);
    return palette(v.colors, flow + v.t * 0.03)
      .map((part) => part * band * depth);
  },
  CURTAIN2025(v) {
    const fold = Math.pow(Math.abs(Math.sin(v.x * Math.PI * 10 + Math.sin(v.y * 3 + v.t * 1.5) * 0.35)), 10);
    const depth = clamp(0.55 + 0.45 * Math.sin(v.x * 5 - v.t * 2.1), 0.2, 1);
    const bottom = clamp(0.25 + v.y * 0.9, 0.15, 1);
    const intensity = Math.min(1, 0.06 + fold * 0.85 + bottom * 0.12);
    return palette(v.colors, v.x * 0.5 + v.y * 0.2 + v.t * 0.04)
      .map((part) => part * intensity * depth);
  },
  SCAN2025(v) {
    const diagonal = fract(v.y + v.x * 0.08 - v.t * 0.22);
    const line = Math.pow(Math.max(0, 1 - Math.abs(diagonal - 0.5) * 18), 2);
    const glow = Math.max(0, 1 - Math.abs(diagonal - 0.5) * 4) * 0.18;
    const grid = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(v.y * Math.PI * 8)) * 10), 2) * 0.18;
    return palette(v.colors, v.y * 0.6 + v.t * 0.08)
      .map((part) => part * Math.min(1, line + glow + grid + 0.02));
  },
  RANDOM2025(v) {
    const gx = v.x * 12;
    const gy = v.y * 9;
    const bx = Math.floor(gx);
    const by = Math.floor(gy);
    const step = Math.floor(v.t * 6);
    const seed = fract(Math.sin(bx * 127.1 + by * 311.7 + step * 74.7) * 43758.5453);
    const edge = Math.min(fract(gx), 1 - fract(gx), fract(gy), 1 - fract(gy));
    const seam = edge < 0.09 ? 0.3 : 1;
    const intensity = clamp(seed > 0.52 ? 0.25 + (seed - 0.52) * 1.6 : 0.05, 0.05, 1) * seam;
    return palette(v.colors, seed + v.t * 0.03)
      .map((part) => part * intensity);
  },
  VORTEX3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const radius = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const twist = angle * 2 + 3.2 / (radius + 0.18) - v.t * 3.4;
    const arm = Math.pow(Math.abs(Math.sin(twist)), 10);
    const depth = Math.max(0, 1 - radius * 0.95);
    const intensity = Math.min(1, arm * 0.92 + depth * 0.28 + 0.02);
    return palette(v.colors, twist / (Math.PI * 2) + v.t * 0.05)
      .map((part) => part * intensity);
  },
  PLASMA3D(v) {
    const x = (v.x - 0.5) * 2;
    const y = (v.y - 0.5) * 2;
    const field =
      Math.sin(x * 4 + v.t * 1.7) +
      Math.sin(y * 5 - v.t * 1.3) +
      Math.sin((x + y) * 3 + v.t * 0.9) +
      Math.sin(Math.hypot(x, y) * 6 - v.t * 2.1);
    const level = (field / 4 + 1) / 2;
    const shade = 0.5 + 0.5 * Math.sin((x - y) * 3 + v.t * 2);
    const intensity = 0.18 + 0.82 * Math.pow(level, 1.6);
    return palette(v.colors, level + v.t * 0.03)
      .map((part) => part * intensity * (0.55 + 0.45 * shade));
  },
  LASER3D(v) {
    const x = (v.x - 0.5) * 2;
    const y = (v.y - 0.5) * 2;
    let beams = 0;
    for (let i = 0; i < 3; i++) {
      const angle = v.t * (0.65 + i * 0.22) + i * 2.1;
      const offset = Math.sin(v.t * (1.1 + i * 0.35) + i) * 0.55;
      const distance = Math.abs(x * Math.sin(angle) - y * Math.cos(angle) - offset);
      beams = Math.max(beams, Math.pow(Math.max(0, 1 - distance * 13), 3));
    }
    const core = Math.max(0, 1 - Math.hypot(x, y) * 2.4) * 0.3;
    const intensity = Math.min(1, beams + core + 0.015);
    return palette(v.colors, x * 0.2 + y * 0.12 + v.t * 0.08)
      .map((part) => part * intensity);
  },
  AURORA3D(v) {
    const x = (v.x - 0.5) * 2;
    const y = (v.y - 0.5) * 2;
    const wave = Math.sin(x * 2.5 + v.t * 1.4) * 0.18 + Math.sin(x * 5.2 - v.t * 0.9) * 0.08;
    const ribbon = Math.max(0, 1 - Math.abs(y - wave - 0.12) * 4.2);
    const ribbon2 = Math.max(0, 1 - Math.abs(y - wave + 0.3) * 6) * 0.6;
    const shimmer = 0.5 + 0.5 * Math.sin((x + y) * 8 + v.t * 3);
    const intensity = Math.min(1, (ribbon + ribbon2) * shimmer * 0.85 + 0.02);
    return palette(v.colors, x * 0.2 + y * 0.1 + v.t * 0.04)
      .map((part) => part * intensity);
  },
  NOVA3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const radius = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const rays = Math.pow(Math.abs(Math.cos(angle * 9 + v.t * 1.7)), 18);
    const pulse = Math.pow(Math.max(0, Math.sin(v.t * 2.2)), 6);
    const core = Math.max(0, 1 - radius * 2.5);
    const halo = Math.max(0, 1 - Math.abs(radius - (0.45 + pulse * 0.25)) * 4) * 0.6;
    const intensity = Math.min(1, rays * (0.35 + 0.65 * pulse) * (1 - radius * 0.35) + core * 0.8 + halo + 0.02);
    return palette(v.colors, angle / (Math.PI * 2) + radius * 0.4 + v.t * 0.06)
      .map((part) => part * intensity);
  },
  KALEIDO3D(v) {
    const dx = (v.x - 0.5) * 2;
    const dy = (v.y - 0.5) * 2;
    const radius = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const folded = Math.abs(fract(angle * 4 / (Math.PI * 2)) - 0.5);
    const pattern = Math.pow(Math.abs(Math.sin(folded * Math.PI * 2 + radius * 4 - v.t * 2)), 3);
    const depth = clamp(0.55 + 0.45 * Math.cos(radius * 5 + v.t * 1.2), 0.2, 1);
    const intensity = Math.min(1, pattern * 0.9 + depth * 0.12 + 0.02);
    return palette(v.colors, folded * 2 + radius * 0.4 + v.t * 0.05)
      .map((part) => part * intensity);
  },
  METEOR2025(v) {
    const cycle = 2.6;
    const phase = v.t / cycle;
    const wipeIdx = Math.floor(phase);
    const wipeP = fract(phase);
    const isLine = v.rows <= 1;
    const axis = isLine ? v.x : v.y;
    const cross = isLine ? 0 : v.x;
    const colId = isLine ? v.i : v.col;
    const wipePos = wipeP * 1.25 - 0.1;
    const auto = v.t * 0.16;
    const fromCol = palette(v.colors, wipeIdx * 0.19 + auto);
    const toCol = palette(v.colors, (wipeIdx + 1) * 0.19 + auto + 0.08);
    const baseCol = axis <= wipePos ? toCol : fromCol;
    const fold = 0.78 + 0.22 * Math.pow(Math.abs(Math.sin(cross * Math.PI * 10)), 2);
    let r = baseCol[0] * 0.28 * fold;
    let g = baseCol[1] * 0.28 * fold;
    let b = baseCol[2] * 0.28 * fold;
    const sweep = Math.pow(Math.max(0, 1 - Math.abs(axis - wipePos) * 10), 2) * 0.9;
    const sweepCol = palette(v.colors, auto + wipeP * 0.5 + 0.35);
    r += sweepCol[0] * sweep * 0.35;
    g += sweepCol[1] * sweep * 0.35;
    b += sweepCol[2] * sweep * 0.35;
    for (let m = 0; m < 3; m++) {
      const seed = colId * 13.7 + m * 7.9;
      const speed = 0.45 + fract(Math.sin(seed) * 43758.5453) * 0.45;
      const head = fract(v.t * speed + fract(Math.sin(seed * 1.7) * 23111.123));
      const dist = head - axis;
      const tail = 0.22 + fract(Math.sin(seed * 2.3) * 951.33) * 0.22;
      if (dist >= 0 && dist < tail) {
        const k = Math.pow(1 - dist / tail, 2.2);
        const headGlow = Math.pow(Math.max(0, 1 - dist * 18), 2);
        const mc = palette(v.colors, auto * 1.4 + m * 0.22 + colId * 0.01 + head * 0.15);
        r += mc[0] * k * 0.95 + 255 * headGlow * 0.55;
        g += mc[1] * k * 0.95 + 255 * headGlow * 0.55;
        b += mc[2] * k * 0.95 + 255 * headGlow * 0.55;
      }
    }
    const sparkle = fract(Math.sin((colId + 1) * 91.7 + Math.floor(v.t * 12 + (v.row || 0) * 0.3) * 47.3) * 43758.5453);
    if (sparkle > 0.968) {
      const tw = 0.55 + 0.45 * Math.sin(v.t * 18 + colId);
      const sc = palette(v.colors, auto * 2 + colId * 0.02);
      r += (180 + sc[0] * 0.3) * tw; g += (180 + sc[1] * 0.3) * tw; b += (180 + sc[2] * 0.3) * tw;
    }
    return [r, g, b];
  },
  FIREWORKS3D(v) {
    const isLine = v.rows <= 1;
    const x = (v.x - 0.5) * 2;
    const y = isLine ? 0 : (v.y - 0.5) * 2;
    let r = 2, g = 2, b = 6;
    for (let k = 0; k < 3; k++) {
      const period = 1.9 + k * 0.41;
      const phase = v.t / period + k * 0.63;
      const id = Math.floor(phase);
      const p = fract(phase);
      const cx = (fract(Math.sin(id * 12.9898 + k * 78.233) * 43758.5453) - 0.5) * (isLine ? 1.6 : 1.2);
      const cy = (fract(Math.sin(id * 93.9898 + k * 12.345) * 27183.123) - 0.5) * (isLine ? 0 : 1.0);
      const dx = x - cx;
      const dy = y - cy;
      const d = isLine ? Math.abs(dx) : Math.hypot(dx, dy);
      const radius = 0.12 + p * 1.05;
      const ring = Math.pow(Math.max(0, 1 - Math.abs(d - radius) * 9), 2) * Math.max(0, 1 - p);
      const trail = Math.pow(Math.max(0, 1 - Math.abs(d - radius * 0.82) * 7), 2) * Math.max(0, 1 - p) * 0.35;
      const core = Math.max(0, 1 - d * (5 + p * 7)) * Math.max(0, 1 - p * 1.5) * 0.7;
      const angle = isLine ? (dx < 0 ? Math.PI : 0) : Math.atan2(dy, dx);
      const rays = Math.pow(Math.abs(Math.cos(angle * (6 + (id % 4)) + k)), 10);
      const burst = rays * Math.pow(Math.max(0, 1 - Math.abs(d - radius * 0.92) * 6), 2) * Math.max(0, 1 - p) * 0.55;
      const fade = Math.pow(Math.max(0, 1 - p), 1.35);
      const col = palette(v.colors, id * 0.19 + k * 0.27 + v.t * 0.07 + p * 0.05);
      const inten = (ring + trail + core + burst) * fade;
      r += col[0] * inten;
      g += col[1] * inten;
      b += col[2] * inten;
    }
    const tw = fract(Math.sin((v.i + 1) * 41.3 + Math.floor(v.t * 10) * 17.1) * 43758.5453);
    if (tw > 0.986) {
      const s = 0.4 + 0.6 * Math.sin(v.t * 20 + v.i);
      const sc = palette(v.colors, v.t * 0.3 + v.i * 0.01);
      r += (140 + sc[0] * 0.35) * s; g += (140 + sc[1] * 0.35) * s; b += (140 + sc[2] * 0.35) * s;
    }
    return [r, g, b];
  },
  CUSTOM3D(v) {
    return wireframeRgb(v, `custom:${v.customModel}`, v.customVertices, v.customEdges, 0.35);
  }
};

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function mapIndex(index, layout, cols, rows) {
  if (layout === "LINE") {
    return { col: index, row: 0 };
  }
  const row = Math.floor(index / cols) % rows;
  const within = index % cols;
  let col = within;
  if (layout === "ZIGZAG_Z" && row % 2 === 1) {
    col = cols - 1 - within;
  } else if (layout === "SNAKE_S" && row % 2 === 0) {
    col = cols - 1 - within;
  }
  return { col, row };
}

function intFrom(id, label, min, max = Infinity) {
  const raw = $(id).value.trim();
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(
      Number.isFinite(max)
        ? `${label} must be between ${min} and ${max}`
        : `${label} must be a whole number of at least ${min}`
    );
  }
  return value;
}

function readText(id) {
  const raw = $(id).value
    .toUpperCase()
    .replace(/[^A-Z0-9 .!?:-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
  return raw || "OPENLED";
}

function readPixelPattern() {
  const raw = String($("pixelPattern").value || "").replace(/[^01]/g, "");
  return raw.length === PIXEL_W * PIXEL_H ? raw : DEFAULT_PIXEL_PATTERN;
}

function parseCustom3dModel(raw) {
  const text = String(raw || "")
    .replace(/#.*$/gm, "")
    .replace(/\/\/.*$/gm, "");
  if (text.length > 16000) {
    throw new Error("Custom 3D: model is too long. Keep it under 16,000 characters.");
  }
  const vertices = [];
  const edgeRefs = [];
  for (const line of text.split(/[\n;]+/)) {
    const parts = line.trim().split(/[\s,]+/).filter(Boolean);
    if (!parts.length) {
      continue;
    }
    const tag = parts[0].toLowerCase();
    if (tag === "v" || tag === "vertex" || tag === "p" || tag === "point") {
      if (parts.length < 4) {
        throw new Error(`Custom 3D: "${line.trim()}" needs x y z.`);
      }
      const point = parts.slice(1, 4).map(Number);
      if (!point.every(Number.isFinite)) {
        throw new Error(`Custom 3D: "${line.trim()}" has an invalid number.`);
      }
      if (vertices.length >= 160) {
        throw new Error("Custom 3D: maximum 160 points.");
      }
      vertices.push(point);
    } else if (tag === "e" || tag === "edge") {
      if (parts.length < 3) {
        throw new Error(`Custom 3D: "${line.trim()}" needs two point numbers.`);
      }
      const start = Number(parts[1]);
      const end = Number(parts[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        throw new Error(`Custom 3D: "${line.trim()}" needs whole point numbers.`);
      }
      if (edgeRefs.length >= 400) {
        throw new Error("Custom 3D: maximum 400 edges.");
      }
      edgeRefs.push([start, end]);
    } else {
      throw new Error(`Custom 3D: "${line.trim()}" is not valid. Use v x y z or e a b.`);
    }
  }
  if (vertices.length < 2) {
    throw new Error("Custom 3D: add at least 2 points with v x y z.");
  }
  if (!edgeRefs.length) {
    throw new Error("Custom 3D: add at least 1 edge with e a b.");
  }
  const edges = edgeRefs.map(([start, end]) => {
    const a = start - 1;
    const b = end - 1;
    if (a < 0 || b < 0 || a >= vertices.length || b >= vertices.length) {
      throw new Error(`Custom 3D: edge ${start}-${end} is outside points 1-${vertices.length}.`);
    }
    if (a === b) {
      throw new Error(`Custom 3D: edge ${start}-${end} connects a point to itself.`);
    }
    return [a, b];
  });
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const point of vertices) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  const center = min.map((value, axis) => (value + max[axis]) / 2);
  const span = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 0.001);
  const scale = 2.4 / span;
  return {
    vertices: vertices.map((point) => point.map((value, axis) => (value - center[axis]) * scale)),
    edges
  };
}

function readConfig() {
  const leds = intFrom("leds", "LED count", 1);
  const layout = $("layout").value;
  const effect = $("effect").value;
  let cols = 1;
  let rows = 1;
  if (layout !== "LINE") {
    cols = intFrom("cols", "Columns", 1);
    rows = intFrom("rows", "Rows", 1);
    const capacity = cols * rows;
    if (!Number.isSafeInteger(capacity) || capacity < leds) {
      throw new Error("Columns × Rows must be at least the LED count");
    }
  }
  let custom3d = { raw: "", vertices: [], edges: [] };
  if (effect === "CUSTOM3D") {
    const raw = String($("customModel").value || "").trim();
    custom3d = { raw, ...parseCustom3dModel(raw) };
  }
  return {
    leds,
    fps: intFrom("fps", "FPS", 1, 60),
    seconds: intFrom("seconds", "Duration", 1, 120),
    effect,
    layout,
    cols,
    rows,
    colorA: parseHex($("colorA").value),
    colorB: parseHex($("colorB").value),
    colorC: parseHex($("colorC").value),
    colorD: parseHex($("colorD").value),
    colorE: parseHex($("colorE").value),
    colorF: parseHex($("colorF").value),
    colorG: parseHex($("colorG").value),
    colorH: parseHex($("colorH").value),
    text: readText("effectText"),
    textDir: $("textDir").value,
    textDepth: intFrom("textDepth", "3D depth", 1, 8),
    textScale: intFrom("textScale", "Text size", 1, 3),
    textSpacing: intFrom("textSpacing", "Letter spacing", 0, 3),
    textOffsetX: Number($("textOffsetX").value),
    textOffsetY: Number($("textOffsetY").value),
    pixelPattern: readPixelPattern(),
    customModel: custom3d.raw,
    customVertices: custom3d.vertices,
    customEdges: custom3d.edges,
    speed: Number($("speed").value) / 100,
    brightness: Number($("brightness").value)
  };
}

function generateFrames(config, maxFrames = Infinity) {
  const count = config.leds;
  const rate = config.fps;
  const frameTotal = Math.max(1, Math.min(rate * config.seconds, maxFrames));
  const frameBytes = frameTotal * count * 3;
  if (!Number.isSafeInteger(frameBytes) || frameBytes > MAX_PROGRAM_BYTES) {
    throw new Error(
      `Program too large (${formatBytes(Number.isSafeInteger(frameBytes) ? frameBytes : MAX_PROGRAM_BYTES)}). Reduce LEDs, FPS, or duration.`
    );
  }
  const output = new Uint8Array(frameBytes);
  const random = mulberry32(20261125);
  const a = config.colorA;
  const paletteColors = [
    a,
    config.colorB,
    config.colorC,
    config.colorD,
    config.colorE,
    config.colorF,
    config.colorG,
    config.colorH
  ];
  const level = config.brightness;

  for (let frame = 0; frame < frameTotal; frame++) {
    const t = (frame / rate) * config.speed;
    for (let i = 0; i < count; i++) {
      const point = mapIndex(i, config.layout, config.cols, config.rows);
      const x = config.layout === "LINE"
        ? (count <= 1 ? 0.5 : i / Math.max(1, count - 1))
        : (config.cols <= 1 ? 0.5 : point.col / Math.max(1, config.cols - 1));
      const y = config.layout === "LINE"
        ? 0.5
        : (config.rows <= 1 ? 0.5 : point.row / Math.max(1, config.rows - 1));
      let rgb;
      if (EXTRA_EFFECTS[config.effect]) {
        rgb = EXTRA_EFFECTS[config.effect]({
          i,
          x,
          y,
          t,
          frame,
          fps: rate,
          n: count,
          col: point.col,
          row: point.row,
          cols: config.layout === "LINE" ? count : config.cols,
          rows: config.layout === "LINE" ? 1 : config.rows,
          text: config.text,
          textDir: config.textDir,
          textDepth: config.textDepth,
          textScale: config.textScale,
          textSpacing: config.textSpacing,
          textOffsetX: config.textOffsetX,
          textOffsetY: config.textOffsetY,
          pixelPattern: config.pixelPattern,
          customModel: config.customModel,
          customVertices: config.customVertices,
          customEdges: config.customEdges,
          colors: paletteColors,
          random
        });
      } else {
        const wave = 0.5 + 0.5 * Math.sin(x * 6 + y * 2 - t * 4);
        rgb = palette(paletteColors, x + y * 0.3 - t * 0.15).map((part) => part * wave);
      }
      const offset = (frame * count + i) * 3;
      output[offset] = clampByte(rgb[0] * level / 255);
      output[offset + 1] = clampByte(rgb[1] * level / 255);
      output[offset + 2] = clampByte(rgb[2] * level / 255);
    }
  }
  return output;
}

function drawFrame(data) {
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#080a10";
  ctx.fillRect(0, 0, width, height);

  if (!data || currentLeds <= 0) {
    ctx.fillStyle = "#667385";
    ctx.font = "500 26px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Preview dabayein", width / 2, height / 2 + 9);
    return;
  }

  if (currentLayout === "LINE") {
    const shown = Math.min(currentLeds, 96);
    const padding = Math.max(18, width * 0.03);
    const step = (width - padding * 2) / shown;
    const radius = Math.max(3, Math.min(step * 0.36, height * 0.3));
    const centerY = height / 2;

    for (let i = 0; i < shown; i++) {
      const source = Math.floor((i * currentLeds) / shown);
      const offset = source * 3;
      const cx = padding + step * i + step / 2;
      paintLed(data[offset], data[offset + 1], data[offset + 2], cx, centerY, radius, true);
    }
    return;
  }

  const padX = Math.max(18, width * 0.05);
  const padY = Math.max(16, height * 0.09);
  const cellW = (width - padX * 2) / currentCols;
  const cellH = (height - padY * 2) / currentRows;
  const radius = Math.max(2, Math.min(cellW, cellH) * 0.34);
  const shown = Math.min(currentLeds, PREVIEW_LEDS);
  const withGlow = shown <= 400;

  for (let j = 0; j < shown; j++) {
    const i = Math.floor((j * currentLeds) / shown);
    const point = mapIndex(i, currentLayout, currentCols, currentRows);
    if (point.row >= currentRows || point.col >= currentCols) {
      continue;
    }
    const cx = padX + (point.col + 0.5) * cellW;
    const cy = padY + (point.row + 0.5) * cellH;
    const offset = i * 3;
    paintLed(data[offset], data[offset + 1], data[offset + 2], cx, cy, radius, withGlow);
  }
}

function paintLed(r, g, b, cx, cy, radius, glow) {
  if (glow) {
    ctx.beginPath();
    ctx.fillStyle = `rgba(${r},${g},${b},0.16)`;
    ctx.arc(cx, cy, radius * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

function stopPreview() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function clearPreview(message) {
  stopPreview();
  currentFrames = null;
  currentLeds = 0;
  currentFrameCount = 0;
  currentIndex = 0;
  $("frameInfo").textContent = "0 / 0";
  drawFrame(null);
  if (message) {
    $("status").textContent = message;
  }
}

function runPreviewFrames(frames, config, label) {
  stopPreview();
  currentFrames = frames;
  currentLeds = config.leds;
  currentLayout = config.layout;
  currentCols = config.cols;
  currentRows = config.rows;
  canvas.height = currentLayout === "LINE" ? 260 : 360;
  currentFrameCount = currentFrames.length / (currentLeds * 3);
  currentIndex = 0;
  function showFrame() {
    const start = currentIndex * currentLeds * 3;
    drawFrame(currentFrames.subarray(start, start + currentLeds * 3));
    $("frameInfo").textContent = `${currentIndex + 1} / ${currentFrameCount}`;
  }
  showFrame();
  $("previewInfo").textContent = label;
  $("status").textContent = "Preview is running with a short loop.";
  const interval = Math.max(16, Math.round(1000 / config.fps));
  timer = setInterval(() => {
    currentIndex = (currentIndex + 1) % Math.max(1, currentFrameCount);
    showFrame();
  }, interval);
}

function previewFrameLimit(config) {
  const bytesPerFrame = Math.max(3, config.leds * 3);
  return Math.max(1, Math.min(PREVIEW_FRAMES, Math.floor(PREVIEW_BYTES / bytesPerFrame)));
}

function startPreview() {
  try {
    const config = readConfig();
    const frames = generateFrames(config, previewFrameLimit(config));
    runPreviewFrames(
      frames,
      config,
      `${config.effect} • ${config.layout} • ${config.leds.toLocaleString()} LED • ${config.fps} FPS • short loop`
    );
  } catch (error) {
    clearPreview(error.message);
  }
}

function assertBinaryHeaderInt(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0x7fffffff) {
    throw new Error(`${label} is too large for .bin export (max ${0x7fffffff}). Use smaller values or export .json.`);
  }
}

function buildBinary(config, frames) {
  const nameBytes = new TextEncoder().encode(config.effect);
  const frameCount = frames.length / 3;
  for (const [label, value] of [
    ["LED count", config.leds],
    ["FPS", config.fps],
    ["Duration", config.seconds],
    ["Frame count", frameCount],
    ["Effect name length", nameBytes.length],
    ["Columns", config.cols],
    ["Rows", config.rows]
  ]) {
    assertBinaryHeaderInt(value, label);
  }
  const headerBytes = 5 + 2 + 5 * 4 + nameBytes.length + 3 * 4;
  const buffer = new ArrayBuffer(headerBytes + frames.length);
  const view = new DataView(buffer);
  let offset = 0;

  for (const char of "OJLED") {
    view.setUint8(offset++, char.charCodeAt(0));
  }
  view.setUint16(offset, 1, true);
  offset += 2;
  for (const value of [
    config.leds,
    config.fps,
    config.seconds,
    frameCount,
    nameBytes.length
  ]) {
    view.setInt32(offset, value, true);
    offset += 4;
  }
  new Uint8Array(buffer, offset, nameBytes.length).set(nameBytes);
  offset += nameBytes.length;
  for (const value of [
    LAYOUT_IDS[config.layout] || 0,
    config.cols,
    config.rows
  ]) {
    view.setInt32(offset, value, true);
    offset += 4;
  }
  new Uint8Array(buffer, offset, frames.length).set(frames);
  return buffer;
}

function toBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function buildJson(config, frames) {
  return JSON.stringify({
    format: "openled-1",
    effect: config.effect,
    layout: config.layout,
    cols: config.cols,
    rows: config.rows,
    leds: config.leds,
    fps: config.fps,
    seconds: config.seconds,
    frameCount: frames.length / 3,
    colorA: `#${config.colorA.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorB: `#${config.colorB.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorC: `#${config.colorC.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorD: `#${config.colorD.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorE: `#${config.colorE.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorF: `#${config.colorF.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorG: `#${config.colorG.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    colorH: `#${config.colorH.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
    ...(config.effect === "TEXT3D"
      ? {
          text: config.text,
          textDir: config.textDir,
          textDepth: config.textDepth,
          textScale: config.textScale,
          textSpacing: config.textSpacing,
          textOffsetX: config.textOffsetX,
          textOffsetY: config.textOffsetY
        }
      : {}),
    ...(config.effect === "PIXEL3D"
      ? {
          pixelPattern: config.pixelPattern,
          textDepth: config.textDepth
        }
      : {}),
    ...(config.effect === "CUSTOM3D"
      ? {
          customModel: config.customModel
        }
      : {}),
    frameOrder: "RGB",
    framesBase64: toBase64(frames)
  }, null, 2);
}

const sequence = [];
const MAX_SEQUENCE_CLIPS = 32;

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config));
}

function sequenceSeconds(clips) {
  return clips.reduce((total, clip) => total + clip.config.seconds, 0);
}

function colorHex(color) {
  return `#${color.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function sequenceBaseConfig(clips) {
  if (!clips.length) {
    throw new Error("Sequence is empty. Add at least one clip.");
  }
  const base = clips[0].config;
  for (const clip of clips) {
    const config = clip.config;
    if (
      config.leds !== base.leds ||
      config.layout !== base.layout ||
      config.cols !== base.cols ||
      config.rows !== base.rows ||
      config.fps !== base.fps
    ) {
      throw new Error("All clips must use the same LEDs, layout, columns, rows and FPS.");
    }
    if (config.effect === "CUSTOM3D" && (!Array.isArray(config.customEdges) || !config.customEdges.length)) {
      const raw = config.customModel || CUSTOM3D_DEFAULT;
      const parsed = parseCustom3dModel(raw);
      config.customModel = raw;
      config.customVertices = parsed.vertices;
      config.customEdges = parsed.edges;
    }
  }
  return { ...base, effect: "LEDSEQ3D", seconds: sequenceSeconds(clips) };
}

function buildSequenceFrames(clips, maxFrames = Infinity) {
  const base = sequenceBaseConfig(clips);
  let totalBytes = 0;
  for (const clip of clips) {
    totalBytes += clip.config.fps * clip.config.seconds * clip.config.leds * 3;
  }
  if (!Number.isFinite(maxFrames) && totalBytes > MAX_PROGRAM_BYTES) {
    throw new Error(
      `Program too large (${formatBytes(totalBytes)}). Shorten clips or reduce LEDs/FPS.`
    );
  }
  const perClip = Number.isFinite(maxFrames)
    ? Math.max(1, Math.floor(maxFrames / clips.length))
    : Infinity;
  const chunks = [];
  let length = 0;
  for (const clip of clips) {
    const frames = generateFrames(clip.config, perClip);
    chunks.push(frames);
    length += frames.length;
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const frames of chunks) {
    output.set(frames, offset);
    offset += frames.length;
  }
  return output;
}

function clipExportInfo(clip, startFrame) {
  const config = clip.config;
  return {
    effect: config.effect,
    seconds: config.seconds,
    fps: config.fps,
    speed: config.speed,
    brightness: config.brightness,
    startFrame,
    frameCount: config.fps * config.seconds,
    colorA: colorHex(config.colorA),
    colorB: colorHex(config.colorB),
    colorC: colorHex(config.colorC),
    colorD: colorHex(config.colorD),
    colorE: colorHex(config.colorE),
    colorF: colorHex(config.colorF),
    colorG: colorHex(config.colorG),
    colorH: colorHex(config.colorH),
    ...(config.effect === "TEXT3D"
      ? {
          text: config.text,
          textDir: config.textDir,
          textDepth: config.textDepth,
          textScale: config.textScale,
          textSpacing: config.textSpacing,
          textOffsetX: config.textOffsetX,
          textOffsetY: config.textOffsetY
        }
      : {}),
    ...(config.effect === "PIXEL3D"
      ? { pixelPattern: config.pixelPattern, textDepth: config.textDepth }
      : {}),
    ...(config.effect === "CUSTOM3D" ? { customModel: config.customModel } : {})
  };
}

function buildSequenceJson(clips, frames) {
  const base = sequenceBaseConfig(clips);
  const frameBytes = base.leds * 3;
  let startFrame = 0;
  const clipInfo = clips.map((clip) => {
    const info = clipExportInfo(clip, startFrame);
    startFrame += clip.config.fps * clip.config.seconds;
    return info;
  });
  return JSON.stringify({
    format: "openled-1",
    effect: "LEDSEQ3D",
    layout: base.layout,
    cols: base.cols,
    rows: base.rows,
    leds: base.leds,
    fps: base.fps,
    seconds: sequenceSeconds(clips),
    frameCount: frames.length / frameBytes,
    colorA: colorHex(base.colorA),
    colorB: colorHex(base.colorB),
    colorC: colorHex(base.colorC),
    colorD: colorHex(base.colorD),
    colorE: colorHex(base.colorE),
    colorF: colorHex(base.colorF),
    colorG: colorHex(base.colorG),
    colorH: colorHex(base.colorH),
    clips: clipInfo,
    frameOrder: "RGB",
    framesBase64: toBase64(frames)
  }, null, 2);
}

function appendEffectOptions(select) {
  const source = $("effect");
  const options = Array.from(source.options || source.children || []);
  for (const option of options) {
    const copy = document.createElement("option");
    copy.value = option.value;
    copy.textContent = option.textContent || option.text || "";
    select.appendChild(copy);
  }
}

function makeSequenceButton(label, title, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.title = title;
  button.addEventListener("click", handler);
  return button;
}

function updateSequenceInfo() {
  const total = sequenceSeconds(sequence);
  $("sequenceInfo").textContent = `${sequence.length} clip${sequence.length === 1 ? "" : "s"} • ${total} s. ${
    sequence.length ? "Clips play top to bottom in the export." : "Add the current effect to build a multi-effects program."
  }`;
}

function renderSequence() {
  const list = $("sequenceList");
  list.innerHTML = "";
  if (!sequence.length) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "No clips yet. Add the current effect to start a LedEdit-style timeline.";
    list.appendChild(note);
    updateSequenceInfo();
    return;
  }
  sequence.forEach((clip, index) => {
    const row = document.createElement("div");
    row.className = "sequence-row";
    const main = document.createElement("div");
    main.className = "sequence-row-main";

    const number = document.createElement("span");
    number.className = "sequence-index";
    number.textContent = `${index + 1}.`;

    const effect = document.createElement("select");
    appendEffectOptions(effect);
    effect.value = clip.config.effect;
    effect.addEventListener("change", () => setSequenceEffect(index, effect.value));

    const seconds = document.createElement("input");
    seconds.type = "number";
    seconds.min = "1";
    seconds.max = "120";
    seconds.step = "1";
    seconds.value = String(clip.config.seconds);
    seconds.addEventListener("change", () => {
      const value = Number(seconds.value);
      if (!Number.isSafeInteger(value) || value < 1 || value > 120) {
        seconds.value = String(clip.config.seconds);
        return;
      }
      clip.config.seconds = value;
      updateSequenceInfo();
    });

    main.appendChild(number);
    main.appendChild(effect);
    main.appendChild(seconds);

    const actions = document.createElement("div");
    actions.className = "sequence-actions";
    actions.appendChild(makeSequenceButton("Up", "Move clip up", () => moveSequenceClip(index, -1)));
    actions.appendChild(makeSequenceButton("Down", "Move clip down", () => moveSequenceClip(index, 1)));
    actions.appendChild(makeSequenceButton("Remove", "Remove clip", () => removeSequenceClip(index)));

    row.appendChild(main);
    row.appendChild(actions);
    list.appendChild(row);
  });
  updateSequenceInfo();
}

function addSequenceClip() {
  try {
    if (sequence.length >= MAX_SEQUENCE_CLIPS) {
      throw new Error(`Maximum ${MAX_SEQUENCE_CLIPS} clips.`);
    }
    const config = readConfig();
    if (!config.customModel && $("customModel").value) {
      config.customModel = $("customModel").value;
    }
    sequence.push({ config: cloneConfig(config) });
    renderSequence();
    $("status").textContent = `Clip ${sequence.length} added. Export now uses the full timeline.`;
  } catch (error) {
    $("status").textContent = error.message;
  }
}

function setSequenceEffect(index, effect) {
  const clip = sequence[index];
  if (!clip || clip.config.effect === effect) {
    return;
  }
  const previous = clip.config.effect;
  try {
    clip.config.effect = effect;
    if (effect === "CUSTOM3D" && (!Array.isArray(clip.config.customEdges) || !clip.config.customEdges.length)) {
      const raw = clip.config.customModel || $("customModel").value || CUSTOM3D_DEFAULT;
      const parsed = parseCustom3dModel(raw);
      clip.config.customModel = raw;
      clip.config.customVertices = parsed.vertices;
      clip.config.customEdges = parsed.edges;
    }
    renderSequence();
    $("status").textContent = `Clip ${index + 1} changed to ${effect}.`;
  } catch (error) {
    clip.config.effect = previous;
    $("status").textContent = error.message;
    renderSequence();
  }
}

function moveSequenceClip(index, delta) {
  const next = index + delta;
  if (next < 0 || next >= sequence.length) {
    return;
  }
  const [clip] = sequence.splice(index, 1);
  sequence.splice(next, 0, clip);
  renderSequence();
  $("status").textContent = `Clip moved to position ${next + 1}.`;
}

function removeSequenceClip(index) {
  sequence.splice(index, 1);
  renderSequence();
  $("status").textContent = "Clip removed.";
}

function clearSequence() {
  sequence.length = 0;
  renderSequence();
  $("status").textContent = "Timeline cleared. Export uses the current single effect again.";
}

function startSequencePreview() {
  try {
    const config = sequenceBaseConfig(sequence);
    const frames = buildSequenceFrames(sequence, previewFrameLimit(config));
    runPreviewFrames(
      frames,
      config,
      `SEQUENCE • ${sequence.length} clips • ${sequenceSeconds(sequence)} s • short loop`
    );
  } catch (error) {
    clearPreview(error.message);
  }
}

function download(name, data, mime) {
  const bytes = data instanceof ArrayBuffer
    ? new Uint8Array(data)
    : data instanceof Uint8Array
      ? data
      : new TextEncoder().encode(String(data));
  if (window.Android && typeof window.Android.saveFile === "function") {
    window.Android.saveFile(name, toBase64(bytes), mime);
    return;
  }
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function exportProgram(asBinary) {
  try {
    stopPreview();
    const usingSequence = sequence.length > 0;
    const config = usingSequence ? sequenceBaseConfig(sequence) : readConfig();
    const frames = usingSequence ? buildSequenceFrames(sequence) : generateFrames(config);
    const base = usingSequence
      ? `openled_sequence_${config.leds}led_${config.fps}fps_${sequence.length}clips`
      : `openled_${config.leds}led_${config.fps}fps_${config.effect.toLowerCase()}_${config.layout.toLowerCase()}`;
    if (asBinary) {
      download(`${base}.bin`, buildBinary(config, frames), "application/octet-stream");
    } else {
      const json = usingSequence ? buildSequenceJson(sequence, frames) : buildJson(config, frames);
      download(`${base}.json`, json, "application/json");
    }
    const mode = usingSequence ? `sequence (${sequence.length} clips)` : config.effect;
    $("status").textContent = `${asBinary ? ".bin" : ".json"} exported for ${mode}. Check Downloads.`;
  } catch (error) {
    $("status").textContent = error.message;
  }
}

$("speed").addEventListener("input", () => {
  $("speedOut").textContent = `${(Number($("speed").value) / 100).toFixed(2)}x`;
  scheduleDesignPreview();
});
$("speed").addEventListener("change", scheduleDesignPreview);

$("brightness").addEventListener("input", () => {
  $("brightnessOut").textContent = $("brightness").value;
  scheduleDesignPreview();
});
$("brightness").addEventListener("change", scheduleDesignPreview);

function updateLayoutFields() {
  const visible = $("layout").value !== "LINE";
  clearPreview();
  $("colsField").classList.toggle("hidden", !visible);
  $("rowsField").classList.toggle("hidden", !visible);
  canvas.height = visible ? 360 : 260;
  scheduleDesignPreview();
}

function updateEffectFields() {
  const effect = $("effect").value;
  const text = effect === "TEXT3D";
  const pixel = effect === "PIXEL3D";
  const custom3d = effect === "CUSTOM3D";
  const design3d = text || pixel;
  for (const id of [
    "textField",
    "textDirField",
    "textOffsetXField",
    "textOffsetYField",
    "textHint"
  ]) {
    $(id).classList.toggle("hidden", !text);
  }
  $("textDepthField").classList.toggle("hidden", !design3d);
  $("textScaleField").classList.toggle("hidden", !text);
  $("textSpacingField").classList.toggle("hidden", !text);
  $("pixelField").classList.toggle("hidden", !pixel);
  $("custom3dField").classList.toggle("hidden", !custom3d);
}

function renderPixelEditor() {
  const pattern = readPixelPattern();
  const cells = $("pixelEditor").children;
  if (!cells || cells.length !== PIXEL_W * PIXEL_H) {
    return;
  }
  for (let index = 0; index < cells.length; index++) {
    const on = pattern[index] === "1";
    cells[index].classList.toggle("on", on);
    cells[index].setAttribute("aria-pressed", on ? "true" : "false");
  }
}

function createPixelEditor() {
  const editor = $("pixelEditor");
  $("pixelPattern").value = readPixelPattern();
  let painting = false;
  let paintValue = 1;
  function paint(cell) {
    const index = Number(cell.dataset.index);
    const pattern = $("pixelPattern").value;
    const next = paintValue ? "1" : "0";
    if (pattern[index] === next) {
      return;
    }
    $("pixelPattern").value = pattern.slice(0, index) + next + pattern.slice(index + 1);
    renderPixelEditor();
    scheduleDesignPreview();
  }
  function paintFromEvent(event) {
    if (!painting || typeof document.elementFromPoint !== "function") {
      return;
    }
    event.preventDefault();
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const cell = target && typeof target.closest === "function" ? target.closest(".pixel-cell") : null;
    if (cell && editor.contains(cell)) {
      paint(cell);
    }
  }
  for (let y = 0; y < PIXEL_H; y++) {
    for (let x = 0; x < PIXEL_W; x++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "pixel-cell";
      cell.dataset.index = String(y * PIXEL_W + x);
      cell.setAttribute("role", "gridcell");
      cell.setAttribute("aria-label", `Pixel ${x + 1}, ${y + 1}`);
      cell.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        painting = true;
        paintValue = $("pixelPattern").value[Number(cell.dataset.index)] === "1" ? 0 : 1;
        if (cell.hasPointerCapture && cell.hasPointerCapture(event.pointerId)) {
          cell.releasePointerCapture(event.pointerId);
        }
        paint(cell);
      });
      cell.addEventListener("pointerenter", () => {
        if (painting) {
          paint(cell);
        }
      });
      editor.appendChild(cell);
    }
  }
  editor.addEventListener("pointermove", paintFromEvent);
  document.addEventListener("pointerup", () => {
    painting = false;
  });
  document.addEventListener("pointercancel", () => {
    painting = false;
  });
  renderPixelEditor();
}

$("pixelClear").addEventListener("click", () => {
  $("pixelPattern").value = "0".repeat(PIXEL_W * PIXEL_H);
  renderPixelEditor();
  scheduleDesignPreview();
});
$("pixelSample").addEventListener("click", () => {
  $("pixelPattern").value = DEFAULT_PIXEL_PATTERN;
  renderPixelEditor();
  scheduleDesignPreview();
});

const colorsToggle = $("colorsToggle");
const colorFields = $("colorFields");
function updateColorsToggle() {
  const hidden = colorFields.classList.contains("hidden");
  colorsToggle.textContent = hidden ? "Show colors" : "Hide colors";
  colorsToggle.setAttribute("aria-expanded", hidden ? "false" : "true");
}
colorsToggle.addEventListener("click", () => {
  colorFields.classList.toggle("hidden");
  updateColorsToggle();
});
updateColorsToggle();

const SWATCH_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const colorWheel = $("colorWheel");
function swatchInk(hex) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 150 ? "#07111c" : "#ffffff";
}
function syncColorSwatches() {
  SWATCH_LETTERS.forEach((letter, index) => {
    const value = $(`color${letter}`).value;
    colorWheel.style.setProperty(`--c${index}`, value);
    $(`swatch${letter}`).style.setProperty("--ink", swatchInk(value));
  });
}
function handleColorChange() {
  syncColorSwatches();
  scheduleDesignPreview();
}
for (const letter of SWATCH_LETTERS) {
  $(`color${letter}`).addEventListener("input", handleColorChange);
  $(`color${letter}`).addEventListener("change", handleColorChange);
}
syncColorSwatches();

function updateTelemetry() {
  const leds = Math.max(0, Number($("leds").value) || 0);
  const fps = Math.max(0, Number($("fps").value) || 0);
  const seconds = Math.max(0, Number($("seconds").value) || 0);
  const frames = fps * seconds;
  const bytes = frames * leds * 3;
  const select = $("effect");
  const effect = select.selectedOptions && select.selectedOptions.length
    ? select.selectedOptions[0].textContent
    : select.value;
  $("statEffect").textContent = effect;
  $("statLeds").textContent = leds.toLocaleString();
  $("statFrames").textContent = Number.isSafeInteger(frames) ? frames.toLocaleString() : "—";
  $("statMemory").textContent = Number.isSafeInteger(bytes) ? formatBytes(bytes) : "Too large";
}

function updateSizeInfo() {
  const leds = Math.max(0, Number($("leds").value) || 0);
  const fps = Math.max(0, Number($("fps").value) || 0);
  const seconds = Math.max(0, Number($("seconds").value) || 0);
  const bytes = fps * seconds * leds * 3;
  $("sizeInfo").textContent = Number.isSafeInteger(bytes)
    ? `Estimated program size: ${formatBytes(bytes)}. LEDs, columns and rows have no fixed limit; available browser memory applies.`
    : "Estimated program size: too large for this device.";
  updateTelemetry();
}

$("layout").addEventListener("change", updateLayoutFields);
$("effect").addEventListener("change", () => {
  updateEffectFields();
  updateTelemetry();
  scheduleDesignPreview();
});
for (const id of ["leds", "fps", "seconds"]) {
  $(id).addEventListener("input", updateSizeInfo);
  $(id).addEventListener("change", updateSizeInfo);
}
let designPreviewTimer = null;
function scheduleDesignPreview() {
  clearTimeout(designPreviewTimer);
  designPreviewTimer = setTimeout(startPreview, 400);
}
$("effectText").addEventListener("input", scheduleDesignPreview);
for (const id of [
  "textDir",
  "textDepth",
  "textScale",
  "textSpacing",
  "textOffsetX",
  "textOffsetY"
]) {
  $(id).addEventListener("input", scheduleDesignPreview);
  $(id).addEventListener("change", scheduleDesignPreview);
}

$("customModel").value = CUSTOM3D_DEFAULT;
$("customModel").addEventListener("input", scheduleDesignPreview);
$("custom3dReset").addEventListener("click", () => {
  $("customModel").value = CUSTOM3D_DEFAULT;
  $("status").textContent = "Diamond model loaded.";
  scheduleDesignPreview();
});
$("custom3dClear").addEventListener("click", () => {
  $("customModel").value = "";
  $("status").textContent = "Model cleared. Add v x y z and e a b lines.";
  scheduleDesignPreview();
});
document.querySelectorAll("[data-model]").forEach((button) => {
  button.addEventListener("click", () => {
    const model = CUSTOM3D_PRESETS[button.dataset.model];
    if (!model) {
      return;
    }
    $("customModel").value = model;
    $("status").textContent = `${button.textContent} model loaded.`;
    scheduleDesignPreview();
  });
});

$("sequenceAdd").addEventListener("click", addSequenceClip);
$("sequencePreview").addEventListener("click", startSequencePreview);
$("sequenceClear").addEventListener("click", clearSequence);

$("previewBtn").addEventListener("click", startPreview);
$("binBtn").addEventListener("click", () => exportProgram(true));
$("jsonBtn").addEventListener("click", () => exportProgram(false));

createPixelEditor();
renderSequence();
updateLayoutFields();
updateEffectFields();
updateSizeInfo();

if ("serviceWorker" in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) {
      return;
    }
    refreshing = true;
    window.location.reload();
  });
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
