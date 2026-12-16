import { ARMOR_TABLE, isMeleeUnit, isSiegeUnit, MELEE_RANGED_RESIST, popCost, rangedResist, shotArmorMul, UNIT_TYPES, type UnitType, type UnitTypeId } from '../sim/content/units';
import { ARMOR_PIERCE_SUPPRESSION, MOVING_ACCURACY } from '../sim/systems/combat';
import { CHARGE_DAMAGE } from '../sim/systems/melee';
import { preyCounterLines } from './matchups';

/** Üretim kartının üzerine gelince açılan bilgi: birim ne işe yarar, neye karşı güçlü / zayıf. */
interface UnitInfo {
  role: string;
  good: string;
  bad: string;
}

const INFO: Record<UnitTypeId, UnitInfo> = {
  okcu: {
    role: 'Ucuz, hareketli menzilli destek. Toksotes ile denk.',
    good: 'Kuşatma mürettebatı, sur ve mevziden atış; yürürken de atar',
    bad: 'Milis hücumu (hücuma kalkan piyade oktan kolay sinmez; uzaktan atmaya başlarsan bazen kırarsın), Skutatoi (ağır zırh oka dayanır), Arbaletli yakında (pavez okun yarısını tutar; uzakta menzil sınırında durursan denk), Hafif Top (yakında saçma, uzakta gülle yerinde duran hattı yarar); bayrağı yavaş alır',
  },
  tufekci: {
    role: 'Yaylım ateşli ağır piyade avcısı, siperli. Ceneviz Arbaletli ile denk; dururken siperinin arkasında oktan az etkilenir.',
    good: 'Kalkansız zırhlı hedefler (kurşun Yeniçeri zırhını deler), okçular yakında (siper okun yarısını tutar; uzaktan okçu menzil üstünlüğüyle denkleşir); göğüs göğüse de namlu dayayıp ateş eder',
    bad: 'Skutatoi (büyük kalkan kurşunu tutar), Milis hücumu (küçük kalkan ve dağınık koşu kurşunu azaltır; yakına gelirse namlu dayayarak durdurabilir), Mancınık (eğik atış siperi aşar); yürürken siper korumaz ve ateş edemez; bayrağı yavaş alır',
  },
  azap: {
    role: 'Ucuz, zırhsız hat piyadesi. Milis ile denk; sancak noktalarını hızlı alır.',
    good: 'Okçular (hücumdaki piyade oktan kolay sinmez; yakından ezer, uzaktan kayıpla yener), Arbaletli ve topçunun üstüne yürümek (civata zırhsıza az işler), bayrak almak ve tutmak',
    bad: 'Skutatoi (seçkin ağır piyade), Hafif Top saçması; durup ok altında beklerse morali çabuk bozulur',
  },
  yeniceri: {
    role: 'Ağır zırhlı seçkin piyade, kılıçta en usta. Ağır zırh oka da kılıca da dayanır.',
    good: 'Hafif piyade (Milis), okçular, Skutatoi (kılıçta daha usta, kalkanlı hattı yarar), hücum bonusuyla hattı yarmak; Hafif Top (saçmayı yiyip mürettebata ulaşır, ama ağır kayıpla)',
    bad: 'Pahalı; kalkansız olduğu için kurşun ve civata ağır zırhını deler (Arbaletli); bayrağı normal hızda alır',
  },
  sahi: {
    role: 'Ağır kuşatma topu. Sura büyük hasar, düşman topçusuna ağır gülle (Hafif Top ve Mancınık mürettebatına 5 kat). Piyadeyi az sindirir.',
    good: 'Surlar ve kapı, Mancınık ve uzaktaki Hafif Top (karşı batarya: menzili daha uzun, güllesi mürettebatı ezer); hedefe nişan alması 5 sn sürer',
    bad: 'Çok yavaş, 20 sn’de bir atar, yürüdükten sonra 5 sn kurulur, yakına atamaz; yaklaşan piyadeye karşı çaresiz, saçma menzilindeki Hafif Top mürettebatını biçer; bayrak alamaz',
  },
  sakaloz: {
    role: 'Osmanlı hafif sahra topu, Hafif Top’un dengi. Hareket ettikten sonra 2 saniyede kurulur. 34 m içinde geniş bir alanı, 50 m’ye kadar daha dar bir alanı etkiler. Ağır kuşatma birimlerine %15 ek hasar verir.',
    good: 'Milis hücumunu biçer; Toksotes’i gülleyle döver, Mancınık’ı alt eder; Skutatoi’yi uzaktan karşılarsa çoğu zaman durdurur',
    bad: 'Skutatoi yakına sokulursa (tek top durduramaz), Arbaletli ve Hafif Top ile denk; sura az işler, bayrak alamaz',
  },
  toksotes: {
    role: 'Ucuz menzilli destek. Okçu ile denk; sur üstünde ve mevzide en iyisidir.',
    good: 'Kuşatma mürettebatı, surdan savunma',
    bad: 'Azap hücumu (hücuma kalkan piyade oktan kolay sinmez; uzaktan atmaya başlarsan bazen kırarsın), Yeniçeri (ağır zırh oka dayanır), Tüfekçi (siper okun çoğunu tutar, kurşun kalkansız okçuyu deler); bayrağı yavaş alır',
  },
  arbaletli: {
    role: 'Yaylım ateşli ağır piyade avcısı, pavezli. Tüfekçi ile denk; dururken pavezinin arkasında oktan az etkilenir. Barut istemez.',
    good: 'Zırhlı hedefler (civata ağır zırhı deler), okçular yakında (pavez okun yarısını tutar; uzaktan okçu menzil üstünlüğüyle denkleşir)',
    bad: 'Azap hücumu (civata zırhsız piyadeyi delip geçer), Şahi ateşi; yürürken pavez korumaz ve ateş edemez; bayrağı yavaş alır',
  },
  milis: {
    role: 'Şehrin yerlisi, ucuz ve zırhsız hat piyadesi. Azap ile denk; sancak noktalarını hızlı alır.',
    good: 'Okçular (hücumdaki piyade oktan kolay sinmez; yakından ezer, uzaktan kayıpla yener), Tüfekçi ve topçunun üstüne yürümek (kurşun zırhsıza az işler), köprülere ilk varmak, bayrak almak',
    bad: 'Yeniçeri (seçkin ağır piyade); durup ok altında beklerse morali çabuk bozulur',
  },
  skutatos: {
    role: 'Ağır zırhlı seçkin piyade, büyük kalkanlı. Ağır zırh oka da kılıca da dayanır.',
    good: 'Hafif piyade (Azap), Tüfekçi (büyük kalkan kurşunu tutar), Hafif Top gibi açıkta kalan mürettebat, hattı ve kapıyı tutmak',
    bad: 'Pahalı ve yavaş; Yeniçeri (kılıçta daha usta, kalkan duvarını yarar); bayrağı normal hızda alır',
  },
  hafifTop: {
    role: 'Hareket ettikten sonra 2 saniyede kurulur. 34 m içinde geniş bir alanı, 50 m’ye kadar daha dar bir alanı etkiler. Ağır kuşatma birimlerine %15 ek hasar verir.',
    good: 'Azap hücumunu biçer; okçuyu ve uzaktaki tüfekçiyi gülleyle döver; hücumu durduramasa da Yeniçeri’yi ağır kayba uğratır',
    bad: 'Yeniçeri hücumu (tek top durduramaz), Şahi uzaktan (karşı batarya; saçma menziline girerse Hafif Top hafif üstün), Tüfekçi ile denk; sura az işler, bayrak alamaz',
  },
  manganon: {
    role: 'Eğik atışlı mancınık. Görüş hattı gerekmez; sur arkasından, sur önünde toplanan düşmanı döver. Açık arazi düellosu için değil.',
    good: 'Sur gerisinden toplu piyadeye alan hasarı ve moral baskısı. Sabit atıcılara %5 ek hasar. Açıkta hedef aldığı Şahi’ye karşı ek hasar',
    bad: 'Şahi (daha uzun menzil, ağır gülle), yaklaşan her piyade; sura hasarı düşük, yavaş, yakına atamaz; bayrak alamaz',
  },
};

const ARMOR: Record<string, string> = { hafif: 'hafif', orta: 'orta', agir: 'ağır' };
const PROJECTILE: Record<string, string> = { ok: 'ok', kursun: 'kurşun', civata: 'civata', gulle: 'gülle', tas: 'taş' };
const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const pct = (n: number) => `%${Math.round(n * 100)}`;
const sec = (ticks: number) => `${fmt(ticks / 20)} sn`;
const mul = (n: number) => `×${fmt(n)}`;

/** Ayrıntılı değerler: saldırı, alan saldırısı, savunma, hareket. Hepsi birim tanımından ve savaş sabitlerinden hesaplanır. */
function detailRows(u: UnitType): [string, string][] {
  const rows: [string, string][] = [];
  const melee = isMeleeUnit(u);
  if (isSiegeUnit(u)) {
    const g = u.siege;
    rows.push(['Menzil', `${g.minRange}–${u.range} m${g.indirect ? ' · eğik atış (görüş hattı gerekmez)' : ''}`]);
    rows.push(['Atış', `${sec(u.cooldown)}’de bir ${PROJECTILE[u.projectile]} · isabet ${pct(u.accuracy)}${g.firstShotTicks ? ` · sahaya çıkınca ilk atış ${sec(g.firstShotTicks)}` : ''}`]);
    const extra = [g.lightMul ? `hafif piyadeye ${mul(g.lightMul)}` : '', g.heavyMul ? `ağır piyadeye ${mul(g.heavyMul)}` : '', g.siegeMul ? `topçu mürettebatına ${mul(g.siegeMul)}` : '', g.staticMul ? `yerinde duran atıcıya ${mul(g.staticMul)}` : ''].filter(Boolean).join(' · ');
    rows.push(['Alan saldırısı', `${g.splashDamage} hasar, ${fmt(g.splashRadius)} m yarıçap · moral ${fmt(u.suppression)}${extra ? ' · ' + extra : ''}`]);
    rows.push(['Sura', `${g.wallDamage} hasar`]);
    if (g.setupTicks) rows.push(['Kurulma', `yürüdükten sonra ${sec(g.setupTicks)}`]);
  } else if (!melee) {
    const pierce = u.damageType === 'mermi' ? ` · ağır zırha ${mul(shotArmorMul('mermi', 'agir'))}, moral ${mul(ARMOR_PIERCE_SUPPRESSION)}` : '';
    rows.push(['Menzil', `${u.range} m · uzakta isabet ${pct(u.falloff ?? 0.4)}’e kadar düşer`]);
    rows.push(['Saldırı', `${u.damage} hasar (${PROJECTILE[u.projectile]}) · isabet ${pct(u.accuracy)} · ${sec(u.cooldown)}’de bir${u.salvo ? ' · yaylım' : ''}${pierce}`]);
    rows.push(['Yürürken', u.fireOnMove ? `atar (isabet ${mul(u.moveAccuracy ?? MOVING_ACCURACY)})` : 'atamaz']);
    rows.push(['Moral baskısı', `isabet başına ${fmt(u.suppression)}`]);
    rows.push(['Yakın dövüş', `${u.melee.damage} hasar · ${sec(u.melee.cooldown)}’de bir · beceri ${pct(u.melee.skill)}`]);
  } else {
    rows.push(['Saldırı', `yakın dövüş ${u.melee.damage} hasar · ${sec(u.melee.cooldown)}’de bir · beceri ${pct(u.melee.skill)}`]);
    rows.push(['Hücum', `koşarak çarpınca ilk darbe ${mul(CHARGE_DAMAGE)}`]);
  }
  // Savunma: her silahtan alınan hasar çarpanı (zırh × yakın dövüşçünün menzilli direnci × pavez)
  const ok = ARMOR_TABLE.delici[u.armor] * rangedResist(u, 'delici').damage;
  const shot = shotArmorMul('mermi', u.armor, melee) * rangedResist(u, 'mermi').damage;
  rows.push(['Savunma', `${u.size} asker × ${u.hp} can · ${ARMOR[u.armor]} zırh`]);
  if (popCost(u) !== u.size) rows.push(['Nüfus', `${popCost(u)} (top, araba ve cephane yer tutar)`]);
  rows.push(['Alınan hasar', `ok ${mul(ok)} · kurşun/civata ${mul(shot)} · gülle/saçma ${mul(ARMOR_TABLE.mermi[u.armor])} · kılıç ${mul(ARMOR_TABLE.kesici[u.armor])}`]);
  const shields: string[] = [];
  if (melee) shields.push(`oktan moral kaybı ${pct(1 - MELEE_RANGED_RESIST.suppression)} az`);
  if (u.pavise !== undefined) shields.push(`${u.shield ? 'pavez' : 'siper'}: dururken oktan ${pct(1 - u.pavise)} az hasar ve moral kaybı`);
  if (shields.length) rows.push(['Koruma', shields.join(' · ')]);
  const cap = u.capture ?? 1;
  rows.push(['Hareket', `hız ${mul(u.speed ?? 1)} · bayrak ${cap === 0 ? 'alamaz' : cap === 1 ? 'normal hızda alır' : `${mul(cap)} hızla alır`}`]);
  return rows;
}

/** Kartın bilgi kutusu (HTML). Sayılar birim tanımından gelir, böylece denge değişince metin eskimez. */
export function unitInfoHtml(id: UnitTypeId, u: UnitType = UNIT_TYPES[id], custom = false): string {
  const info = INFO[id];
  const duel = preyCounterLines(id);
  const rows = detailRows(u)
    .map(([k, v]) => `<div class="utip-r"><span>${k}</span><span>${v}</span></div>`)
    .join('');
  if (custom) return `<div class="utip-h"><b>${u.name}</b><span>${sec(u.buildTicks)}</span></div>
    <p>Özel denge · Yeni üretim</p><div class="utip-d">${rows}</div>
    <div class="utip-more">Ayrıntılar için <kbd>Shift</kbd> basılı tut</div>`;
  return `<div class="utip-h"><b>${u.name}</b><span>${Math.round(u.buildTicks / 20)} sn</span></div>
    <p>${info.role}</p>
    <div class="utip-d">${rows}</div>
    <div class="utip-g"><span>Avı:</span> ${duel.beats}</div>
    <div class="utip-b"><span>Antisi:</span> ${duel.losesTo}</div>
    <div class="utip-n"><span>Güçlü:</span> ${info.good}</div>
    <div class="utip-n"><span>Zayıf:</span> ${info.bad}</div>
    <div class="utip-more">Ayrıntılar için <kbd>Shift</kbd> basılı tut</div>`;
}
