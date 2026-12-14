import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import { MinimapRenderer } from './MinimapRenderer';

const WARMUP_FRAMES = 5;
const MEASURED_FRAMES = 30;

interface GraphicsSpy {
  clear: ReturnType<typeof import('vitest').vi.fn>;
  fillStyle: ReturnType<typeof import('vitest').vi.fn>;
  fillRect: ReturnType<typeof import('vitest').vi.fn>;
  fillCircle: ReturnType<typeof import('vitest').vi.fn>;
  lineStyle: ReturnType<typeof import('vitest').vi.fn>;
  strokeCircle: ReturnType<typeof import('vitest').vi.fn>;
  strokeRect: ReturnType<typeof import('vitest').vi.fn>;
}

function createGraphics(): { graphics: Phaser.GameObjects.Graphics; spy: GraphicsSpy } {
  const spy: GraphicsSpy = {
    clear: viFn(),
    fillStyle: viFn(),
    fillRect: viFn(),
    fillCircle: viFn(),
    lineStyle: viFn(),
    strokeCircle: viFn(),
    strokeRect: viFn(),
  };
  return { graphics: spy as unknown as Phaser.GameObjects.Graphics, spy };
}

function viFn() {
  return (..._args: unknown[]) => undefined;
}

function createMap(columns: number, rows: number): Phaser.Tilemaps.Tilemap {
  const layer = {
    data: Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => ({ index: 1 })),
    ),
  };
  return {
    width: columns,
    height: rows,
    getLayer: () => layer,
  } as unknown as Phaser.Tilemaps.Tilemap;
}

function createEntities(count: number) {
  const civilians = Array.from({ length: count }, (_, index) => ({
    state: 'following',
    position: { x: (index * 37) % 3000, y: (index * 53) % 2200 },
  }));
  const infected = Array.from({ length: count }, (_, index) => ({
    position: { x: (index * 47) % 3000, y: (index * 59) % 2200 },
  }));
  const officers = Array.from({ length: Math.min(3, count) }, (_, index) => ({
    id: index + 1,
    isIncapacitated: false,
    position: { x: 400 + index * 64, y: 400 },
  }));
  return { civilians, infected, officers };
}

function runScenario(columns: number, rows: number, entityCount: number) {
  const renderer = new MinimapRenderer();
  const map = createMap(columns, rows);
  const { graphics, spy } = createGraphics();
  const { graphics: staticGraphics, spy: staticSpy } = createGraphics();
  const entities = createEntities(entityCount);
  const camera = {
    scrollX: 0,
    scrollY: 0,
    width: 1280,
    height: 720,
    zoom: 1,
  } as Phaser.Cameras.Scene2D.Camera;
  const options = {
    map,
    staticGraphics,
    graphics,
    camera,
    worldWidth: columns * 32,
    worldHeight: rows * 32,
    bounds: { x: 0, y: 0, width: 226, height: 226 },
    civilians: entities.civilians,
    officers: entities.officers,
    infected: entities.infected,
    visibility: { civilians: true, officers: true, infected: true },
    selectedOfficerIds: new Set<number>(),
    safeZone: { x: 1600, y: 1200 },
  };

  const firstStart = performance.now();
  renderer.render(options as never);
  const firstRenderMs = performance.now() - firstStart;
  const staticTerrainDraws = staticSpy.fillRect.length;

  for (let frame = 0; frame < WARMUP_FRAMES; frame += 1) {
    renderer.render(options as never);
  }

  spy.fillCircle = viFn();
  const samples: number[] = [];
  for (let frame = 0; frame < MEASURED_FRAMES; frame += 1) {
    const start = performance.now();
    renderer.render(options as never);
    samples.push(performance.now() - start);
  }

  samples.sort((a, b) => a - b);
  const averageMs = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  const p95Ms = samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1)]!;
  const expectedDynamicMarkers = entityCount * 2 + entities.officers.length + 1;

  return {
    map: `${columns}x${rows}`,
    civilians: entityCount,
    infected: entityCount,
    officers: entities.officers.length,
    firstRenderMs,
    averageOverlayMs: averageMs,
    p95OverlayMs: p95Ms,
    staticTerrainDraws,
    expectedDynamicMarkers,
  };
}

describe('Minimap overlay scaling baseline (informational)', () => {
  it('records first terrain render and steady-state overlay cost across map/entity scales', () => {
    const results = [
      runScenario(120, 90, 12),
      runScenario(120, 90, 48),
      runScenario(120, 90, 96),
      runScenario(240, 180, 12),
      runScenario(240, 180, 48),
      runScenario(240, 180, 96),
      runScenario(400, 300, 12),
      runScenario(400, 300, 48),
      runScenario(400, 300, 96),
    ];

    console.info('[Minimap overlay scaling baseline]', JSON.stringify(results));
    expect(results).toHaveLength(9);
    expect(results.every((result) =>
      Number.isFinite(result.firstRenderMs) &&
      result.firstRenderMs > 0 &&
      Number.isFinite(result.averageOverlayMs) &&
      result.averageOverlayMs > 0 &&
      Number.isFinite(result.p95OverlayMs) &&
      result.p95OverlayMs > 0 &&
      result.staticTerrainDraws === Number(result.map.split('x')[0]) * Number(result.map.split('x')[1]) * 3,
    )).toBe(true);
  });
});
