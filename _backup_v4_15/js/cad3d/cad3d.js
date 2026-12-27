/**
 * FixCut Studio v4.0 — Интерактивно 3D студио в реално време (Three.js / WebGL, 100% офлайн)
 * Orbit/Pan/Zoom, камери, процедурни текстури с фладер, анимация „Отвори врати и чекмеджета“,
 * „Рентген / Wireframe“, клик-селекция на детайли и PNG заснемане за оферта.
 */

import * as THREE from '../../vendor/three.module.min.js';
import { buildCabinetParts, buildRoomArchitecturalParts, buildPartNumberMap } from '../core/geometry.js';
import { num, getActiveRoom, getRoomCabinets } from '../core/store.js';

const MM = 0.001; // 1 мм = 0.001 m в Three.js

export class Cad3DViewer {
  constructor(container, store, onSelectPart) {
    this.container = container;
    this.store = store;
    this.onSelectPart = onSelectPart || (() => {});

    this.textureCache = new Map();
    this.labelTexCache = new Map();
    this.animTargets = []; // { obj, type, basePos, pivot, dir, travel }
    this.explodeTargets = []; // { obj, cabId, offX, offY, offZ, stage }
    this.pickableMeshes = [];
    this.currentOpenPct = 0;
    this.targetOpenPct = 0;
    this.currentExplodePct = 0;
    this.targetExplodePct = 0;
    this.explodeScope = 'all';
    this.selectedCabId = null;
    this.assemblyPlay = null; // { startTime, duration }

    // Сферични координати на камерата (Orbit)
    this.target = new THREE.Vector3(1.2, 1.0, 0.3);
    this.spherical = { radius: 3.6, theta: 0.48, phi: 1.18 };
    this.pointerState = null;
    this.raycaster = new THREE.Raycaster();
    this.mouseNdc = new THREE.Vector2();

    this._initScene();
    this._bindControls();
    this._startLoop();
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1.5, 0.05, 60);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true // За PNG заснемане за офертата
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    // Студийно осветление
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.95);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    keyLight.position.set(3.5, 5.2, 4.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 16;
    const d = 4.0;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.45);
    fillLight.position.set(-4.0, 2.5, 2.0);
    this.scene.add(fillLight);

    this.roomGroup = new THREE.Group();
    this.furnitureGroup = new THREE.Group();
    this.scene.add(this.roomGroup);
    this.scene.add(this.furnitureGroup);

    this._lastW = 0;
    this._lastH = 0;
    this._ro = new ResizeObserver(() => {
      requestAnimationFrame(() => this._resize());
    });
    this._ro.observe(this.container);
    this._resize();
  }

  _resize() {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(160, Math.floor(rect.width));
    const h = Math.max(160, Math.floor(rect.height));
    if (w === this._lastW && h === this._lastH) return;
    this._lastW = w;
    this._lastH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _getWoodTexture(colorHex, secondaryHex, finish, grainDir = 'length') {
    if (finish !== 'wood' || grainDir === 'none') return null;
    const key = `${colorHex}_${secondaryHex}_${finish}_${grainDir}`;
    if (this.textureCache.has(key)) return this.textureCache.get(key);

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');

    ctx.fillStyle = colorHex || '#b88652';
    ctx.fillRect(0, 0, 256, 256);

    // Реалистичен процедурен фладер: по дължина (вертикално за врати/страници) или по ширина (хоризонтално)
    ctx.strokeStyle = secondaryHex || '#8d5d31';
    const isHorizontal = grainDir === 'width';
    for (let i = 0; i < 65; i++) {
      const pos = (i / 65) * 256 + (Math.sin(i * 1.7) * 3);
      ctx.globalAlpha = 0.09 + (i % 5) * 0.038;
      ctx.lineWidth = 0.8 + (i % 3) * 0.9;
      ctx.beginPath();
      if (isHorizontal) {
        ctx.moveTo(0, pos);
        for (let x = 0; x <= 256; x += 32) {
          ctx.lineTo(x, pos + Math.sin(x * 0.025 + i * 0.6) * 2.4);
        }
      } else {
        ctx.moveTo(pos, 0);
        for (let y = 0; y <= 256; y += 32) {
          ctx.lineTo(pos + Math.sin(y * 0.025 + i * 0.6) * 2.4, y);
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(key, tex);
    return tex;
  }

  _createMaterial(part, { xray, isSelected }) {
    if (xray) {
      return new THREE.MeshStandardMaterial({
        color: isSelected ? 0x38bdf8 : new THREE.Color(part.color || '#b88652'),
        transparent: true,
        opacity: isSelected ? 0.55 : 0.22,
        roughness: 0.4,
        metalness: 0.05,
        depthWrite: false
      });
    }

    if (part.finish === 'glass') {
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(part.color || '#7dd3fc'),
        transparent: true,
        opacity: 0.38,
        roughness: 0.08,
        metalness: 0.1,
        emissive: isSelected ? new THREE.Color(0x0284c7) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.35 : 0
      });
    }

    const tex = this._getWoodTexture(part.color, part.secondaryColor, part.finish, part.grainDir || 'length');
    return new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : new THREE.Color(part.color || '#b88652'),
      map: tex || null,
      roughness: part.finish === 'gloss' ? 0.14 : (part.finish === 'wood' ? 0.62 : 0.72),
      metalness: part.finish === 'gloss' ? 0.12 : 0.03,
      emissive: isSelected ? new THREE.Color(0xd97706) : new THREE.Color(0x000000),
      emissiveIntensity: isSelected ? 0.32 : 0
    });
  }

  _shortPartLabel(name) {
    let s = String(name || 'Детайл')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/Кухненски гръб.*$/i, 'Кухн. гръб')
      .replace(/Общ кухненски плот.*$/i, 'Общ плот')
      .replace(/Таван над чекмеджета.*/i, 'Таван чекм.')
      .replace(/Вертикален делител/i, 'Делител')
      .replace(/Чекмедже чело/i, 'Чело чекм.')
      .replace(/Чекмедже страница/i, 'Стр. чекм.')
      .replace(/Чекмедже предна\/задна/i, 'Пред/Зад чекм.')
      .replace(/Чекмедже дъно.*/i, 'Дъно чекм.')
      .replace(/Сгъваема вдигаща врата/i, 'Вдиг. врата')
      .replace(/Вдигаща врата/i, 'Вдиг. врата')
      .replace(/Плъзгаща врата/i, 'Плъзг. врата')
      .replace(/Горна царга.*/i, 'Царга')
      .replace(/Гръб HDF.*/i, 'Гръб HDF')
      .trim();
    if (s.length > 15) s = s.slice(0, 14) + '…';
    return s;
  }

  _createPartLabelSprite(partNo, partName) {
    const shortName = this._shortPartLabel(partName);
    const numTxt = `#${partNo}`;
    const cacheKey = `${numTxt}|${shortName}`;
    let tex = this.labelTexCache.get(cacheKey);
    if (!tex) {
      const cv = document.createElement('canvas');
      cv.width = 320;
      cv.height = 84;
      const ctx = cv.getContext('2d');

      // Заоблен тъмен етикет с контрастен златист бордер
      const r = 18;
      ctx.beginPath();
      ctx.moveTo(r + 4, 6);
      ctx.lineTo(316 - r, 6);
      ctx.quadraticCurveTo(316, 6, 316, 6 + r);
      ctx.lineTo(316, 78 - r);
      ctx.quadraticCurveTo(316, 78, 316 - r, 78);
      ctx.lineTo(r + 4, 78);
      ctx.quadraticCurveTo(4, 78, 4, 78 - r);
      ctx.lineTo(4, 6 + r);
      ctx.quadraticCurveTo(4, 6, r + 4, 6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(11, 17, 32, 0.92)';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#f59e0b';
      ctx.stroke();

      // Златисто квадратче за номера #N
      ctx.font = '900 32px "Segoe UI", Arial, sans-serif';
      const numW = Math.max(66, Math.ceil(ctx.measureText(numTxt).width) + 22);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(10, 12, numW, 60, 12) : ctx.fillRect(10, 12, numW, 60);
      ctx.fill();

      ctx.fillStyle = '#0b1120';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(numTxt, 10 + numW / 2, 43);

      // Кратко име на детайла
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 25px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(shortName, 10 + numW + 14, 43, 300 - (10 + numW + 14));

      tex = new THREE.CanvasTexture(cv);
      tex.needsUpdate = true;
      this.labelTexCache.set(cacheKey, tex);
    }

    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.22, 0.058, 1);
    sprite.renderOrder = 999;
    sprite.userData = { isPartLabel: true };
    return sprite;
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const ch = group.children[0];
      group.remove(ch);
      ch.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  rebuild(state) {
    const light = state.ui.theme === 'light';
    this.scene.background = new THREE.Color(light ? 0xeef2f6 : 0x0b1120);

    this._clearGroup(this.roomGroup);
    this._clearGroup(this.furnitureGroup);
    this.animTargets = [];
    this.explodeTargets = [];
    this.pickableMeshes = [];

    const activeRoom = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, activeRoom?.id);
    const roomW = Math.max(1200, num(activeRoom?.width, 3200)) * MM;
    const roomH = Math.max(1200, num(activeRoom?.height, 2600)) * MM;
    const roomD = Math.max(1600, num(activeRoom?.depth, 2600)) * MM;

    // Под (с мека решетка и приемник на сенки)
    const floorGeo = new THREE.PlaneGeometry(roomW + 1.6, roomD + 1.2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: light ? 0xdbe2ea : 0x131c2e,
      roughness: 0.88,
      metalness: 0.04
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(roomW / 2, -0.001, roomD / 2 - 0.2);
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    const grid = new THREE.GridHelper(Math.max(roomW, roomD) + 1.5, 24, light ? 0x94a3b8 : 0x334155, light ? 0xcbd5e1 : 0x1e293b);
    grid.position.set(roomW / 2, 0.001, roomD / 2 - 0.2);
    this.roomGroup.add(grid);

    // Задна стена
    const wallGeo = new THREE.PlaneGeometry(roomW, roomH);
    const wallMat = new THREE.MeshStandardMaterial({
      color: light ? 0xf8fafc : 0x182338,
      roughness: 0.92,
      side: THREE.DoubleSide
    });
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(roomW / 2, roomH / 2, -0.012);
    backWall.receiveShadow = true;
    this.roomGroup.add(backWall);

    // Препятствия в помещението (прозорци / врати / колони)
    (activeRoom?.obstacles || []).forEach(obs => {
      const ow = obs.width * MM;
      const oh = obs.height * MM;
      const od = Math.max(0.03, num(obs.depth, 120) * MM);
      const col = obs.type === 'window' ? 0x38bdf8 : (obs.type === 'column' ? 0xef4444 : 0xa855f7);
      const oMesh = new THREE.Mesh(
        new THREE.BoxGeometry(ow, oh, od),
        new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: obs.type === 'column' ? 0.55 : 0.22, roughness: 0.4 })
      );
      oMesh.position.set((obs.x + obs.width / 2) * MM, (obs.y + obs.height / 2) * MM, obs.type === 'column' ? od / 2 : 0.005);
      this.roomGroup.add(oMesh);
    });

    const xray = !!state.ui.xray;
    const showPartNumbers = !!state.ui.showPartNumbers3d;
    this.explodeScope = state.ui.explodeScope || 'all';
    this.selectedCabId = state.ui.selectedCabId || null;
    const partNoMap = buildPartNumberMap(state);
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.4 });
    const edgeColor = xray ? 0x38bdf8 : (light ? 0x334155 : 0x0f172a);

    // Изграждане на всеки шкаф и детайл в активната стая
    roomCabs.forEach(cab => {
      const cabGroup = new THREE.Group();
      const cabX = num(cab.x, 0) * MM;
      const cabY = (cab.type === 'wall' ? num(cab.mountY ?? cab.y, 1460) : num(cab.y, 0)) * MM;
      const cabZ = num(cab.z, 0) * MM;
      const rotDeg = ((num(cab.rotY, 0) % 360) + 360) % 360;
      const cabW_m = num(cab.width, 600) * MM;
      const cabD_m = num(cab.depth, 560) * MM;

      // Позициониране с поддръжка за завъртане 0° / 90° / 180° / 270° (Г-образни и П-образни кухни)
      if (rotDeg === 90) {
        cabGroup.position.set(cabX, cabY, cabZ + cabW_m);
        cabGroup.rotation.y = Math.PI / 2;
      } else if (rotDeg === 180) {
        cabGroup.position.set(cabX + cabW_m, cabY, cabZ + cabD_m);
        cabGroup.rotation.y = Math.PI;
      } else if (rotDeg === 270) {
        cabGroup.position.set(cabX + cabD_m, cabY, cabZ);
        cabGroup.rotation.y = -Math.PI / 2;
      } else {
        cabGroup.position.set(cabX, cabY, cabZ);
      }

      const parts = buildCabinetParts(cab, state);

      // Крачета (ако има legH)
      const legH = cab.type === 'wall' || cab.type === 'custom' ? 0 : num(cab.legH, 0);
      if (legH > 0) {
        const legGeo = new THREE.CylinderGeometry(0.016, 0.016, legH * MM, 10);
        const xs = cab.width > 850 ? [0.055, cab.width * MM / 2, cab.width * MM - 0.055] : [0.055, cab.width * MM - 0.055];
        const zs = [0.06, Math.max(0.12, cab.depth * MM - 0.075)];
        xs.forEach(lx => zs.forEach(lz => {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(lx, (legH * MM) / 2, lz);
          leg.castShadow = true;
          cabGroup.add(leg);
        }));
      }

      // Гардеробен лост (в избраното отделение и на избраната височина!)
      const divCnt = Math.max(0, Math.floor(num(cab.dividers, 0)));
      const compCnt = divCnt + 1;
      const innerWmm = Math.max(80, cab.width - 36);
      const compWmm = (innerWmm - divCnt * 18) / compCnt;

      if (cab.hasRail) {
        const railYmm = num(cab.railY, 0) > 0
          ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.railY)))
          : (legH + cab.height - 420);
        const railComps = cab.railComp === 'all'
          ? Array.from({ length: compCnt }, (_, i) => i)
          : [Math.min(compCnt - 1, Math.max(0, Math.floor(num(cab.railComp, 0))))];
        const railGeo = new THREE.CylinderGeometry(0.012, 0.012, Math.max(0.08, (compWmm - 10) * MM), 12);
        railComps.forEach(cIdx => {
          const cxMm = 18 + cIdx * (compWmm + 18) + compWmm / 2;
          const rail = new THREE.Mesh(railGeo, metalMat);
          rail.rotation.z = Math.PI / 2;
          rail.position.set(cxMm * MM, railYmm * MM, (cab.depth * 0.52) * MM);
          cabGroup.add(rail);
        });
      }

      // Метални закачалки / кукички за дрехи (в избрано отделение и на желаната височина!)
      const hookCount = Math.max(0, Math.floor(num(cab.hooks, 0)));
      if (hookCount > 0) {
        const hookYmm = num(cab.hooksY, 0) > 0
          ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.hooksY)))
          : (legH + Math.max(220, cab.height - 220));
        const hookZ = 0.032;
        const baseGeo = new THREE.BoxGeometry(0.022, 0.048, 0.008);
        const pegGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.042, 8);
        const tipGeo = new THREE.SphereGeometry(0.008, 8, 8);

        let spanStart = 18;
        let spanW = innerWmm;
        if (cab.hooksComp !== undefined && cab.hooksComp !== 'all' && cab.hooksComp !== '') {
          const hcIdx = Math.min(compCnt - 1, Math.max(0, Math.floor(num(cab.hooksComp, 0))));
          spanStart = 18 + hcIdx * (compWmm + 18);
          spanW = compWmm;
        }
        for (let i = 1; i <= hookCount; i++) {
          const hx = (spanStart + (spanW * i) / (hookCount + 1)) * MM;
          const hGrp = new THREE.Group();
          hGrp.position.set(hx, hookYmm * MM, hookZ);
          const bp = new THREE.Mesh(baseGeo, metalMat);
          const peg = new THREE.Mesh(pegGeo, metalMat);
          peg.rotation.x = Math.PI / 2.4;
          peg.position.set(0, 0.005, 0.02);
          const tip = new THREE.Mesh(tipGeo, metalMat);
          tip.position.set(0, 0.012, 0.04);
          hGrp.add(bp, peg, tip);
          cabGroup.add(hGrp);
        }
      }

      parts.forEach(p => {
        // Ако потребителят е натиснал „Скрий вратичките“ за този шкаф, крием ги само визуално в 3D
        if (cab.hideDoorsVisual && p.role === 'door') return;
        const isSel = state.ui.selectedPartKey === p.key;
        const mat = this._createMaterial(p, { xray, isSelected: isSel });
        const partNo = partNoMap.get(p.key) || 0;
        const shouldLabelCab = showPartNumbers && partNo > 0 && !p.visualOnly &&
          (this.explodeScope !== 'selected' || !this.selectedCabId || cab.id === this.selectedCabId);

        (p.boxes || []).forEach(b => {
          const w = Math.max(0.002, b.dx * MM);
          const h = Math.max(0.002, b.dy * MM);
          const d = Math.max(0.002, b.dz * MM);
          const geo = new THREE.BoxGeometry(w, h, d);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = !xray;
          mesh.receiveShadow = true;
          mesh.userData = {
            cabId: cab.id,
            partKey: p.key,
            partNo,
            partName: p.partName,
            cabName: p.cabName,
            finLen: p.finLen,
            finWid: p.finWid,
            thickness: p.thickness,
            edge: p.edge
          };

          // Фини кантови линии за кристален CAD вид
          const edgesGeo = new THREE.EdgesGeometry(geo);
          const edgesMat = new THREE.LineBasicMaterial({
            color: isSel ? 0xf59e0b : edgeColor,
            transparent: true,
            opacity: xray ? 0.85 : 0.35
          });
          mesh.add(new THREE.LineSegments(edgesGeo, edgesMat));
          this.pickableMeshes.push(mesh);

          // Етикет с 1:1 номерация (#N Име) върху плоскостта в 3D (при активен чекбокс)
          if (shouldLabelCab) {
            const spr = this._createPartLabelSprite(partNo, p.partName);
            spr.position.set(0, 0, d / 2 + 0.018);
            mesh.add(spr);
          }

          // Дръжка за врати и чела на чекмеджета
          if (p.role === 'door' || p.role === 'drawer_front') {
            const isDrawer = p.role === 'drawer_front';
            const animType = b.anim?.type || '';
            const isLiftDoor = animType.startsWith('door-lift');
            const isBiFoldTop = animType === 'door-lift-bifold-top';
            if (!isBiFoldTop) {
              const hGeo = (isDrawer || isLiftDoor)
                ? new THREE.BoxGeometry(Math.min(0.18, w * 0.36), 0.012, 0.022)
                : new THREE.BoxGeometry(0.012, Math.min(0.16, h * 0.32), 0.022);
              const handle = new THREE.Mesh(hGeo, metalMat);
              if (isDrawer) {
                handle.position.set(0, 0, d / 2 + 0.012);
              } else if (isLiftDoor) {
                handle.position.set(0, -h / 2 + 0.036, d / 2 + 0.012);
              } else {
                const hx = animType === 'door-right' ? -w / 2 + 0.032 : w / 2 - 0.032;
                const hy = cab.type === 'wall' ? -h / 2 + 0.14 : (h > 1.2 ? 0 : h / 2 - 0.14);
                handle.position.set(hx, hy, d / 2 + 0.012);
              }
              mesh.add(handle);
            }
          }

          // Анимационна група за отваряне на врати и чекмеджета + вектор за разглобяване/сглобяване
          const cx = (b.x + b.dx / 2) * MM;
          const cy = (b.y + b.dy / 2) * MM;
          const cz = (b.z + b.dz / 2) * MM;

          // Изчисляваме естествената ос на разглобяване (Exploded View — до 120 мм = 0.12 m от центъра по логиката на сглобката)
          let offX = 0, offY = 0, offZ = 0, stage = 2;
          if (p.role === 'bottom') { offY = -0.12; stage = 0; }
          else if (p.role === 'side') { offX = (b.x < cab.width / 2) ? -0.12 : 0.12; stage = 1; }
          else if (p.role === 'back') { offZ = -0.12; stage = 2; }
          else if (p.role === 'top' || p.role === 'stretcher') { offY = 0.12; stage = 2; }
          else if (p.role === 'divider') { offZ = 0.055; stage = 3; }
          else if (p.role === 'shelf') { offZ = 0.065; stage = 3; }
          else if (p.role === 'drawer_box') { offZ = 0.09; stage = 4; }
          else if (p.role === 'door' || p.role === 'drawer_front' || p.role === 'blind') { offZ = 0.12; stage = 5; }
          else if (p.role === 'plinth') { offZ = 0.085; offY = -0.05; stage = 6; }
          else if (p.role === 'worktop') { offY = 0.12; stage = 6; }
          else { offZ = 0.06; stage = 3; }

          const holder = new THREE.Group();
          cabGroup.add(holder);
          this.explodeTargets.push({ obj: holder, cabId: cab.id, offX, offY, offZ, stage });

          if (b.anim?.type === 'door-left' || b.anim?.type === 'door-right') {
            const pivot = new THREE.Group();
            const isLeft = b.anim.type === 'door-left';
            const pivotX = isLeft ? b.x * MM : (b.x + b.dx) * MM;
            pivot.position.set(pivotX, cy, cz);
            mesh.position.set(isLeft ? w / 2 : -w / 2, 0, 0);
            pivot.add(mesh);
            holder.add(pivot);
            this.animTargets.push({ obj: pivot, type: b.anim.type });
          } else if (b.anim?.type === 'door-lift') {
            const pivot = new THREE.Group();
            const pivotY = (b.y + b.dy) * MM;
            pivot.position.set(cx, pivotY, cz);
            mesh.position.set(0, -h / 2, 0);
            // Визуални газови амортисьори / повдигащи рамена от вътрешната страна на клапата
            const stayGeo = new THREE.CylinderGeometry(0.006, 0.006, Math.min(0.22, h * 0.55), 8);
            [-w / 2 + 0.035, w / 2 - 0.035].forEach(sxOff => {
              const stay = new THREE.Mesh(stayGeo, metalMat);
              stay.position.set(sxOff, -h * 0.28, -d / 2 - 0.012);
              stay.rotation.x = 0.25;
              pivot.add(stay);
            });
            pivot.add(mesh);
            holder.add(pivot);
            this.animTargets.push({ obj: pivot, type: 'door-lift' });
          } else if (b.anim?.type === 'door-lift-bifold-top') {
            const pivot = new THREE.Group();
            const pivotY = (b.y + b.dy) * MM;
            pivot.position.set(cx, pivotY, cz);
            mesh.position.set(0, -h / 2, 0);
            pivot.add(mesh);
            holder.add(pivot);
            this.animTargets.push({ obj: pivot, type: 'door-lift-bifold-top' });
          } else if (b.anim?.type === 'door-lift-bifold-bottom') {
            const pivot = new THREE.Group();
            const pivotY = (b.y + b.dy) * MM;
            pivot.position.set(cx, pivotY, cz);
            mesh.position.set(0, -h / 2, 0);
            pivot.add(mesh);
            holder.add(pivot);
            this.animTargets.push({
              obj: pivot,
              type: 'door-lift-bifold-bottom',
              upperTopY: b.anim.upperTopY * MM,
              L1: (b.anim.upperH + b.anim.gapIn) * MM,
              baseZ: cz
            });
          } else if (b.anim?.type === 'door-slide') {
            mesh.position.set(cx, cy, cz);
            holder.add(mesh);
            this.animTargets.push({ obj: mesh, type: 'door-slide', baseX: cx, dir: b.anim.dir || 1, travel: (b.anim.travel || 300) * MM });
          } else if (b.anim?.type === 'drawer') {
            mesh.position.set(cx, cy, cz);
            holder.add(mesh);
            this.animTargets.push({ obj: mesh, type: 'drawer', baseZ: cz, travel: (b.anim.travel || 320) * MM });
          } else {
            mesh.position.set(cx, cy, cz);
            holder.add(mesh);
          }
        });
      });

      this.furnitureGroup.add(cabGroup);
    });

    // Общ кухненски плот и Кухненски гръб (стенен панел) за активната стая
    const roomArchParts = buildRoomArchitecturalParts(activeRoom, state);
    roomArchParts.forEach(p => {
      const isSel = state.ui.selectedPartKey === p.key;
      const mat = this._createMaterial(p, { xray, isSelected: isSel });
      const partNo = partNoMap.get(p.key) || 0;
      (p.boxes || []).forEach(b => {
        const w = Math.max(0.004, b.dx * MM);
        const h = Math.max(0.004, b.dy * MM);
        const d = Math.max(0.004, b.dz * MM);
        const geo = new THREE.BoxGeometry(w, h, d);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = !xray;
        mesh.receiveShadow = true;
        mesh.position.set((b.x + b.dx / 2) * MM, (b.y + b.dy / 2) * MM, (b.z + b.dz / 2) * MM);
        mesh.userData = {
          cabId: '',
          partKey: p.key,
          partNo,
          partName: p.partName,
          cabName: p.cabName,
          finLen: p.finLen,
          finWid: p.finWid,
          thickness: p.thickness,
          edge: p.edge
        };
        const edgesGeo = new THREE.EdgesGeometry(geo);
        const edgesMat = new THREE.LineBasicMaterial({
          color: isSel ? 0xf59e0b : edgeColor,
          transparent: true,
          opacity: xray ? 0.85 : 0.32
        });
        mesh.add(new THREE.LineSegments(edgesGeo, edgesMat));
        if (showPartNumbers && partNo > 0 && this.explodeScope !== 'selected') {
          const spr = this._createPartLabelSprite(partNo, p.partName);
          spr.position.set(0, p.role === 'worktop' ? h / 2 + 0.04 : 0, d / 2 + 0.02);
          mesh.add(spr);
        }
        this.pickableMeshes.push(mesh);
        const archHolder = new THREE.Group();
        archHolder.add(mesh);
        this.furnitureGroup.add(archHolder);
        this.explodeTargets.push({
          obj: archHolder,
          cabId: '__room__',
          offX: 0,
          offY: p.role === 'worktop' ? 0.12 : 0,
          offZ: p.role === 'backsplash' ? -0.10 : 0,
          stage: 6
        });
      });
    });

    this.targetOpenPct = num(state.ui.openDoorsPct, 0);
    this.targetExplodePct = num(state.ui.explodePct, 0);
    this._applyDoorAnimation(this.currentOpenPct);
    this._applyExplodeAnimation(this.currentExplodePct, false);
  }

  setOpenDoorsPct(pct) {
    this.targetOpenPct = Math.max(0, Math.min(100, num(pct, 0)));
  }

  setExplodePct(pct, scope = null, selectedCabId = null) {
    this.assemblyPlay = null;
    this.targetExplodePct = Math.max(0, Math.min(100, num(pct, 0)));
    if (scope) this.explodeScope = scope;
    if (selectedCabId !== null) this.selectedCabId = selectedCabId;
  }

  setExplodeScope(scope, selectedCabId = null) {
    this.explodeScope = scope || 'all';
    if (selectedCabId !== null) this.selectedCabId = selectedCabId;
    this._applyExplodeAnimation(this.currentExplodePct, false);
  }

  playAssemblyAnimation(onStepProgress) {
    this.assemblyPlay = {
      startTime: performance.now(),
      duration: 4600,
      onStepProgress: onStepProgress || (() => {})
    };
  }

  _applyExplodeAnimation(pct, staged = false) {
    const k = Math.max(0, Math.min(1, pct / 100));
    const onlySel = this.explodeScope === 'selected' && !!this.selectedCabId;
    for (const t of this.explodeTargets) {
      if (onlySel && t.cabId !== this.selectedCabId) {
        t.obj.position.set(0, 0, 0);
        continue;
      }
      let factor = k;
      if (staged) {
        // Поетапно сглобяване (от етап 0 -> етап 6): по-късните етапи се прибират последни
        const stageStart = (t.stage / 7) * 0.72;
        const stageSpan = 0.28;
        const assembled = Math.max(0, Math.min(1, ((1 - k) - stageStart) / stageSpan));
        // Плавна ease-out крива
        const eased = 1 - Math.pow(1 - assembled, 3);
        factor = 1 - eased;
      }
      t.obj.position.set(t.offX * factor, t.offY * factor, t.offZ * factor);
    }
  }

  _applyDoorAnimation(pct) {
    const k = pct / 100;
    const maxAngle = (Math.PI / 180) * 92; // 92°
    const maxLiftAngle = (Math.PI / 180) * 86; // 86° нагоре (газов амортисьор / AVENTOS HK)
    const maxBiFoldTop = (Math.PI / 180) * 65; // 65° горна врата AVENTOS HF
    const maxBiFoldBot = (Math.PI / 180) * 38; // 38° долна сгъваема врата AVENTOS HF
    for (const t of this.animTargets) {
      if (t.type === 'door-left') {
        t.obj.rotation.y = -k * maxAngle;
      } else if (t.type === 'door-right') {
        t.obj.rotation.y = k * maxAngle;
      } else if (t.type === 'door-lift') {
        t.obj.rotation.x = -k * maxLiftAngle;
      } else if (t.type === 'door-lift-bifold-top') {
        t.obj.rotation.x = -k * maxBiFoldTop;
      } else if (t.type === 'door-lift-bifold-bottom') {
        const alpha = k * maxBiFoldTop;
        t.obj.position.y = t.upperTopY - t.L1 * Math.cos(alpha);
        t.obj.position.z = t.baseZ + t.L1 * Math.sin(alpha);
        t.obj.rotation.x = k * maxBiFoldBot;
      } else if (t.type === 'door-slide') {
        t.obj.position.x = t.baseX + k * t.travel * t.dir;
      } else if (t.type === 'drawer') {
        t.obj.position.z = t.baseZ + k * t.travel;
      }
    }
  }

  setCameraPreset(preset, state) {
    const activeRoom = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, activeRoom?.id);
    const roomW = num(activeRoom?.width, 3200) * MM;
    const roomH = num(activeRoom?.height, 2600) * MM;

    // Центрираме спрямо шкафовете в активната стая или помещението
    let cx = roomW / 2;
    let cy = Math.min(1.15, roomH * 0.45);
    let span = Math.max(1.8, roomW * 0.85);
    if (roomCabs.length) {
      const minX = Math.min(...roomCabs.map(c => num(c.x, 0))) * MM;
      const maxX = Math.max(...roomCabs.map(c => num(c.x, 0) + num(c.width, 600))) * MM;
      cx = (minX + maxX) / 2;
      span = Math.max(1.4, (maxX - minX) * 1.15);
    }

    this.target.set(cx, cy, 0.25);
    const dist = Math.max(2.2, span * 1.35);

    if (preset === 'iso') {
      this.spherical = { radius: dist, theta: 0.48, phi: 1.16 };
    } else if (preset === 'front') {
      this.spherical = { radius: dist, theta: 0.0, phi: Math.PI / 2 - 0.02 };
    } else if (preset === 'back') {
      this.spherical = { radius: dist, theta: Math.PI, phi: 1.28 };
    } else if (preset === 'top') {
      this.spherical = { radius: dist * 1.1, theta: 0.0, phi: 0.14 };
    } else if (preset === 'side') {
      this.spherical = { radius: dist, theta: Math.PI / 2, phi: 1.35 };
    }
    this._updateCameraPosition();
  }

  _updateCameraPosition() {
    const { radius, theta, phi } = this.spherical;
    const sinPhi = Math.sin(phi);
    this.camera.position.set(
      this.target.x + radius * sinPhi * Math.sin(theta),
      this.target.y + radius * Math.cos(phi),
      this.target.z + radius * sinPhi * Math.cos(theta)
    );
    this.camera.lookAt(this.target);
  }

  capturePng() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  _bindControls() {
    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', e => e.preventDefault());

    dom.addEventListener('pointerdown', e => {
      this.pointerState = {
        btn: e.button,
        shift: e.shiftKey,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false
      };
      dom.setPointerCapture(e.pointerId);
    });

    dom.addEventListener('pointermove', e => {
      if (!this.pointerState) return;
      const dx = e.clientX - this.pointerState.lastX;
      const dy = e.clientY - this.pointerState.lastY;
      if (Math.abs(e.clientX - this.pointerState.startX) > 4 || Math.abs(e.clientY - this.pointerState.startY) > 4) {
        this.pointerState.moved = true;
      }
      this.pointerState.lastX = e.clientX;
      this.pointerState.lastY = e.clientY;

      const isPan = this.pointerState.btn === 2 || this.pointerState.btn === 1 || this.pointerState.shift;
      if (isPan) {
        const scale = this.spherical.radius * 0.0014;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
        this.target.addScaledVector(right, -dx * scale);
        this.target.addScaledVector(up, dy * scale);
      } else {
        this.spherical.theta -= dx * 0.007;
        this.spherical.phi = Math.max(0.08, Math.min(Math.PI - 0.08, this.spherical.phi - dy * 0.007));
      }
      this._updateCameraPosition();
    });

    dom.addEventListener('pointerup', e => {
      if (this.pointerState && !this.pointerState.moved && this.pointerState.btn === 0) {
        this._pickAt(e.clientX, e.clientY);
      }
      this.pointerState = null;
    });

    dom.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.1 : 0.91;
      this.spherical.radius = Math.max(0.6, Math.min(18, this.spherical.radius * factor));
      this._updateCameraPosition();
    }, { passive: false });
  }

  _pickAt(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
    if (hits.length > 0) {
      const info = hits[0].object.userData;
      this.onSelectPart(info);
    }
  }

  _startLoop() {
    this._updateCameraPosition();
    const tick = (now) => {
      this._raf = requestAnimationFrame(tick);
      if (Math.abs(this.targetOpenPct - this.currentOpenPct) > 0.15) {
        this.currentOpenPct += (this.targetOpenPct - this.currentOpenPct) * 0.14;
        this._applyDoorAnimation(this.currentOpenPct);
      } else if (this.currentOpenPct !== this.targetOpenPct) {
        this.currentOpenPct = this.targetOpenPct;
        this._applyDoorAnimation(this.currentOpenPct);
      }

      if (this.assemblyPlay) {
        const elapsed = now - this.assemblyPlay.startTime;
        const progress = Math.min(1, elapsed / this.assemblyPlay.duration);
        const explodeRemaining = (1 - progress) * 100;
        this.currentExplodePct = explodeRemaining;
        this.targetExplodePct = explodeRemaining;
        this._applyExplodeAnimation(explodeRemaining, true);
        this.assemblyPlay.onStepProgress(Math.round(progress * 100));
        if (progress >= 1) {
          this.assemblyPlay = null;
          this.currentExplodePct = 0;
          this.targetExplodePct = 0;
          this._applyExplodeAnimation(0, false);
        }
      } else if (Math.abs(this.targetExplodePct - this.currentExplodePct) > 0.15) {
        this.currentExplodePct += (this.targetExplodePct - this.currentExplodePct) * 0.14;
        this._applyExplodeAnimation(this.currentExplodePct, false);
      } else if (this.currentExplodePct !== this.targetExplodePct) {
        this.currentExplodePct = this.targetExplodePct;
        this._applyExplodeAnimation(this.currentExplodePct, false);
      }

      this.renderer.render(this.scene, this.camera);
    };
    this._raf = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._ro) this._ro.disconnect();
    this.renderer.dispose();
  }
}
