/** The observer's hand in the world: puts things down, lights and douses them, picks them up and throws them. */
import * as THREE from 'three';
import type { Ctx, Tool } from './ctx';
import { MATTER, sow } from './things/matter';
import type { Thing } from './things/things';

const REACH = 900;

export class Hand {
  private readonly ray = new THREE.Raycaster();
  private current: Tool | null = null;
  /** Lifted, waiting to be thrown. */
  private lifted: Thing | null = null;

  constructor(private readonly ctx: Ctx, private readonly dom: HTMLElement) {}

  get tool(): Tool | null {
    return this.current;
  }

  set tool(t: Tool | null) {
    if (t !== 'grab') this.lifted = null;
    this.current = t;
  }

  /** Where the line of sight through a point of the screen meets the land. */
  private point(x: number, y: number): THREE.Vector3 | null {
    const box = this.dom.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), this.ctx.camera);
    const { origin, direction } = this.ray.ray;
    const p = new THREE.Vector3();
    const { sim } = this.ctx;
    // Step along it, further at a time the further away, then close in.
    let near = 0;
    for (let d = 1; d < REACH; d += 0.6 + d * 0.012) {
      p.copy(origin).addScaledVector(direction, d);
      if (p.y > sim.heightAt(p.x, p.z, p.y)) {
        near = d;
        continue;
      }
      let far = d;
      for (let i = 0; i < 10; i++) {
        const mid = (near + far) / 2;
        p.copy(origin).addScaledVector(direction, mid);
        if (p.y > sim.heightAt(p.x, p.z, p.y)) near = mid;
        else far = mid;
      }
      return p.setY(sim.heightAt(p.x, p.z, p.y));
    }
    return null;
  }

  use(x: number, y: number): void {
    const { ctx } = this;
    const { things } = ctx.sim;
    const tool = this.current;
    const at = tool && this.point(x, y);
    if (!at || !tool) return;
    if (tool === 'grab') {
      if (this.lifted && !this.lifted.gone && !this.lifted.holder) {
        this.lifted.owner = '';
        things.throw(this.lifted, at);
        this.lifted = null;
        ctx.sfx.play('deploy', at, 0.4);
        return;
      }
      this.lifted = things.at(at);
      if (this.lifted) {
        ctx.fx.ring(this.lifted.pos, 0x6fe2ff, 1, 0.5);
        ctx.sfx.play('pickup', at, 0.4);
      }
      return;
    }
    if (tool === 'fire') {
      const lit = things.ignite(at, 1.6);
      ctx.glow.emit({ pos: at.clone().setY(at.y + 0.3), count: 14, speed: 1.6, color: 0xffa040, color2: 0x8a1c04, size: 0.5, life: 0.6, intensity: 3, sprite: 'flame' });
      if (lit) ctx.sfx.play('fire', at, 0.4);
      return;
    }
    if (tool === 'water') {
      things.splash(at.setY(at.y + 0.4), 3.5);
      return;
    }
    // From a little above, so that it lands on whatever is there.
    const t = things.add(tool, at);
    sow(t);
    if (MATTER[tool].fixed) t.grown = 0.8;
    else things.drop(t, at.setY(at.y + 2.2));
    ctx.sfx.play('deploy', at, 0.35);
  }
}
