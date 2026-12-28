import { describe, expect, test } from 'vitest';
import { array, boxSelect, copies, distribute, mirror, parseOffset, rotate90, selectionBounds } from '../src/core/edit';
import { estimateEngineeringLoad } from '../src/core/engineering-estimates';

const rack = (id: string, x: number, y = 0) => ({ id, type: 'rack', code: id, x, y, w: 100, h: 20, rotated: false });
let n = 0;
const makeId = () => `n${n++}`;

describe('edición tipo CAD', () => {
  test('copiar asigna códigos libres y no toca el original', () => {
    const a = rack('R-01', 0), out = copies([a], [a], 10, 5, makeId);
    expect(out[0]).toMatchObject({ code: 'R-02', x: 10, y: 5 });
    expect(a.x).toBe(0);
  });
  test('la matriz respeta los huecos', () => {
    const a = rack('R-01', 0), out = array([a], [a], 2, 2, 10, 60, makeId);
    expect(out.map(i => [i.x, i.y])).toEqual([[110, 0], [0, 80], [110, 80]]);
    expect(new Set([a, ...out].map(i => i.code)).size).toBe(4);
  });
  test('girar dos veces conserva la huella y cuatro veces la posición', () => {
    const items = [rack('R-01', 0), rack('R-02', 200, 50)], before = structuredClone(items);
    rotate90(items);
    expect(selectionBounds(items)).toMatchObject({ w: 70, h: 300 });
    for (let i = 0; i < 3; i++) rotate90(items);
    expect(items).toEqual(before);
  });
  test('simetría y reparto', () => {
    const items = [rack('R-01', 0), rack('R-02', 110), rack('R-03', 400)];
    distribute(items, 'x');
    expect(items[1].x).toBe(200);
    mirror(items, 'x');
    expect(items.map(i => i.x)).toEqual([400, 200, 0]);
  });
  test('ventana exige contener; captura basta con tocar', () => {
    const items = [rack('R-01', 0)];
    expect(boxSelect(items, -5, -5, 50, 50)).toEqual([]);
    expect(boxSelect(items, 50, 50, -5, -5)).toEqual(['R-01']);
  });
  test('lee desplazamientos en mm', () => {
    expect(parseOffset('@1500,-200')).toEqual({ dx: 1500, dy: -200 });
    expect(parseOffset('hola')).toBeNull();
  });
  test('europalet de 1200 sobre fondo 1100 cabe con voladizo y lo declara', () => {
    const r = estimateEngineeringLoad({ systemId: 'convencional', lengthMm: 2700, depthMm: 1100, levels: 3, modules: 3, layout: 'simple', unitWidthMm: 800, unitDepthMm: 1200, loadPerUnitKg: 1000, clearanceMm: 75 });
    expect(r.requestedGoodsKgPerLevel).toBe(9000);
    expect(r.methodNote).toMatch(/voladizo/);
  });
});
