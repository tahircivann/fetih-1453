import { VETERAN_XP } from '../sim/squad';
import { OPENING_SECONDS, VICTORY_START } from '../sim/systems/territory';
import { LAST_STAND_GAP, LAST_STAND_SECONDS, LAST_STAND_THRESHOLD, SCORE_STEP } from '../sim/systems/economy';

/** Kontroller listesi: oyun içi yardım paneli (F1) ve menüdeki Kontroller ekranı paylaşır. */
export const CONTROLS_HTML = `
  <div><b>Sancaklar</b> · Yeşil çadır asker, altın sandığı akçe, turuncu fıçı barut sağlar. Mavi simgeli zafer noktaları ayrıca asker ve akçe getirir.</div>
  <div><b>Dokunmatik</b> · Birliğe, ardından hedefe dokun. Soldaki birlik simgeleriyle seçime ekle veya çıkar. Haritayı sürükle, iki parmakla yakınlaştır.</div>
  <div><kbd>P</kbd> Duraklat · Çevrim içi savaş iki oyuncu da hazır olunca devam eder.</div>
  <div><kbd>Sol tık</kbd> / <kbd>sürükle</kbd> takım seç · <kbd>Shift</kbd> ekle · <kbd>çift tık</kbd> ekrandaki aynı türün hepsi</div>
  <div><kbd>Sağ tık</kbd> hareket · <kbd>sağ sürükle</kbd> bakış yönüyle hareket</div>
  <div><kbd>Sağ tık</kbd> düşmana: saldır · <span class="good">yeşil</span>/<span class="warn">sarı</span> kare: ağır/hafif örtü</div>
  <div>Piyadeyle eve sağ tıkla veya dokun. Bir takım içeriden korunaklı ateş edebilir. Hareket emriyle çık, topçu ateşiyle evi yık.</div>
  <div>Savaş sisi görüş dışındaki birlikleri gizler. Tepeler ve binalar görüşü uzatır. Ağaç kümesinde durup 3 saniye ateş etmeyen piyade 12 m’ye kadar gizlenir.</div>
  <div>Yandan saldırarak kalkanı aş. Arkadan vuruş %30 fazla moral kaybettirir. Topçuyu ateşten önce durdur ve ileride gözcü bulundur.</div>
  <div>Terk edilmiş silahın 6 m çevresini piyadeyle 5 saniye tutarak 35 akçe ve 10 barut kazan. İki taraf da alandaysa süre sıfırlanır.</div>
  <div>Top seçiliyken <kbd>Sağ tık</kbd> sura: suru döv (gedik açar)</div>
  <div>Piyade seçiliyken <kbd>Sağ tık</kbd> sura: dışarıdan merdiven dayar (yakın dövüş), içeriden mevziye çıkar</div>
  <div>Yakın dövüş piyadesiyle <kbd>Sağ tık</kbd> kapıya: kapıyı zorla · <kbd>K</kbd> tüm kapıları aç / kapat · üretim panelindeki <b>Kapılar</b> düğmeleri: tek kapı (kapının sahibi)</div>
  <div><kbd>H</kbd> dur · <kbd>R</kbd> geri çekil · <kbd>T</kbd> kayıp tamamla</div>
  <div><b>Gruplar</b> · Boş numaraya tıkla veya <kbd>Shift + 1–9</kbd> ile seçimi kaydet. <kbd>1–9</kbd> ile grubu seç, iki kez basarak kamerayı gruba götür.</div>
  <div>Grup düğmesine <kbd>Shift + tık</kbd> seçimi o gruba kaydeder. <kbd>Sağ tık</kbd> grubu siler. Sol listedeki takımları <kbd>Shift + tık</kbd> ile seçime ekle veya çıkar.</div>
  <div><kbd>WASD</kbd> / kenar kaydır · <kbd>Q</kbd><kbd>E</kbd> / orta tuş döndür · tekerlek zoom</div>
  <div><kbd>Z</kbd><kbd>X</kbd><kbd>C</kbd><kbd>V</kbd><kbd>B</kbd><kbd>N</kbd> birim üret · minimapa tıkla: kameraya git · seçim kartına çift tık: takıma git</div>
  <div><kbd>Esc</kbd> menü / duraklat · <kbd>İ</kbd> izleme modu · <kbd>F2</kbd> teknoloji · <kbd>F3</kbd> performans bilgisi · <kbd>F4</kbd> düello tablosu</div>
  <p class="muted">İki takım 2 saniye içinde en az 90° açıyla aynı hedefe ateş ederse çapraz ateş oluşturan atışlar %20 fazla moral kaybettirir. Yakın dövüş birimleri (Azap, Yeniçeri) koşarak çarparsa ilk darbe hücum bonusu alır. Göğüs göğüse dövüşen okçu ateş edemez. Ağır piyade (Yeniçeri, Skutatoi) oklara dayanıklıdır; zırhsız hafif piyadeye (Azap, Milis) ise ok sert işler ve morali bozar. Kurşun ve civata ağır zırhı deler ama zırhsız piyadeyi delip geçer. Tüfekçi ile Arbaletli dururken siperinin ardında oktan az etkilenir. Döngü: okçu → hafif piyade → tüfekçi → ağır piyade → hafif piyade ve okçu. Mesafe önemlidir: okçu hafif piyadeyi uzaktan yener ama yakalanırsa kaybeder; tablo yakın ve uzak başlangıcı ayrı gösterir. Her Osmanlı biriminin Bizans'ta denk bir karşılığı vardır; hangi birimin neyi yendiğini <kbd>F4</kbd> tablosunda ve üretim kartlarının bilgi kutusunda görebilirsin.</p>
  <p class="muted">Kaybedilen çatışmadan <kbd>R</kbd> ile geri çekil: takım üsse koşar, yolda yarı hasar alır ve morali düşmez; üste canı yenilenir. Geri çekilen takım üsse varana kadar emir dinlemez.</p>
  <p class="muted"><b>Takım tecrübesi</b> · Çatışmada saniyede 1, sancak ele geçirirken 8 tecrübe puanı (TP) kazanırsın. Geri çekilmek ve kayıpları tamamlamak rütbeyi korur.
  ★ ${VETERAN_XP[0]} TP ile moral %20 hızlı toparlanır. ★★ ${VETERAN_XP[1]} TP ile takviye bedeli kişi başı maliyetin %80’inden %68’ine iner. ★★★ ${VETERAN_XP[2]} TP ile çatışma kaynaklı moral kaybı %15 azalır.</p>
  <p class="muted">Sancak noktasında 15 sn durarak ele geçir; düşman noktasını nötrleştirmek daha hızlıdır. Azap ve Milis noktaları 1,5 kat hızlı alır, menzilliler yarı hızla; kuşatma silahları alamaz. Çemberde ne kadar çok asker varsa o kadar hızlı alınır. Ordugâha bağlı noktalar tam gelir sağlar ve seferberlik hesabına girer. Bağlantısı kesilen kaynak noktaları yalnız Haliç’te %25 gelir sağlar. İkmal kesilse de zafer sancakları puan kazandırmayı sürdürür. Küçük haritada altın halkayla işaretli sancağı alarak kesilen ikmali yeniden bağlayabilirsin. Turuncu kare, rakibin başka bölgelerine giden ikmali kesebileceğin noktayı gösterir.
  İlk ${OPENING_SECONDS} saniye puan kaybı olmaz. Ardından daha çok zafer sancağı tutan taraf rakibin ${VICTORY_START} puanlık sayacını eritir.
  </p><p class="muted">Seferberlik, daha az nokta tutan tarafa ek gelir ve üretim hızı verir. Her ${SCORE_STEP} puan geriye düştüğünde üretim %5 hızlanır (en fazla %10).
  <b>Son Direniş</b> maçta bir kez devreye girer. ${LAST_STAND_THRESHOLD} veya daha az puanın kaldığında rakibin en az ${LAST_STAND_GAP} puan öndeyse başlar. Merkezinin canı %50 veya altına düştüğünde rakibin merkezi en az 30 yüzde puan daha sağlamsa da tetiklenir. ${LAST_STAND_SECONDS} saniye boyunca gelir %20, üretim hızı %15 artar. Toplam seferberlik ve Son Direniş üretim bonusu %40 ile sınırlıdır.</p>
  <p class="muted">
  Düşman merkezini (üssündeki bina) yıkarak da oyunu kazanabilirsin — kuşatma silahları ve yakın dövüş birimleri merkeze hasar verir.</p>
`;
