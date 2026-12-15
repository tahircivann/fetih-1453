type SafariDocument = Document & {
  webkitFullscreenElement?: Element;
  webkitExitFullscreen?: () => void;
};

export function fullscreenButton() {
  const doc = document as SafariDocument;
  const root = doc.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const button = doc.createElement('button');
  button.id = 'fullscreen';
  button.type = 'button';
  button.className = 'panel';
  const notice = doc.createElement('div');
  notice.id = 'fullscreen-note';
  notice.setAttribute('role', 'status');
  doc.body.append(notice);
  let timer = 0;
  const active = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  function sync() {
    const on = active();
    const label = on ? 'Tam ekrandan çık' : 'Tam ekran';
    button.title = label;
    button.setAttribute('aria-label', label);
    const corners = on ? 'M3 9h6V3 M15 3v6h6 M3 15h6v6 M15 21v-6h6'
      : 'M3 9V3h6 M15 3h6v6 M3 15v6h6 M15 21h6v-6';
    button.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="${corners}"/></svg><span>${label}</span>`;
    notice.textContent = '';
  }
  button.onclick = async () => {
    try {
      if (active()) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else doc.webkitExitFullscreen?.();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' });
      } else if (root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
      } else throw new Error();
    } catch {
      notice.textContent = /iPhone|iPad|iPod/.test(navigator.userAgent)
        ? 'Safari’de Paylaş → Ana Ekrana Ekle seçeneğini kullanıp oyunu simgesinden aç.'
        : 'Tam ekran açılamadı. Oyunu tarayıcıda doğrudan açıp tekrar dene.';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => notice.textContent = '', 6500);
    }
  };
  doc.addEventListener('fullscreenchange', sync);
  doc.addEventListener('webkitfullscreenchange', sync);
  sync();
  return button;
}
