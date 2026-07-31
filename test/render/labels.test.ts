/**
 * V2 oracles (spec 43) — world→screen projection math + label collection
 * anchors. Camera math is verified against three.js's own Vector3.project.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { projectToScreen, collectLabels } from '../../src/render/labels';
import { Simulation } from '../../src/sim';

function makeCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 6000);
  cam.position.set(50, 30, 80);
  cam.lookAt(40, 0, 40);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

describe('projectToScreen', () => {
  it('matches THREE.Vector3.project for an in-view point', () => {
    const cam = makeCamera();
    const v = new THREE.Vector3(40, 0, 40).project(cam);
    const p = projectToScreen(cam, 40, 0, 40, 1600, 900);
    expect(p.visible).toBe(true);
    expect(p.sx).toBeCloseTo((v.x + 1) / 2 * 1600, 3);
    expect(p.sy).toBeCloseTo((1 - v.y) / 2 * 900, 3);
  });

  it('marks points behind the camera invisible', () => {
    const cam = makeCamera();
    // The camera looks toward -z-ish from (50,30,80); a point far behind it.
    const p = projectToScreen(cam, 60, 30, 200, 1600, 900);
    expect(p.visible).toBe(false);
  });

  it('applies the off-screen margin', () => {
    const cam = makeCamera();
    // Way off to the side — outside even the 80px margin.
    const v = new THREE.Vector3(-500, 0, 40).project(cam);
    const sx = (v.x + 1) / 2 * 1600;
    const p = projectToScreen(cam, -500, 0, 40, 1600, 900);
    expect(p.visible).toBe(sx >= -80 && sx <= 1680 && p.sy >= -80 && p.sy <= 980);
  });
});

describe('collectLabels', () => {
  it('emits town labels with population and world anchors', () => {
    const sim = new Simulation(0xC0FFEE, { mapSizeX: 128, mapSizeY: 128 });
    sim.generateWorld(undefined, 3, 0);
    const labels = collectLabels(sim.state);
    const towns = labels.filter((l) => l.kind === 'town');
    expect(towns.length).toBe(sim.state.townManager.towns.size);
    expect(towns.length).toBeGreaterThan(0);
    for (const t of towns) {
      expect(t.text).toMatch(/\(\d+\)$/); // "name (pop)"
      expect(t.key).toMatch(/^town:\d+$/);
      // Anchor inside the map, at tile centre.
      expect(t.x).toBeGreaterThan(0);
      expect(t.x).toBeLessThan(128);
      expect(t.z).toBeGreaterThan(0);
      expect(t.z).toBeLessThan(128);
    }
  });

  it('emits sign labels once placed and drops them when removed', () => {
    const sim = new Simulation(0xC0FFEE, { mapSizeX: 128, mapSizeY: 128 });
    const s = sim.state.signs.place(sim.state.map.tileXY(10, 10), 'hello world');
    let labels = collectLabels(sim.state);
    expect(labels.some((l) => l.key === `sign:${s.id}` && l.text === 'hello world')).toBe(true);
    sim.state.signs.remove(s.id);
    labels = collectLabels(sim.state);
    expect(labels.some((l) => l.key === `sign:${s.id}`)).toBe(false);
  });
});
