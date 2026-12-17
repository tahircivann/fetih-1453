import { abilities, cost, category, leaders, type CommanderOrder } from '../sim/commanders';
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
function skillInfo(skills: (keyof typeof abilities)[], i: number) {
  const [name, effect, cooldown] = abilities[skills[i]];
  const branch = i === 6 ? 'İmza' : 'Dal ' + (1 + Math.floor(i / 2));
  const requirement = i % 2 ? '\nÖn koşul · ' + abilities[skills[i - 1]][0] : '';
  return `${name} · ${cost(skills[i], i)} KP\n${branch} · ${category(skills[i]) + (cooldown ? ' · Bekleme ' + cooldown + ' sn' : '')}\n${effect}${requirement}`;
}

function leaderInfo(l: (typeof leaders)[number][number]) {
  const branches = [0, 2, 4].map((i) =>
    l.skills
      .slice(i, i + 2)
      .map((key, j) => abilities[key][0] + ' (' + cost(key, i + j) + ' KP)')
      .join(' → '),
  );
  return [l.name + ' · ' + l.role, ...branches, '', skillInfo(l.skills, 6)].join('\n');
}

let tip: HTMLElement | undefined;
function enableHints() {
  if (tip) return;
  const box = document.createElement('div');
  tip = box;
  box.className = 'commander-hint';
  box.setAttribute('role', 'tooltip');
  box.setAttribute('popover', 'manual');
  document.body.append(box);
  const hide = () => {
    box.hidePopover?.();
    box.hidden = true;
  };
  hide();
  function show(e: Event) {
    const card = e.target instanceof Element && e.target.closest<HTMLElement>('[data-command-info]');
    if (!card || (e.type === 'focusin' && !card.matches(':focus-visible'))) return;
    box.textContent = card.dataset.commandInfo!;
    box.hidden = false;
    if (typeof box.showPopover === 'function' && !box.matches(':popover-open')) box.showPopover();
    const r = card.getBoundingClientRect();
    box.style.left =
      Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, r.left + (r.width - box.offsetWidth) / 2)) + 'px';
    box.style.top =
      Math.max(8, r.bottom + box.offsetHeight + 16 <= innerHeight ? r.bottom + 8 : r.top - box.offsetHeight - 8) + 'px';
  }
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'mouse') show(e);
  });
  document.addEventListener('focusin', show);
  for (const event of ['pointerout', 'focusout', 'pointerdown', 'scroll', 'close'])
    document.addEventListener(event, hide, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  window.addEventListener('resize', hide);
}

export function commanderField(f: number) {
  enableHints();
  return `<div class="field"><label>Komutan</label><span class="seg leaders">${leaders[f]
    .map(
      (l, i) =>
        `<button data-command-info="${leaderInfo(l)}" data-leader="${i}" data-side="${f}" class="${preferred(f) === i ? 'on' : ''}">${portrait(f, i)}${l.name}<small>${abilities[l.skills[6]][0]}</small></button>`,
    )
    .join('')}</span></div>`;
}

export function commanderPanel(sim: Simulation, faction: number, issue: (c: CommanderOrder) => void) {
  enableHints();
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
            : cost(key, i) + ' KP · Aç';
        return `<button data-command-info="${skillInfo(def.skills, i)}" data-slot="${i}" class="${owned ? 'owned' : ''}" ${(owned ? !cd || left > 0 : locked || cost(key, i) > c.points) ? 'disabled' : ''}><b>${i === 6 ? 'İmza · ' : ''}${name}</b><span>${category(key)} · ${desc}${cd ? ' · ' + cd + ' sn' : ''}</span><em>${c.active(key, sim.tick) ? 'Etkin · ' + Math.ceil((c.until.get(key)! - sim.tick) / 20) + ' sn' : state}</em></button>`;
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
