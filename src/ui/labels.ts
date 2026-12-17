import { veteranRank } from '../sim/squad';
import * as THREE from 'three';
import { Faction } from '../sim/ecs/world';
import type { Simulation } from '../sim/simulation';
import type { UnitRenderer } from '../render/units';
import type { UnitTypeId } from '../sim/content/units';
import { isHouse, type PointKind } from '../sim/map';
import { POINT_INCOME } from '../sim/systems/economy';
import { ICONS, unitIcon } from './icons';

const STATE_TEXT = { normal: '', sarsilmis: 'Sarsılmış', bozgun: 'BOZGUN' } as const;

const RES_NAMES: Record<string, string> = { asker: 'Asker', akce: 'Akçe', barut: 'Barut' };

function pointResLabel(kind: PointKind): string {
  const inc = POINT_INCOME[kind];
  const parts: string[] = [];
  if (kind === 'zafer') parts.push(`<b>⚑ Zafer</b>`);
  for (const k of ['asker','akce','barut'] as const) {
    if (!inc[k]) continue;
    const label = kind === 'zafer' ? '' : RES_NAMES[k] + ' ';
    parts.push(`${ICONS[k]}<small>${label}+${String(inc[k]).replace('.',',')}/sn</small>`);
  }
  return parts.join(' ');
}

/** Her takımın üstünde ad, asker sayısı ve moral çubuğu (HTML etiketleri). */
export class SquadLabels {
  private els: HTMLDivElement[] = [];
  private v = new THREE.Vector3();

  private pointEls: HTMLDivElement[] = [];

  constructor(
    private root: HTMLElement,
    private sim: Simulation,
    private units: UnitRenderer,
    private camera: THREE.Camera,
  ) {
    for (const p of sim.map.points) {
      const el = document.createElement('div');
      el.className = `point-label ${p.kind}`;
      if (sim.map.id === 'halic' && p.kind !== 'zafer') el.classList.add('partial-income');
      const resLabel = pointResLabel(p.kind);
      el.innerHTML = `<div class="pname">${p.name}</div>${resLabel ? `<div class="pres">${resLabel}</div>` : ''}<div class="bar"><div class="fill"></div></div>`;
      root.appendChild(el);
      this.pointEls.push(el);
    }
  }

  showSupplyLinks(links: ReadonlyMap<number, number>, cuts: ReadonlyMap<number, number>) {
    for (const [id, el] of this.pointEls.entries()) {
      const count = links.get(id);
      const cut = cuts.get(id);
      el.classList.toggle('cut-target', !!cut && !count);
      if (count && cut) el.dataset.supply = `Bağla +${count} · Kes −${cut}`;
      else if (count) el.dataset.supply = `İkmali bağla · ${count} bölge`;
      else if (cut) el.dataset.supply = `İkmali kes · ${cut} bölge`;
      else delete el.dataset.supply;
    }
  }

  private ensure() {
    // Üretilen yeni takımlar için etiket
    while (this.els.length < this.sim.squads.length) {
      const s = this.sim.squads[this.els.length];
      const el = document.createElement('div');
      el.className = `squad-label ${s.faction === Faction.Osmanli ? 'osm' : 'biz'}`;
      el.innerHTML = `<div class="name">${unitIcon(s.type.id as UnitTypeId)}<span class="nm">${s.name} ·</span><span class="n"></span><span class="rank"></span></div><div class="bar"><div class="fill"></div></div><div class="state"></div>`;
      this.root.appendChild(el);
      this.els.push(el);
    }
  }

  private place(el: HTMLElement, x: number, y: number, z: number): boolean {
    this.v.set(x, y, z).project(this.camera);
    if (this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) {
      el.style.display = 'none';
      return false;
    }
    el.style.display = 'block';
    el.style.transform = `translate(${((this.v.x + 1) / 2) * window.innerWidth}px, ${((1 - this.v.y) / 2) * window.innerHeight}px) translate(-50%, -100%)`;
    return true;
  }

  private updatePoints() {
    const terr = this.sim.territory;
    for (const p of terr.points) {
      const el = this.pointEls[p.id];
      const st = terr.state[p.id];
      const tall = p.baseOf !== undefined ? 9 : p.kind === 'zafer' ? 7 : 5;
      if (!this.place(el, p.x, this.units.groundY(p.x, p.z) + tall + 0.6, p.z)) continue;
      const fill = el.querySelector('.fill') as HTMLDivElement;
      const capturing = p.baseOf === undefined && Math.abs(st.progress) > 0 && Math.abs(st.progress) < 100;
      (el.querySelector('.bar') as HTMLDivElement).style.visibility = capturing ? 'visible' : 'hidden';
      fill.style.width = `${Math.abs(st.progress)}%`;
      fill.style.background = st.progress >= 0 ? '#d14a3c' : '#9a6ad0';
      el.classList.toggle('contested', st.contested === 2);
      el.classList.toggle('secured', st.owner >= 0 && st.connected);
      el.classList.toggle('cut', st.owner >= 0 && !st.connected);
    }
  }

  update(selected: ReadonlySet<number>) {
    this.ensure();
    this.updatePoints();
    const w = this.sim.world;
    for (const s of this.sim.squads) {
      const el = this.els[s.id];
      const wreck = this.sim.tactics.wrecks.get(s.id);
      if (wreck && !wreck.taken && this.sim.tactics.lit(wreck.x, wreck.z)) {
        el.textContent = 'Terk edilmiş · ' + (wreck.progress ? wreck.progress * 5 + '%' : '+35 akçe · +10 barut');
        this.place(el, wreck.x, this.units.groundY(wreck.x, wreck.z) + 2, wreck.z);
        continue;
      }
      if (s.destroyed || !this.sim.tactics.visible(s)) {
        el.style.display = 'none';
        continue;
      }
      let x = 0;
      let y = 0;
      let z = 0;
      let n = 0;
      for (const e of s.members) {
        if (!w.alive[e]) continue;
        x += this.units.drawX[e];
        y = Math.max(y, this.units.drawY[e]);
        z += this.units.drawZ[e];
        n++;
      }
      if (!this.place(el, x / n, y + 2.6, z / n)) continue;
      el.classList.toggle('selected', selected.has(s.id));
      const rank = el.querySelector('.rank') as HTMLSpanElement;
      const stars = '★'.repeat(veteranRank(s));
      if (rank.textContent !== stars) rank.textContent = stars;
      const count = el.querySelector('.n') as HTMLSpanElement;
      if (count.textContent !== String(n)) count.textContent = String(n);
      const fill = el.querySelector('.fill') as HTMLDivElement;
      fill.style.width = `${s.morale.toFixed(0)}%`;
      fill.style.background = s.morale >= 40 ? '#7cc36a' : s.morale >= 10 ? '#e0b43c' : '#d9473a';
      const state = el.querySelector('.state') as HTMLDivElement;
      const crossed = !s.retreating && (s.crossfireUntil ?? -1) >= this.sim.tick;
      const warning = crossed && s.moraleState !== 'bozgun' ? 'Çapraz ateş' : '';
      const status = this.sim.tactics.hidden.has(s.id) ? 'Pusuda' :
        this.sim.siege.isSettingUp(s.id) ? 'Kuruluyor' :
        s.postPhase === 'held' && this.sim.siege.walls[s.post] && isHouse(this.sim.siege.walls[s.post].feature) ? 'Bina içinde' : '';
      state.textContent = [STATE_TEXT[s.moraleState], warning, status].filter(Boolean).join(' · ');
      state.classList.toggle('bozgun', s.moraleState === 'bozgun');
    }
  }
}
