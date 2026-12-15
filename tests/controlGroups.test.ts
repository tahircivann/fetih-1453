import { afterEach, describe, expect, it, vi } from 'vitest';
import { SelectionController } from '../src/input/selection';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

function setup() {
  const events = new EventTarget();
  vi.stubGlobal('window', events);
  const sim = new Simulation(createLykosValley(), new LocalCommandQueue(), { publish() {} });
  setupStandardMatch(sim);
  const onGroupFocus = vi.fn();
  const issue = vi.fn();
  const controls = new SelectionController(
    new EventTarget() as HTMLCanvasElement, {} as HTMLDivElement, {} as never, {} as never, sim, {} as never,
    { issue, onOrder() {}, onAttack() {}, onSelectionChanged() {}, onGroupFocus },
  );
  function key(code: string, modifiers: Partial<KeyboardEvent> = {}) {
    events.dispatchEvent(Object.assign(new Event('keydown'), { code, ...modifiers }));
  }
  controls.selectCard(0, false);
  controls.selectCard(1, true);
  return { controls, key, sim, onGroupFocus, issue };
}

afterEach(() => vi.unstubAllGlobals());

describe('Takım grupları', () => {
  it('Shift ile kartları ekler ve çıkarır, kayıtları seçimden bağımsız tutar', () => {
    const { controls, key, issue } = setup();
    key('Digit1', { shiftKey: true });
    controls.selectCard(0, true);
    controls.selectCard(2, true);
    key('Digit2', { ctrlKey: true });
    key('Escape');
    controls.hqSelected = true;
    key('Digit1');
    expect(controls.hqSelected).toBe(false);
    expect([...controls.selected]).toEqual([0, 1]);
    key('Digit2');
    expect([...controls.selected]).toEqual([1, 2]);
    expect(issue).not.toHaveBeenCalled();
  });

  it('boş seçimle grubu ezmez, güncelleme ve silme diğer grupları etkilemez', () => {
    const { controls, key } = setup();
    controls.useGroup(1, 'save');
    controls.useGroup(2, 'save');
    key('Escape');
    controls.useGroup(1, 'save');
    key('Digit1');
    expect([...controls.selected]).toEqual([0, 1]);
    controls.selectCard(2, false);
    controls.useGroup(1, 'save');
    controls.useGroup(2, 'clear');
    key('Digit2');
    expect([...controls.selected]).toEqual([2]);
    expect(controls.controlGroups.get(1)).toEqual(new Set([2]));
    expect(controls.controlGroups.has(2)).toBe(false);
  });

  it('rakibi kaydetmez, yok olan takımları ve boş kalan grupları temizler', () => {
    const { controls, sim, key } = setup();
    controls.selectCard(3, true);
    controls.useGroup(1, 'save');
    key('Escape');
    sim.squads[0].destroyed = true;
    controls.prune();
    key('Digit1');
    expect([...controls.selected]).toEqual([1]);
    sim.squads[1].destroyed = true;
    controls.prune();
    expect(controls.selected.size).toBe(0);
    expect(controls.controlGroups.size).toBe(0);
  });

  it('tuşu basılı tutunca değil, ikinci kez basınca kamerayı gruba götürür', () => {
    const { key, onGroupFocus } = setup();
    key('Digit9', { metaKey: true });
    key('Numpad9');
    key('Numpad9', { repeat: true });
    expect(onGroupFocus).not.toHaveBeenCalled();
    key('Numpad9');
    expect(onGroupFocus).toHaveBeenCalledWith([0, 1]);
  });
});
