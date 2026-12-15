import { parseDocument, stringify } from 'yaml';
import { fieldsFor, unitIds, validateBalance, type Balance } from '../sim/content/balance';

export const MAX_YAML = 64 * 1024;

export function toYaml(balance: Balance): string {
  const values: Record<string, Record<string, unknown>> = {};
  for (const id of unitIds) {
    const row: Record<string, unknown> = {};
    for (const f of fieldsFor(id)) {
      const [group, sub] = f.key.split('.');
      const v = balance[id]?.[f.key] ?? f.base;
      if (sub) Object.assign(row[group] ??= {}, { [sub]: v });
      else row[group] = v;
    }
    values[id] = row;
  }
  return '# Fetih 1453 · Birim dengesi\n# Süreler tick cinsinden (20 tick = 1 sn). Eksik alanlar standart değere döner.\n' + stringify(values);
}

export function fromYaml(text: string): Balance {
  if (text.length > MAX_YAML) throw Error('YAML dosyası en fazla 64 KB olabilir.');
  const doc = parseDocument(text, { schema: 'core', prettyErrors: false, uniqueKeys: true });
  const issue = doc.errors[0] ?? doc.warnings[0];
  if (issue) throw Error('YAML biçimi hatalı · ' + issue.message);
  const data = doc.toJS({ maxAliasCount: 0 });
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length)
    throw Error('YAML içinde en az bir birim olmalı.');
  for (const row of Object.values(data)) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('Her birim için ayar listesi gerekli.');
    for (const [k, item] of Object.entries(row)) {
      if (k.includes('.')) throw Error('İç içe alanlar için girinti kullanın.');
      if (!['melee', 'cost', 'siege'].includes(k)) continue;
      if (!item || typeof item !== 'object' || Array.isArray(item) || !Object.keys(item).length)
        throw Error(k + ' altında ayar bulunamadı.');
      for (const [sub, value] of Object.entries(item)) Object.assign(row, { [k + '.' + sub]: value });
      Reflect.deleteProperty(row, k);
    }
  }
  return validateBalance(data);
}
