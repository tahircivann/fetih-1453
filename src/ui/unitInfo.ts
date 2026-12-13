import { isMeleeUnit, isSiegeUnit, MELEE_RANGED_RESIST, UNIT_TYPES, type UnitType, type UnitTypeId } from '../sim/content/units';

/** Üretim kartının üzerine gelince açılan bilgi: birim ne işe yarar, neye karşı güçlü / zayıf. */
interface UnitInfo {
  role: string;
  good: string;
  bad: string;
}

const INFO: Record<UnitTypeId, UnitInfo> = {
  okcu: {
    role: 'Ucuz, hareketli menzilli destek. Yürürken de isabetli atar.',
    good: 'Diğer okçu ve atıcılar, kuşatma mürettebatı; hücum eden piyadenin arkasından ilerleyerek ateş',
    bad: 'Yakın dövüşçüler (oklara dayanıklılar), Yeniçeri hücumu; bayrağı yavaş alır, tek başına tutamaz',
  },
  tufekci: {
    role: 'Yakın mesafe yaylım ateşi. Yakında çok isabetli, uzakta zayıf; yüksek moral baskısıyla takımları bozguna uğratır.',
    good: 'Yaklaşıp tek yaylımla moral kırmak, zırhlı hedefler (kurşun zırh deler)',
    bad: 'Uzaktan atış; yürürken ateş edemez, hücuma yakalanırsa dağılır; bayrağı yavaş alır',
  },
  azap: {
    role: 'Ucuz hat piyadesi. Sancak noktalarını hızlı alır, oklara dayanıklıdır.',
    good: 'Bayrak almak ve tutmak, okçuların üstüne yürümek, ilk hattı oluşturmak',
    bad: 'Yeniçeri ve Skutatos gibi seçkin piyade',
  },
  yeniceri: {
    role: 'Seçkin hücum piyadesi. En yüksek yakın dövüş hasarı, oklara dayanıklı.',
    good: 'Menzilli birimleri ve hafif piyadeyi hızla ezmek, hücum bonusuyla hattı yarmak',
    bad: 'Pahalı; Skutatos’un ağır zırhı ona direnir, bayrağı normal hızda alır',
  },
  sahi: {
    role: 'Kuşatma topu. Sura büyük hasar verip gedik açar; piyadeyi az sindirir. Yer değiştirince kurulması gerekir.',
    good: 'Surlar ve kapı, yerinde duran düşman kümeleri',
    bad: 'Çok yavaş, yürüdükten sonra 5 sn ateş edemez, yakına atamaz; Arbaletli pavezi gülleyi karşılar, bayrak alamaz',
  },
  toksotes: {
    role: 'Menzilli destek. Dururken uzun menzilden atar, sur üstünde ve mevzide en iyisidir.',
    good: 'Surdan ve tepeden savunma, yaklaşan düşmanı uzaktan yıpratmak',
    bad: 'Yürürken isabeti çok düşer; yakın dövüşçüler (oklara dayanıklılar); bayrağı yavaş alır',
  },
  arbaletli: {
    role: 'Uzak mesafe nişancı, pavezli. Dururken pavezinin arkasında oktan, kurşundan ve gülleden az etkilenir. Barut istemez.',
    good: 'Okçu, Tüfekçi ve Şahi ateşi altında mevzi tutmak, uzaktan yaylım, sur savunması',
    bad: 'Yürürken pavez korumaz ve ateş edemez; yakında Tüfekçi kadar isabetli değil; bayrağı yavaş alır',
  },
  milis: {
    role: 'Şehrin yerlisi, ucuz hat piyadesi. Sancak noktalarını hızlı alır, oklara dayanıklıdır.',
    good: 'Köprülere ilk varmak, bayrak almak ve geri almak, okçuların üstüne yürümek',
    bad: 'Yeniçeri ve Skutatos gibi seçkin piyade',
  },
  skutatos: {
    role: 'Ağır zırhlı savunma piyadesi. Ağır zırh oka da kılıca da dayanır.',
    good: 'Hattı ve kapıyı tutmak, Yeniçeri hücumunu karşılamak',
    bad: 'Pahalı, hasarı Yeniçeri’den düşük; bayrağı normal hızda alır',
  },
  hafifTop: {
    role: 'Saçma atan hafif top. Kısa menzilde geniş alana misket yayar; piyade hücumunu yaklaşırken kırar.',
    good: 'Yeniçeri ve Azap hücumu, sık duran piyade, kapı ve gedik savunması',
    bad: 'Sura az işler, menzili kısa; mürettebatı okçu ve tüfekçiye açık, bayrak alamaz',
  },
  manganon: {
    role: 'Eğik atışlı mancınık. Görüş hattı gerekmez; sur arkasından düşman kümelerini döver.',
    good: 'Sur önünde toplanan düşman, kuşatma topları, moral baskısı',
    bad: 'Sura hasarı düşük, yavaş, yakına atamaz; bayrak alamaz',
  },
};

const ARMOR: Record<string, string> = { hafif: 'hafif', orta: 'orta', agir: 'ağır' };
const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Kartın bilgi kutusu (HTML). Sayılar birim tanımından gelir, böylece denge değişince metin eskimez. */
export function unitInfoHtml(id: UnitTypeId): string {
  const u: UnitType = UNIT_TYPES[id];
  const info = INFO[id];
  const stats: string[] = [`${u.size} asker × ${u.hp} can`, `${ARMOR[u.armor]} zırh`];
  if (isSiegeUnit(u)) stats.push(`menzil ${u.siege.minRange}–${u.range} m`, `sura ${u.siege.wallDamage} hasar`);
  else if (!isMeleeUnit(u)) stats.push(`menzil ${u.range} m`, `${fmt(u.cooldown / 20)} sn’de bir atış${u.salvo ? ' (yaylım)' : ''}`);
  else stats.push(`yakın dövüş ${u.melee.damage} hasar`, `oktan %${Math.round((1 - MELEE_RANGED_RESIST.damage.delici) * 100)} az hasar`);
  const cap = u.capture ?? 1;
  if (cap !== 1) stats.push(cap === 0 ? 'bayrak alamaz' : cap === 0.5 ? 'bayrağı yarı hızla alır' : cap < 1 ? `bayrağı ${fmt(cap)} hızla alır` : `bayrağı ${fmt(cap)} kat hızlı alır`);
  if (u.pavise !== undefined) stats.push(`dururken %${Math.round((1 - u.pavise) * 100)} az menzilli hasar`);
  if (isSiegeUnit(u) && u.siege.setupTicks) stats.push(`kurulma ${fmt(u.siege.setupTicks / 20)} sn`);
  return `<div class="utip-h"><b>${u.name}</b><span>${Math.round(u.buildTicks / 20)} sn</span></div>
    <p>${info.role}</p>
    <div class="utip-s">${stats.join(' · ')}</div>
    <div class="utip-g"><span>Güçlü:</span> ${info.good}</div>
    <div class="utip-b"><span>Zayıf:</span> ${info.bad}</div>`;
}
