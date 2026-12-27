/**
 * FixCut Studio v4.0 — Входна точка на приложението
 */

import { store } from './core/store.js';
import { Cad2DViewer } from './cad2d/cad2d.js';
import { Cad3DViewer } from './cad3d/cad3d.js';
import { StudioUI } from './ui/ui.js';

function bootstrap() {
  const canvas2d = document.getElementById('cad2d-canvas');
  const container3d = document.getElementById('cad3d-container');
  const hud2d = document.getElementById('hud-2d-status');

  const cad2d = new Cad2DViewer(canvas2d, store, (statusText) => {
    if (!hud2d) return;
    hud2d.textContent = statusText;
    hud2d.style.display = statusText ? 'block' : 'none';
    clearTimeout(window._hud2dTimer);
    window._hud2dTimer = setTimeout(() => { hud2d.style.display = 'none'; }, 1800);
  });

  const cad3d = new Cad3DViewer(container3d, store, (partInfo) => {
    if (!partInfo) return;
    ui.inspTab = 'part';
    store.mutate(st => {
      st.ui.selectedCabId = partInfo.cabId;
      st.ui.selectedPartKey = partInfo.partKey;
      st.ui.selectedFrontKey = partInfo.frontKey || null;
    }, { recordHistory: false });
  });

  const ui = new StudioUI(store, cad2d, cad3d);
  window.__fixcutApp = { store, cad2d, cad3d, ui };

  // Реактивна връзка със Store
  store.subscribe((_state, scope) => {
    ui.render(scope);
  });

  // Първоначално рендиране и позициониране на камерите
  ui.render('all');
  cad2d.fitToView();
  cad3d.setCameraPreset('iso', store.state);

  // Регистрация на Offline-First Service Worker (PWA)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then(reg => reg.update().catch(() => {})).catch(() => {});
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
