import { isMeleeUnit, isSiegeUnit, MELEE_RANGED_RESIST, UNIT_TYPES, type UnitType, type UnitTypeId } from '../sim/content/units';

/** Üretim kartının üzerine gelince açılan bilgi: birim ne işe yarar, neye karşı güçlü / zayıf. */
interface UnitInfo {
  role: string;
  good: string;
  bad: string;
}

const INFO: Record<UnitTypeId, UnitInfo> = {
  okcu: {
    role: 'Ucuz, hareketli menzilli destek. Toksotes ile denk.',
    good: 'Diğer okçular, kuşatma mürettebatı; hücum eden piyadenin arkasından ilerleyerek ateş',
    bad: 'Yakın dövüşçüler (oklara dayanıklılar), Arbaletli (pavez oku tutar, civata kalkansız okçuyu deler), Hafif Top; bayrağı yavaş alır',
  },
  tufekci: {
    role: 'Yaylım ateşli ağır piyade avcısı, siperli. Ceneviz Arbaletli ile denk; dururken siperinin arkasında oktan az etkilenir.',
    good: 'Zırhlı hedefler (kurşun ağır zırhı deler), okçular (siper oku tutar, kurşun kalkansız okçuyu deler); göğüs göğüse de namlu dayayıp ateş eder',
    bad: 'Milis hücumu (kalkanlı hafif piyade), Hafif Top saçması; yürürken siper korumaz ve ateş edemez; bayrağı yavaş alır',
  },
  azap: {
    role: 'Ucuz hat piyadesi. Milis ile denk; sancak noktalarını hızlı alır, oklara dayanıklıdır.',
    good: 'Bayrak almak ve tutmak, okçuların üstüne yürümek, ilk hattı oluşturmak',
    bad: 'Yeniçeri ve Skutatos gibi seçkin piyade',
  },
  yeniceri: {
    role: 'Ağır zırhlı seçkin piyade. Skutatoi ile denk; ağır zırh oka da kılıca da dayanır.',
    good: 'Hafif piyade (Milis), Hafif Top mürettebatı, hücum bonusuyla hattı yarmak',
    bad: 'Pahalı; kurşun ve civata ağır zırhını deler (Arbaletli); bayrağı normal hızda alır',
  },
  sahi: {
    role: 'Ağır kuşatma topu. Sura büyük hasar, düşman topçusuna ağır gülle (Hafif Top ve Mancınık mürettebatına 3 kat). Piyadeyi az sindirir.',
    good: 'Surlar ve kapı, Hafif Top ve Mancınık (karşı batarya), yerinde duran kümeler',
    bad: 'Çok yavaş, 20 sn’de bir atar, yürüdükten sonra 5 sn kurulur, yakına atamaz; hücum eden piyade (Milis), bayrak alamaz',
  },
  toksotes: {
    role: 'Ucuz menzilli destek. Okçu ile denk; sur üstünde ve mevzide en iyisidir.',
    good: 'Kuşatma mürettebatı, diğer okçular, surdan savunma',
    bad: 'Yakın dövüşçüler (oklara dayanıklılar), Tüfekçi (siper oku tutar, kurşun kalkansız okçuyu deler); bayrağı yavaş alır',
  },
  arbaletli: {
    role: 'Yaylım ateşli ağır piyade avcısı, pavezli. Tüfekçi ile denk; dururken pavezinin arkasında oktan az etkilenir. Barut istemez.',
    good: 'Zırhlı hedefler (civata ağır zırhı deler), okçular (pavez oku tutar, civata kalkansız okçuyu deler)',
    bad: 'Azap hücumu, Hafif Top ve Şahi ateşi; yürürken pavez korumaz ve ateş edemez; bayrağı yavaş alır',
  },
  milis: {
    role: 'Şehrin yerlisi, ucuz hat piyadesi. Azap ile denk; sancak noktalarını hızlı alır, oklara dayanıklıdır.',
    good: 'Köprülere ilk varmak, bayrak almak ve geri almak, okçuların üstüne yürümek',
    bad: 'Yeniçeri ve Skutatos gibi seçkin piyade',
  },
  skutatos: {
    role: 'Ağır zırhlı seçkin piyade. Yeniçeri ile denk; ağır zırh oka da kılıca da dayanır.',
    good: 'Hafif piyade (Azap), Hafif Top gibi açıkta kalan mürettebat, hattı ve kapıyı tutmak',
    bad: 'Pahalı; kurşun ve civata ağır zırhını deler (Tüfekçi); bayrağı normal hızda alır',
  },
  hafifTop: {
    role: 'Saçma atan hafif top. Kısa menzilde geniş alana misket yayar; piyade hücumunu yaklaşırken kırar.',
    good: 'Azap hücumunu yaklaşırken kırar (saçma zırhsız piyadeyi biçer); toplu duran tüfekçi',
    bad: 'Yeniçeri (zırhı saçmaya dayanır), Şahi, okçu (menzili uzun, mürettebatı vurur); sura az işler, bayrak alamaz',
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
