/** Kontroller listesi: oyun içi yardım paneli (F1) ve menüdeki Kontroller ekranı paylaşır. */
export const CONTROLS_HTML = `
  <div><kbd>Sol tık</kbd> / <kbd>sürükle</kbd> takım seç · <kbd>Shift</kbd> ekle · <kbd>çift tık</kbd> ekrandaki aynı türün hepsi</div>
  <div><kbd>Sağ tık</kbd> hareket · <kbd>sağ sürükle</kbd> bakış yönüyle hareket</div>
  <div><kbd>Sağ tık</kbd> düşmana: saldır · <span class="good">yeşil</span>/<span class="warn">sarı</span> kare: ağır/hafif örtü</div>
  <div>Top seçiliyken <kbd>Sağ tık</kbd> sura: suru döv (gedik açar)</div>
  <div>Piyade seçiliyken <kbd>Sağ tık</kbd> sura: dışarıdan merdiven dayar (yakın dövüş), içeriden mevziye çıkar</div>
  <div>Yakın dövüş piyadesiyle <kbd>Sağ tık</kbd> kapıya: kapıyı zorla · <kbd>K</kbd> kapıyı aç / kapat (kapının sahibi)</div>
  <div><kbd>H</kbd> dur · <kbd>R</kbd> geri çekil · <kbd>T</kbd> kayıp tamamla · <kbd>Ctrl+1–9</kbd> grup ata · <kbd>1–9</kbd> grup seç</div>
  <div><kbd>WASD</kbd> / kenar kaydır · <kbd>Q</kbd><kbd>E</kbd> / orta tuş döndür · tekerlek zoom</div>
  <div><kbd>Z</kbd><kbd>X</kbd><kbd>C</kbd><kbd>V</kbd><kbd>B</kbd><kbd>N</kbd> birim üret · minimapa tıkla: kameraya git · seçim kartına çift tık: takıma git</div>
  <div><kbd>Esc</kbd> menü / duraklat · <kbd>İ</kbd> izleme modu · <kbd>F3</kbd> performans bilgisi</div>
  <p class="muted">Yakın dövüş birimleri (Azap, Yeniçeri) koşarak çarparsa ilk darbe hücum bonusu alır. Göğüs göğüse dövüşen okçu ateş edemez. Yakın dövüş birimleri ok ve kurşuna dayanıklıdır (hasar ve moral kaybı azalır). Tüfekçi yakında, Arbaletli uzakta isabetlidir; Okçu yürürken, Toksotes dururken (daha uzun menzil) iyi atar.</p>
  <p class="muted">Kaybedilen çatışmadan <kbd>R</kbd> ile geri çekil: takım üsse koşar, yolda yarı hasar alır ve morali düşmez; üste canı yenilenir. Geri çekilen takım üsse varana kadar emir dinlemez.</p>
  <p class="muted">Sancak noktasında 15 sn durarak ele geçir; düşman noktasını nötrleştirmek daha hızlıdır. Azap noktaları 1,5 kat, şehrin yerlisi Milis 2 kat hızlı alır; kuşatma silahları alamaz. Noktalar ancak ordugâha bağlıysa gelir verir.
  Daha çok zafer noktası (altın tepeli direk) tutan taraf rakibin 250 puanlık sayacını eritir.
  Düşman merkezini (üssündeki bina) yıkarak da oyunu kazanabilirsin — kuşatma silahları ve yakın dövüş birimleri merkeze hasar verir.</p>
`;
