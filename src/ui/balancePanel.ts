import { fieldsFor, unitIds, validateBalance, type Balance, type Field, type Value } from '../sim/content/balance';
import { UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import { unitIcon } from './icons';
import './balance.css';

const LAST = 'fetih.lastBalance.v1';
export function balanceSummary(balance: Balance) {
  const n = Object.keys(balance).length;
  return n ? n + ' birim değişti' : 'Standart';
}

const labels: Record<string, string> = { true: 'Evet', false: 'Hayır', hafif: 'Hafif', orta: 'Orta', agir: 'Ağır' };
function display(f: Field, v: Value) {
  return f.ticks ? String(Number(v) / 20) : labels[String(v)] ?? String(v);
}

let current: BalancePanel | undefined;
export function closeBalance() { current?.close(); }
export function syncBalance(balance: Balance) { current?.sync(balance); }

export function openBalance(balance: Balance, live: boolean, apply?: (balance: Balance) => void) {
  closeBalance();
  current = new BalancePanel(balance, live, apply);
}

class BalancePanel {
  private dialog = document.createElement('dialog');
  private draft: Balance;
  private id: UnitTypeId = 'okcu';
  private page: 'form' | 'yaml' | 'diff' = 'form';
  private yaml?: typeof import('./balanceYaml');
  private last?: Balance;

  constructor(initial: Balance, private live: boolean, private apply?: (b: Balance) => void) {
    this.draft = structuredClone(initial);
    try {
      const saved = localStorage.getItem(LAST);
      if (saved) this.last = validateBalance(JSON.parse(saved));
    } catch { /* Tarayıcı depolaması isteğe bağlı. */ }
    const el = this.dialog;
    el.className = 'balance-dialog';
    el.setAttribute('aria-label', 'Birim dengesi');
    el.addEventListener('keydown', e => e.stopPropagation());
    el.addEventListener('cancel', e => { e.preventDefault(); this.close(); });
    el.addEventListener('click', e => {
      const b = (e.target as Element).closest('button');
      if (b) void this.action(b.dataset.act!, b.dataset.id);
    });
    el.addEventListener('input', e => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.key) this.edit(input);
    });
    el.addEventListener('change', e => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) void this.loadFile(file);
    });
    document.body.append(el);
    this.render();
    el.showModal();
  }

  close() {
    this.dialog.close();
    this.dialog.remove();
    current = undefined;
  }

  sync(balance: Balance) {
    if (this.apply) return;
    this.draft = structuredClone(balance);
    this.render();
  }

  private message(text: string) {
    this.dialog.querySelector('[role="alert"]')!.textContent = text;
  }

  private edit(input: HTMLInputElement) {
    if (!this.apply) return;
    const field = fieldsFor(this.id).find(f => f.key === input.dataset.key)!;
    const row = this.draft[this.id] ??= {};
    let v: Value = input.value;
    if (typeof field.base === 'boolean') v = v === 'true';
    if (typeof field.base === 'number') v = input.valueAsNumber;
    if (field.ticks) v = Math.round(Number(v) * 20);
    if (v === field.base) delete row[field.key];
    else row[field.key] = v;
    if (!Object.keys(row).length) delete this.draft[this.id];
    input.closest('label')!.classList.toggle('changed', v !== field.base);
    this.dialog.querySelector('[data-id="' + this.id + '"]')?.classList.toggle('changed', !!this.draft[this.id]);
    this.dialog.querySelector('.bal-count')!.textContent = balanceSummary(this.draft);
    this.message('');
  }

  private async loadFile(file: File) {
    if (!this.apply || !this.yaml) return;
    try {
      if (file.size > this.yaml.MAX_YAML) throw Error('Dosya en fazla 64 KB olabilir.');
      const text = await file.text();
      if (this.page !== 'yaml') return;
      this.draft = this.yaml.fromYaml(text);
      this.page = 'diff';
      this.render();
    } catch (e) { this.message((e as Error).message); }
  }

  private async action(action: string, id?: string) {
    if (action === 'close') return this.close();
    try {
      if (this.apply && action === 'reset') this.draft = {};
      else if (this.apply && action === 'last' && this.last) this.draft = structuredClone(this.last);
      else if (this.apply && action === 'reset-unit') delete this.draft[this.id];
      else {
        const bad = this.dialog.querySelector<HTMLInputElement>('input:invalid');
        if (bad) { bad.reportValidity(); return; }
        if (this.page === 'yaml' && this.yaml && this.apply)
          this.draft = this.yaml.fromYaml(this.dialog.querySelector('textarea')!.value);
        this.draft = validateBalance(this.draft);
      }
      if (action === 'save' && this.apply) {
        if (Object.keys(this.draft).length) {
          try { localStorage.setItem(LAST, JSON.stringify(this.draft)); } catch { /* YAML ile kaydedilebilir. */ }
        }
        this.apply(this.draft);
        this.close();
        return;
      }
      if (action === 'yaml' || action === 'download') {
        this.yaml ??= await import('./balanceYaml');
        if (action === 'download') {
          const a = document.createElement('a');
          a.download = 'fetih-1453-denge.yaml';
          a.href = URL.createObjectURL(new Blob([this.yaml.toYaml(this.draft)], { type: 'application/yaml' }));
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          return;
        }
      }
      if (action === 'unit') this.id = id as UnitTypeId;
      this.page = action === 'yaml' ? 'yaml' : action === 'diff' || action === 'last' ? 'diff' : 'form';
      this.render();
    } catch (e) { this.message((e as Error).message); }
  }

  private input(f: Field) {
    const v = this.draft[this.id]?.[f.key] ?? f.base;
    const attrs = `data-key="${f.key}" ${this.apply ? '' : 'disabled'}`;
    const field = typeof f.base === 'number'
      ? `<input type="number" required ${attrs} min="${display(f, f.min!)}" max="${display(f, f.max!)}" step="${f.ticks ? 0.05 : f.integer ? 1 : 'any'}" value="${display(f, v)}">`
      : `<select ${attrs}>${(typeof f.base === 'boolean' ? ['true','false'] : ['hafif','orta','agir'])
        .map(k => `<option value="${k}" ${k === String(v) ? 'selected' : ''}>${labels[k]}</option>`).join('')}</select>`;
    return `<label class="${v !== f.base ? 'changed' : ''}"><span>${f.label}<small>Standart ${display(f, f.base)}</small></span>${field}</label>`;
  }

  private form() {
    const fields = fieldsFor(this.id);
    return `<div class="bal-layout"><nav>${['Osmanlı','Bizans'].map((side, faction) =>
      `<h4>${side}</h4>` + unitIds.filter(id => UNIT_TYPES[id].faction === faction).map(id =>
        `<button data-act="unit" data-id="${id}" class="${this.draft[id] ? 'changed' : ''}" aria-pressed="${id === this.id}">${unitIcon(id)}${UNIT_TYPES[id].name}</button>`
      ).join('')).join('')}</nav>
      <section><div class="bal-row"><strong>${unitIcon(this.id)}${UNIT_TYPES[this.id].name}</strong>
      ${this.apply ? '<button data-act="reset-unit">Birimi sıfırla</button>' : ''}</div>
      ${[...new Set(fields.map(f => f.group))].map(group =>
        `<h4>${group}</h4><div class="bal-fields">${fields.filter(f => f.group === group).map(f => this.input(f)).join('')}</div>`
      ).join('')}</section></div>`;
  }

  private changes() {
    return `<section class="bal-diff">${unitIds.filter(id => this.draft[id]).map(id =>
      `<h4>${UNIT_TYPES[id].faction ? 'Bizans' : 'Osmanlı'} · ${UNIT_TYPES[id].name}</h4>` +
      fieldsFor(id).filter(f => Object.hasOwn(this.draft[id]!, f.key)).map(f =>
        `<div class="bal-row"><span>${f.label}</span><b>${display(f, f.base)} → ${display(f, this.draft[id]![f.key])}</b></div>`
      ).join('')).join('') || '<p>Standart birim değerleri kullanılıyor.</p>'}</section>`;
  }

  private render() {
    const tools = `<section class="bal-yaml"><div class="bal-row">20 tick = 1 sn · Eksik alanlar standart değere döner.
      ${this.apply ? '<label>Dosya aç <input type="file" accept=".yaml,.yml"></label>' : ''}</div>
      <textarea aria-label="YAML" spellcheck="false" ${this.apply ? '' : 'readonly'}></textarea></section>`;
    this.dialog.innerHTML = `<div class="menu bal-shell"><div class="panel">
      <header><div class="bal-row"><h3>Birim dengesi</h3><span class="bal-count">${balanceSummary(this.draft)}</span></div>
      <p>${this.live ? 'Maç devam ediyor. Değişiklikler yalnızca yeni üretim emirlerine uygulanır.' : 'Bu odada iki tarafın başlangıç ve üretim değerleri birlikte uygulanır.'}
      ${this.apply ? '' : 'Ayarları oda kurucusu düzenler.'}</p>
      <div class="bal-tabs">${[['form','Birimler'],['diff','Değişiklikler'],['yaml','YAML']].map(([page, label]) =>
        `<button data-act="${page}" aria-pressed="${this.page === page}">${label}</button>`).join('')}
        <button data-act="download">YAML indir</button></div></header>
      ${this.page === 'form' ? this.form() : this.page === 'diff' ? this.changes() : tools}
      <footer><div role="alert"></div><div class="bal-row">
      ${this.apply ? `<button data-act="reset">Tümünü sıfırla</button>${this.last ? '<button data-act="last">Son ayarları yükle</button>' : ''}` : ''}
      <button data-act="close">${this.apply ? 'Vazgeç' : 'Kapat'}</button>
      ${this.apply ? '<button class="primary" data-act="save">Uygula</button>' : ''}
      </div></footer></div></div>`;
    if (this.page === 'yaml') this.dialog.querySelector('textarea')!.value = this.yaml!.toYaml(this.draft);
  }
}
