// Operaciones de edición tipo CAD sobre rectángulos en planta. Sin DOM; las unidades las decide quien llama.
export interface Box { id: string; type: string; code: string; x: number; y: number; w: number; h: number; rotated?: boolean; }

export function selectionBounds(items: Box[]) {
  if (!items.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...items.map(i => i.x)), y = Math.min(...items.map(i => i.y));
  return { x, y, w: Math.max(...items.map(i => i.x + i.w)) - x, h: Math.max(...items.map(i => i.y + i.h)) - y };
}

export const move = <T extends Box>(items: T[], dx: number, dy: number) => { for (const i of items) { i.x += dx; i.y += dy; } };

/** Siguiente código libre con el mismo prefijo (R-05, PA-02…). */
export function nextCode(code: string, used: Set<string>): string {
  const prefix = /^(.*?)-?\d*$/.exec(code)?.[1] || 'E';
  let n = 1, candidate = '';
  do candidate = `${prefix}-${String(n++).padStart(2, '0')}`; while (used.has(candidate));
  return candidate;
}

/** Copias independientes, desplazadas, con id y código nuevos. No modifica los originales. */
export function copies<T extends Box>(items: T[], all: Box[], dx: number, dy: number, makeId: () => string): T[] {
  const used = new Set(all.map(i => i.code));
  return items.map(item => {
    const code = nextCode(item.code, used);
    used.add(code);
    return { ...structuredClone(item), id: makeId(), code, x: item.x + dx, y: item.y + dy };
  });
}

/** Matriz de filas × columnas; las separaciones son huecos libres entre copias. */
export function array<T extends Box>(items: T[], all: Box[], rows: number, cols: number, gapX: number, gapY: number, makeId: () => string): T[] {
  const b = selectionBounds(items), out: T[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (r === 0 && c === 0) continue;
    out.push(...copies(items, [...all, ...out], c * (b.w + gapX), r * (b.h + gapY), makeId));
  }
  return out;
}

/** Giro de 90° del conjunto alrededor de su centro. */
export function rotate90<T extends Box>(items: T[]) {
  const b = selectionBounds(items), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  for (const i of items) {
    const ix = i.x + i.w / 2 - cx, iy = i.y + i.h / 2 - cy;
    [i.w, i.h] = [i.h, i.w];
    i.x = cx - iy - i.w / 2;
    i.y = cy + ix - i.h / 2;
    if (i.type === 'rack' || i.type === 'aisle') i.rotated = !i.rotated;
  }
}

/** Simetría de posiciones respecto al eje central del conjunto. */
export function mirror<T extends Box>(items: T[], axis: 'x' | 'y') {
  const b = selectionBounds(items);
  for (const i of items) {
    if (axis === 'x') i.x = 2 * b.x + b.w - i.x - i.w;
    else i.y = 2 * b.y + b.h - i.y - i.h;
  }
}

export function align<T extends Box>(items: T[], mode: 'left' | 'top') {
  const b = selectionBounds(items);
  for (const i of items) if (mode === 'left') i.x = b.x; else i.y = b.y;
}

/** Reparte los huecos por igual entre el primer y el último elemento. */
export function distribute<T extends Box>(items: T[], axis: 'x' | 'y') {
  if (items.length < 3) return;
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = [...items].sort((a, b) => a[axis] - b[axis]);
  const last = sorted[sorted.length - 1];
  const gap = (last[axis] + last[size] - sorted[0][axis] - sorted.reduce((s, i) => s + i[size], 0)) / (sorted.length - 1);
  let at = sorted[0][axis];
  for (const i of sorted) { i[axis] = at; at += i[size] + gap; }
}

/** Selección por recuadro: hacia la derecha exige contener (ventana); hacia la izquierda basta tocar (captura). */
export function boxSelect(items: Box[], x1: number, y1: number, x2: number, y2: number): string[] {
  const left = Math.min(x1, x2), right = Math.max(x1, x2), top = Math.min(y1, y2), bottom = Math.max(y1, y2);
  const crossing = x2 < x1;
  return items.filter(i => crossing
    ? i.x <= right && i.x + i.w >= left && i.y <= bottom && i.y + i.h >= top
    : i.x >= left && i.x + i.w <= right && i.y >= top && i.y + i.h <= bottom).map(i => i.id);
}

/** Interpreta "dx,dy" o "@dx;dy" en milímetros. */
export function parseOffset(text: string): { dx: number; dy: number } | null {
  const m = /^@?\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/.exec(text.trim());
  return m ? { dx: Number(m[1]), dy: Number(m[2]) } : null;
}
