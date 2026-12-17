import { abilities, costs, leaders, type CommanderOrder } from '../sim/commanders';
import type { Simulation } from '../sim/simulation';

const choices = [0, 0];
export function choose(f: number, index: number) {
  choices[f] = index;
  try {
    sessionStorage.setItem('leader' + f, String(index));
  } catch {}
}
function preferred(f: number) {
  try {
    const index = Number(sessionStorage.getItem('leader' + f));
    if (leaders[f][index]) return index;
  } catch {}
  return choices[f];
}
export function commanderField(f: number) {
  return `<div class="field"><label>Komutan</label><span class="seg leaders">${leaders[f]
    .map(
      (l, i) =>
        `<button data-leader="${i}" data-side="${f}" class="${preferred(f) === i ? 'on' : ''}">${portrait(f, i)}${l.name}<small>${abilities[l.skills[6]][0]}</small></button>`,
    )
    .join('')}</span></div>`;
}

export function commanderPanel(sim: Simulation, faction: number, issue: (c: CommanderOrder) => void) {
  const button = document.createElement('button');
  button.title = 'Komutan yetenekleri';
  const dialog = document.createElement('dialog');
  dialog.className = 'command-tree';
  document.body.append(dialog);
  const c = sim.commanders[faction];
  const leader = preferred(faction);
  const send = (slot: number) => issue({ kind: 'commander', faction, leader: c.leader < 0 ? leader : c.leader, slot });
  let previous = '';
  let lastAttempt = -100;
  const refresh = () => {
    if (c.leader < 0) return;
    const def = leaders[faction][c.leader];
    const label = '♛ ' + c.points + ' KP';
    if (button.textContent !== label) button.textContent = label;
    button.classList.toggle('on', c.points > 0);
    if (!dialog.open) return;
    const html = `<header>${portrait(faction, c.leader)}<div><small>${def.role}</small><strong>${def.name}</strong></div><button data-close>Kapat</button></header>
    <div class="cp-meter">${c.points} KP <progress max="${c.next || 1}" value="${c.next ? c.xp : 1}"></progress>
    ${c.next ? c.xp + ' / ' + c.next + ' XP' : '12 / 12 KP'}</div>
    <section>${def.skills
      .map((key, i) => {
        const [name, desc, cd] = abilities[key];
        const owned = c.unlocked.has(key);
        const left = Math.ceil(((c.ready.get(key) ?? 0) - sim.tick) / 20);
        const locked = i % 2 === 1 && !c.unlocked.has(def.skills[i - 1]);
        const state = owned
          ? !cd
            ? 'Etkin'
            : left > 0
              ? left + ' sn'
              : 'Kullan'
          : locked
            ? 'Önce ' + abilities[def.skills[i - 1]][0]
            : costs[i] + ' KP · Aç';
        return `<button data-slot="${i}" class="${owned ? 'owned' : ''}" ${(owned ? !cd || left > 0 : locked || costs[i] > c.points) ? 'disabled' : ''}><b>${i === 6 ? 'İmza · ' : ''}${name}</b><span>${desc}${cd ? ' · ' + cd + ' sn' : ''}</span><em>${i === 6 && c.activeUntil > sim.tick ? 'Etkin · ' + Math.ceil((c.activeUntil - sim.tick) / 20) + ' sn' : state}</em></button>`;
      })
      .join('')}</section>`;
    if (html !== previous) {
      dialog.innerHTML = html;
      previous = html;
    }
  };
  button.onclick = () => {
    dialog.showModal();
    refresh();
  };
  dialog.onclick = (e) => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    if (b.dataset.slot !== undefined) send(Number(b.dataset.slot));
    else dialog.close();
  };
  return {
    button,
    update(active: boolean) {
      button.hidden = !active || c.leader < 0;
      if (!active) {
        if (dialog.open) dialog.close();
        return;
      }
      if (c.leader < 0 && sim.tick - lastAttempt >= 40) {
        send(-1);
        lastAttempt = sim.tick;
      }
      refresh();
    },
  };
}

function portrait(side: number, index: number) {
  return `<span aria-hidden="true" class="leader-face" style="background-position:${index * 50}% ${side * 100}%"></span>`;
}
