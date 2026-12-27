/**
 * FixCut Studio v4.0 — Интерактивно 3D студио в реално време (Three.js / WebGL, 100% офлайн)
 * Orbit/Pan/Zoom, камери, процедурни текстури с фладер, анимация „Отвори врати и чекмеджета“,
 * „Рентген / Wireframe“, клик-селекция на детайли и PNG заснемане за оферта.
 */

import * as THREE from '../../vendor/three.module.min.js';
import { buildCabinetParts, buildRoomArchitecturalParts, buildPartNumberMap, resolveFrontHandle } from '../core/geometry.js';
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
    this.renderer.toneMappingExposure = 1.14;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    // Балансирано студийно осветление — подчертава обема и тъмните матови декори (антрацит, черно, тъмно синьо)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x64748b, 1.24);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    keyLight.position.set(2.8, 5.4, 5.2);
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

    const fillLight = new THREE.DirectionalLight(0xe2e8f0, 0.78);
    fillLight.position.set(-2.8, 3.2, 5.2);
    this.scene.add(fillLight);

    const frontBounce = new THREE.DirectionalLight(0xf8fafc, 0.44);
    frontBounce.position.set(0.2, 1.35, 5.6);
    this.scene.add(frontBounce);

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

  _resize(force = false) {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(160, Math.floor(rect.width));
    const h = Math.max(160, Math.floor(rect.height));
    if (!force && w === this._lastW && h === this._lastH) return;
    this._lastW = w;
    this._lastH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  resize() {
    this._resize(true);
    this.renderer.render(this.scene, this.camera);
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

  _getFlutedTexture(colorHex, secondaryHex) {
    const key = `fluted_${colorHex}_${secondaryHex}`;
    if (this.textureCache.has(key)) return this.textureCache.get(key);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const flutes = 16;
    const fw = 256 / flutes;
    for (let i = 0; i < flutes; i++) {
      const grad = ctx.createLinearGradient(i * fw, 0, (i + 1) * fw, 0);
      grad.addColorStop(0, secondaryHex || '#5a3a1e');
      grad.addColorStop(0.28, colorHex || '#b88652');
      grad.addColorStop(0.55, '#ffffff38');
      grad.addColorStop(0.82, colorHex || '#b88652');
      grad.addColorStop(1, secondaryHex || '#472c14');
      ctx.fillStyle = colorHex || '#b88652';
      ctx.fillRect(i * fw, 0, fw, 256);
      ctx.fillStyle = grad;
      ctx.fillRect(i * fw, 0, fw, 256);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(i * fw, 0, 1.5, 256);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(key, tex);
    return tex;
  }

  _getMirrorTexture() {
    const key = 'mirror_crystal_sheen';
    if (this.textureCache.has(key)) return this.textureCache.get(key);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#cfdbe8');
    grad.addColorStop(0.32, '#f1f5f9');
    grad.addColorStop(0.48, '#dbe5f0');
    grad.addColorStop(0.65, '#ffffff');
    grad.addColorStop(0.84, '#c3d2e2');
    grad.addColorStop(1, '#dce6f2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(key, tex);
    return tex;
  }

  _createRoundedBoxGeometry(w, h, d, radiusM, archTopOnly = false) {
    const r = Math.min(radiusM, w * 0.48, h * 0.48);
    if (r < 0.008) return new THREE.BoxGeometry(w, h, d);
    const shape = new THREE.Shape();
    const x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2;
    if (archTopOnly) {
      shape.moveTo(x0, y0);
      shape.lineTo(x1, y0);
      shape.lineTo(x1, y1 - r);
      shape.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
      shape.lineTo(x0 + r, y1);
      shape.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
      shape.closePath();
    } else {
      shape.moveTo(x0 + r, y0);
      shape.lineTo(x1 - r, y0);
      shape.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
      shape.lineTo(x1, y1 - r);
      shape.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
      shape.lineTo(x0 + r, y1);
      shape.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
      shape.lineTo(x0, y0 + r);
      shape.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
      shape.closePath();
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 16 });
    geo.translate(0, 0, -d / 2);
    return geo;
  }

  _getFlutedGlassTexture() {
    const key = 'fluted_glass_v1';
    if (this.textureCache.has(key)) return this.textureCache.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#c8dae8';
    ctx.fillRect(0, 0, 256, 256);
    const ribs = 24;
    const rw = 256 / ribs;
    for (let i = 0; i < ribs; i++) {
      const x = i * rw;
      const g = ctx.createLinearGradient(x, 0, x + rw, 0);
      g.addColorStop(0, 'rgba(30,41,59,0.55)');
      g.addColorStop(0.28, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.60, 'rgba(186,214,235,0.45)');
      g.addColorStop(1, 'rgba(30,41,59,0.52)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, rw + 0.5, 256);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(key, tex);
    return tex;
  }

  _createGlassPaneMaterial(glassStyle, { xray, isSelected }) {
    if (xray) {
      return new THREE.MeshStandardMaterial({
        color: isSelected ? 0x38bdf8 : 0x7dd3fc,
        transparent: true,
        opacity: isSelected ? 0.5 : 0.2,
        depthWrite: false
      });
    }
    const style = glassStyle || 'clear';
    const selEmissive = isSelected ? new THREE.Color(0x0284c7) : new THREE.Color(0x000000);
    const selInt = isSelected ? 0.28 : 0;
    if (style === 'smoked') {
      return new THREE.MeshPhysicalMaterial({
        color: 0x222936,
        transparent: true,
        opacity: 0.42,
        roughness: 0.06,
        metalness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        depthWrite: false,
        emissive: selEmissive,
        emissiveIntensity: selInt
      });
    }
    if (style === 'fluted') {
      return new THREE.MeshPhysicalMaterial({
        color: 0xdcebf7,
        map: this._getFlutedGlassTexture(),
        transparent: true,
        opacity: 0.48,
        roughness: 0.15,
        metalness: 0.08,
        clearcoat: 0.92,
        clearcoatRoughness: 0.08,
        depthWrite: false,
        emissive: selEmissive,
        emissiveIntensity: selInt
      });
    }
    if (style === 'frosted') {
      return new THREE.MeshPhysicalMaterial({
        color: 0xe6eef6,
        transparent: true,
        opacity: 0.54,
        roughness: 0.52,
        metalness: 0.03,
        clearcoat: 0.28,
        clearcoatRoughness: 0.42,
        depthWrite: false,
        emissive: selEmissive,
        emissiveIntensity: selInt
      });
    }
    // Прозрачно закалено стъкло (clear)
    return new THREE.MeshPhysicalMaterial({
      color: 0xd8f1ff,
      transparent: true,
      opacity: 0.24,
      roughness: 0.04,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      depthWrite: false,
      emissive: selEmissive,
      emissiveIntensity: selInt
    });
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

    if (part.finish === 'mirror' || part.role === 'mirror' || part.isMirrorDoor) {
      return new THREE.MeshPhysicalMaterial({
        color: 0xe6eff8,
        map: this._getMirrorTexture(),
        roughness: 0.06,
        metalness: 0.88,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        emissive: isSelected ? new THREE.Color(0x0284c7) : new THREE.Color(0x1e293b),
        emissiveIntensity: isSelected ? 0.35 : 0.08
      });
    }

    if (part.finish === 'glass') {
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(part.color || '#7dd3fc'),
        transparent: true,
        opacity: 0.34,
        roughness: 0.06,
        metalness: 0.12,
        clearcoat: 0.9,
        clearcoatRoughness: 0.05,
        emissive: isSelected ? new THREE.Color(0x0284c7) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.35 : 0
      });
    }

    if (part.finish === 'fluted' || part.isFluted) {
      const fTex = this._getFlutedTexture(part.color, part.secondaryColor);
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: fTex,
        roughness: 0.52,
        metalness: 0.05,
        emissive: isSelected ? new THREE.Color(0xd97706) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.30 : 0
      });
    }

    if (part.finish === 'gloss') {
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(part.color || '#ffffff'),
        roughness: 0.12,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        emissive: isSelected ? new THREE.Color(0xd97706) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.30 : 0
      });
    }

    const tex = this._getWoodTexture(part.color, part.secondaryColor, part.finish, part.grainDir || 'length');
    return new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : new THREE.Color(part.color || '#b88652'),
      map: tex || null,
      roughness: part.finish === 'wood' ? 0.60 : 0.74,
      metalness: 0.03,
      emissive: isSelected ? new THREE.Color(0xd97706) : new THREE.Color(0x000000),
      emissiveIntensity: isSelected ? 0.32 : 0
    });
  }

  /**
   * Хоризонтален рафт със заоблен преден външен ъгъл (ExtrudeGeometry в равнината XZ, центриран около 0,0,0).
   * cornerMode: 'front_both' | 'front_left' (външен предно-десен при facing:'right') | 'front_right' (външен предно-ляв при facing:'left')
   */
  _createRoundedShelfGeometry(w, h, d, radiusM, cornerMode = 'front_both') {
    const r = Math.max(0.012, Math.min(radiusM, w * 0.46, d * 0.48));
    const hw = w / 2;
    const hd = d / 2;
    const roundLeft = cornerMode === 'front_both' || cornerMode === 'front_left';
    const roundRight = cornerMode === 'front_both' || cornerMode === 'front_right';
    const shape = new THREE.Shape();
    // Задните ъгли (y = -hd -> z = -hd) са остри 90° към гърба; предните (y = +hd -> z = +hd) се заоблят според cornerMode!
    shape.moveTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    if (roundRight) {
      shape.lineTo(hw, hd - r);
      shape.quadraticCurveTo(hw, hd, hw - r, hd);
    } else {
      shape.lineTo(hw, hd);
    }
    if (roundLeft) {
      shape.lineTo(-hw + r, hd);
      shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
    } else {
      shape.lineTo(-hw, hd);
    }
    shape.lineTo(-hw, -hd);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 18 });
    // Пренасяме XY -> XZ, а extrude depth (Z: 0..h) -> Y: -h/2..+h/2
    geo.rotateX(Math.PI / 2);
    geo.translate(0, h / 2, 0);
    return geo;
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
    this.scene.background = new THREE.Color(light ? 0xeeede8 : 0x0d1118);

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

    // Чист архитектурен студиен под (като в професионалните CAD рендери)
    const floorGeo = new THREE.PlaneGeometry(roomW + 1.4, roomD + 1.0);
    const floorMat = new THREE.MeshStandardMaterial({
      color: light ? 0xd9d6cd : 0x161c26,
      roughness: 0.92,
      metalness: 0.02
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(roomW / 2, -0.001, roomD / 2 - 0.15);
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // Фина, ненатрапчива архитектурна решетка (само лек ориентир, без визуален шум)
    const grid = new THREE.GridHelper(Math.max(roomW, roomD) + 1.2, 20, light ? 0xbdb9ae : 0x263042, light ? 0xd1cec4 : 0x1c2432);
    grid.position.set(roomW / 2, 0.001, roomD / 2 - 0.15);
    if (grid.material) {
      grid.material.transparent = true;
      grid.material.opacity = light ? 0.35 : 0.32;
    }
    this.roomGroup.add(grid);

    // Задна архитектурна стена (FrontSide cutaway — вижда се отвътре, изчезва автоматично при завъртане отзад!)
    const wallGeo = new THREE.PlaneGeometry(roomW, roomH);
    const wallMat = new THREE.MeshStandardMaterial({
      color: light ? 0xe5e3dc : 0x1a2230,
      roughness: 0.95,
      side: THREE.FrontSide
    });
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(roomW / 2, roomH / 2, -0.025);
    backWall.receiveShadow = true;
    this.roomGroup.add(backWall);

    // Странични архитектурни стени само при кухненски Г/П-крила (не при странично обърнати гардеробни крайни колони!)
    const hasRightWing = roomCabs.some(c => !c.facing && ((num(c.rotY, 0) % 360 + 360) % 360) === 270);
    const hasLeftWing = roomCabs.some(c => !c.facing && ((num(c.rotY, 0) % 360 + 360) % 360) === 90);
    const sideWallMat = new THREE.MeshStandardMaterial({
      color: light ? 0xdedcd4 : 0x161d29,
      roughness: 0.95,
      side: THREE.FrontSide
    });
    if (hasRightWing) {
      const rwGeo = new THREE.PlaneGeometry(roomD * 0.85, roomH);
      const rwMesh = new THREE.Mesh(rwGeo, sideWallMat);
      rwMesh.rotation.y = -Math.PI / 2;
      rwMesh.position.set(roomW + 0.025, roomH / 2, (roomD * 0.85) / 2);
      rwMesh.receiveShadow = true;
      this.roomGroup.add(rwMesh);
    }
    if (hasLeftWing) {
      const lwGeo = new THREE.PlaneGeometry(roomD * 0.85, roomH);
      const lwMesh = new THREE.Mesh(lwGeo, sideWallMat);
      lwMesh.rotation.y = Math.PI / 2;
      lwMesh.position.set(-0.025, roomH / 2, (roomD * 0.85) / 2);
      lwMesh.receiveShadow = true;
      this.roomGroup.add(lwMesh);
    }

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
    const handleMats = {
      silver: metalMat,
      gold: new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.26, metalness: 0.86 }),
      black: new THREE.MeshStandardMaterial({ color: 0x525c6b, roughness: 0.24, metalness: 0.78 }),
      wood: new THREE.MeshStandardMaterial({ color: 0xb88652, roughness: 0.52, metalness: 0.08 })
    };
    const roomHandleMat = handleMats[activeRoom?.handleFinish] || metalMat;
    const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.4 });
    const edgeColor = xray ? 0x38bdf8 : (light ? 0x334155 : 0x0f172a);

    // Изграждане на всеки шкаф и детайл в активната стая
    roomCabs.forEach(cab => {
      const cabGroup = new THREE.Group();
      const cabX = num(cab.x, 0) * MM;
      const cabY = (['wall', 'tv_back_panel', 'vanity_mirror', 'floating_cube'].includes(cab.type)
        ? num(cab.mountY ?? cab.y, 1460)
        : num(cab.y, 0)) * MM;
      const cabZ = num(cab.z, 0) * MM;
      const rotDeg = cab.facing === 'right'
        ? 90
        : (cab.facing === 'left'
          ? 270
          : (cab.facing === 'front' ? 0 : (((num(cab.rotY, 0) % 360) + 360) % 360)));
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
      const noLegTypes = ['wall', 'custom', 'slat_panel', 'tv_back_panel', 'vanity_mirror', 'floating_cube', 'door_bridge', 'desk_unit', 'vanity_unit'];
      const legH = noLegTypes.includes(cab.type) ? 0 : num(cab.legH, 0);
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

      // Гардеробен лост — 1 или 2 нива (видим в 3D при отворени/скрити врати и в режим „Отворен гардероб“)
      const divCnt = Math.max(0, Math.floor(num(cab.dividers, 0)));
      const compCnt = divCnt + 1;
      const innerWmm = Math.max(80, cab.width - 36);
      const compWmm = (innerWmm - divCnt * 18) / compCnt;

      if (cab.hasRail) {
        const levels = Math.max(1, Math.min(2, Math.floor(num(cab.railLevels, 1))));
        const topRailYmm = num(cab.railY, 0) > 0
          ? Math.max(legH + 80, Math.min(legH + cab.height - 60, legH + num(cab.railY)))
          : (legH + cab.height - 220);
        const railYs = levels === 2
          ? [topRailYmm, Math.max(legH + 420, Math.round(legH + cab.height * 0.48))]
          : [topRailYmm];
        const railComps = cab.railComp === 'all'
          ? Array.from({ length: compCnt }, (_, i) => i)
          : [Math.min(compCnt - 1, Math.max(0, Math.floor(num(cab.railComp, 0))))];
        const railGeo = new THREE.CylinderGeometry(0.013, 0.013, Math.max(0.08, (compWmm - 10) * MM), 12);
        railComps.forEach(cIdx => {
          const cxMm = 18 + cIdx * (compWmm + 18) + compWmm / 2;
          railYs.forEach(ryMm => {
            const rail = new THREE.Mesh(railGeo, metalMat);
            rail.rotation.z = Math.PI / 2;
            rail.position.set(cxMm * MM, ryMm * MM, (cab.depth * 0.52) * MM);
            cabGroup.add(rail);
          });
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
        // ЗАБРАНА: Открита етажерка (без verticalZones) никога не рендва предна врата в 3D!
        if (cab.type === 'open_shelf_tower' && !(Array.isArray(cab.verticalZones) && cab.verticalZones.length > 0) && p.role === 'door') return;
        const isFrontRole = p.role === 'door' || p.role === 'drawer_front';
        const isPartSel = state.ui.selectedPartKey === p.key;
        const baseMat = isFrontRole ? null : this._createMaterial(p, { xray, isSelected: isPartSel });
        const partNo = partNoMap.get(p.key) || 0;
        const shouldLabelCab = showPartNumbers && partNo > 0 && !p.visualOnly &&
          (this.explodeScope !== 'selected' || !this.selectedCabId || cab.id === this.selectedCabId);

        (p.boxes || []).forEach(b => {
          const w = Math.max(0.002, b.dx * MM);
          const h = Math.max(0.002, b.dy * MM);
          const d = Math.max(0.002, b.dz * MM);
          // Прецизно маркиране САМО на кликнатата единична вратичка (`frontKey`), без да свети цялата колона!
          const hasSpecificFrontSel = Boolean(state.ui.selectedFrontKey) && cab.id === state.ui.selectedCabId;
          const isSel = isFrontRole && b.frontKey
            ? (hasSpecificFrontSel ? (b.frontKey === state.ui.selectedFrontKey) : (isPartSel && (p.boxes?.length || 1) === 1))
            : isPartSel;
          const mat = isFrontRole ? this._createMaterial(p, { xray, isSelected: isSel }) : baseMat;
          const isVitrineDoor = p.role === 'door' && (p.isVitrineDoor || p.frontType === 'glass' || b.frontType === 'glass');
          const vitrineFrameStyle = b.frameStyle || p.frameStyle || 'alu_black';
          const vitrineGlassStyle = b.glassStyle || p.glassStyle || 'clear';
          const vitrineFrameT = isVitrineDoor ? Math.min(w * 0.28, h * 0.28, (vitrineFrameStyle === 'wood_mdf' ? 0.055 : 0.020)) : 0;
          const vitrineFrameD = isVitrineDoor ? Math.max(0.018, d) : d;

          const meshUserData = {
            cabId: cab.id,
            partKey: p.key,
            frontKey: b.frontKey || null,
            frontLabel: b.frontLabel || p.partName,
            role: p.role,
            partNo,
            partName: b.frontLabel || p.partName,
            cabName: p.cabName,
            finLen: Math.round(b.dy),
            finWid: Math.round(b.dx),
            thickness: p.thickness,
            edge: p.edge
          };

          let mesh;
          let geo;
          if (isVitrineDoor) {
            // Стъклена витринна вратичка: реален полупрозрачен стъклен лист в средата + 4-странна външна рамка (НЕ запушва шкафа!)
            const paneW = Math.max(0.02, w - 2 * vitrineFrameT + 0.004);
            const paneH = Math.max(0.02, h - 2 * vitrineFrameT + 0.004);
            geo = new THREE.BoxGeometry(paneW, paneH, 0.005);
            const glassMat = this._createGlassPaneMaterial(vitrineGlassStyle, { xray, isSelected: isSel });
            mesh = new THREE.Mesh(geo, glassMat);
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.renderOrder = 2;
            mesh.userData = meshUserData;

            const fMat = vitrineFrameStyle === 'wood_mdf'
              ? this._createMaterial({
                color: p.frameColor || cab.frontColor || '#b88652',
                secondaryColor: p.frameSecondaryColor || '#8d5d31',
                finish: p.frameFinish || 'matte',
                grainDir: 'length'
              }, { xray, isSelected: isSel })
              : (vitrineFrameStyle === 'alu_gold'
                ? new THREE.MeshStandardMaterial({
                  color: 0xd4af37,
                  roughness: 0.26,
                  metalness: 0.86,
                  emissive: isSel ? new THREE.Color(0xd97706) : new THREE.Color(0x000000),
                  emissiveIntensity: isSel ? 0.35 : 0
                })
                : new THREE.MeshStandardMaterial({
                  color: 0x1b1f26,
                  roughness: 0.30,
                  metalness: 0.78,
                  emissive: isSel ? new THREE.Color(0xd97706) : new THREE.Color(0x000000),
                  emissiveIntensity: isSel ? 0.42 : 0
                }));

            const fTop = new THREE.Mesh(new THREE.BoxGeometry(w, vitrineFrameT, vitrineFrameD), fMat);
            fTop.position.set(0, h / 2 - vitrineFrameT / 2, 0);
            const fBot = new THREE.Mesh(new THREE.BoxGeometry(w, vitrineFrameT, vitrineFrameD), fMat);
            fBot.position.set(0, -h / 2 + vitrineFrameT / 2, 0);
            const fL = new THREE.Mesh(new THREE.BoxGeometry(vitrineFrameT, Math.max(0.01, h - 2 * vitrineFrameT), vitrineFrameD), fMat);
            fL.position.set(-w / 2 + vitrineFrameT / 2, 0, 0);
            const fR = new THREE.Mesh(new THREE.BoxGeometry(vitrineFrameT, Math.max(0.01, h - 2 * vitrineFrameT), vitrineFrameD), fMat);
            fR.position.set(w / 2 - vitrineFrameT / 2, 0, 0);
            [fTop, fBot, fL, fR].forEach(bar => {
              bar.castShadow = !xray;
              bar.receiveShadow = true;
              bar.userData = meshUserData;
              mesh.add(bar);
              this.pickableMeshes.push(bar);
            });

            // Контур около външната рамка (свети в златно при селекция)
            const outerEdgesGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, vitrineFrameD));
            mesh.add(new THREE.LineSegments(outerEdgesGeo, new THREE.LineBasicMaterial({
              color: isSel ? 0xf59e0b : 0x64748b,
              transparent: true,
              opacity: isSel ? 0.95 : 0.42
            })));
            this.pickableMeshes.push(mesh);
          } else {
            const boxRadiusM = num(b.cornerRadius, 0) * MM;
            const useRoundedShelf = Boolean(b.isRoundedShelf) && boxRadiusM >= 0.012;
            const useRounded = !useRoundedShelf && boxRadiusM >= 0.012 && (
              p.role === 'tv_panel' || p.role === 'mirror' || p.role === 'slat_back' ||
              (p.role === 'body' && cab.type === 'vanity_mirror')
            );
            geo = useRoundedShelf
              ? this._createRoundedShelfGeometry(w, h, d, boxRadiusM, b.roundedCornerMode || 'front_both')
              : (useRounded
                ? this._createRoundedBoxGeometry(w, h, d, boxRadiusM, Boolean(b.archTopOnly))
                : new THREE.BoxGeometry(w, h, d));
            mesh = new THREE.Mesh(geo, mat);
            mesh.castShadow = !xray && p.finish !== 'glass';
            mesh.receiveShadow = true;
            mesh.userData = meshUserData;

            // Фини кантови линии за кристален CAD вид (ясно очертани фуги дори върху тъмни матови декори антрацит/черно!)
            const edgesGeo = new THREE.EdgesGeometry(geo);
            let partEdgeCol = isSel ? 0xf59e0b : edgeColor;
            let partEdgeOpacity = xray ? 0.85 : 0.36;
            if (!xray && !isSel && (p.role === 'door' || p.role === 'drawer_front' || p.role === 'blind')) {
              const cObj = new THREE.Color(p.color || '#b88652');
              const lum = 0.2126 * cObj.r + 0.7152 * cObj.g + 0.0722 * cObj.b;
              if (lum < 0.20) {
                partEdgeCol = 0x64748b;
                partEdgeOpacity = 0.46;
              }
            }
            const edgesMat = new THREE.LineBasicMaterial({
              color: partEdgeCol,
              transparent: true,
              opacity: partEdgeOpacity
            });
            mesh.add(new THREE.LineSegments(edgesGeo, edgesMat));
            this.pickableMeshes.push(mesh);
          }

          // Етикет с 1:1 номерация (#N Име) върху плоскостта в 3D (при активен чекбокс)
          if (shouldLabelCab) {
            const spr = this._createPartLabelSprite(partNo, p.partName);
            spr.position.set(0, 0, d / 2 + 0.018);
            mesh.add(spr);
          }

          // Дръжка за врати и чела на чекмеджета — ЕДИНЕН ИЗТОЧНИК НА ИСТИНАТА (`resolveFrontHandle`) за ВСИЧКИ вратички без hardcoded изключения!
          if (p.role === 'door' || p.role === 'drawer_front') {
            const fKey = b.frontKey || p.frontKey || p.key;
            const hSpec = resolveFrontHandle(
              cab,
              fKey,
              { w, h, d: vitrineFrameD, isVitrineDoor, vitrineFrameT },
              {
                state,
                partKey: p.key,
                isDrawer: p.role === 'drawer_front',
                animType: b.anim?.type || '',
                splitPos: b.splitPos || '',
                isSingleBoxPart: (p.boxes?.length || 1) === 1,
                skipHandle: Boolean(b.skipHandle),
                slideIndex: b.slideIndex,
                slideCount: b.slideCount,
                zoneHandleMode: b.zoneHandleMode || '',
                accentBandEnabled: Boolean(b.accentBandEnabled || (cab.accentBand && cab.accentBand.enabled !== false)),
                accentBandOrientation: b.accentBandOrientation || cab.accentBand?.orientation || 'horizontal',
                accentBandPosRatio: b.accentBandPosRatio ?? cab.accentBand?.posRatio ?? 0.5,
                boxBottomY_m: num(b.y, 0) * MM
              }
            );
            if (hSpec) {
              const activeHandleMat = handleMats[cab.handleFinish] || roomHandleMat;
              let handle;
              if (hSpec.isRecessedPull) {
                // Вкопана (фрезована) вертикална дръжка с метална рамка и тъмен вътрешен джоб за плъзгаща врата
                handle = new THREE.Group();
                const bezel = new THREE.Mesh(
                  new THREE.BoxGeometry(hSpec.geoDims[0], hSpec.geoDims[1], hSpec.geoDims[2]),
                  activeHandleMat
                );
                const pocket = new THREE.Mesh(
                  new THREE.BoxGeometry(hSpec.geoDims[0] * 0.62, hSpec.geoDims[1] * 0.84, hSpec.geoDims[2] + 0.002),
                  new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.72, metalness: 0.25 })
                );
                pocket.position.z = 0.001;
                handle.add(bezel, pocket);
              } else {
                const hGeo = new THREE.BoxGeometry(hSpec.geoDims[0], hSpec.geoDims[1], hSpec.geoDims[2]);
                handle = new THREE.Mesh(hGeo, activeHandleMat);
              }
              handle.name = `handle_${cab.id}_${fKey}`;
              handle.userData = {
                isHandle: true,
                cabId: cab.id,
                frontKey: fKey,
                partKey: p.key,
                handlePos: hSpec.pos,
                orient: hSpec.orient,
                isRecessedPull: Boolean(hSpec.isRecessedPull)
              };
              handle.position.set(hSpec.hx, hSpec.hy, hSpec.hz);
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

      // 3D визуални уреди (само декоративни — не влизат в разкроя): Мивка, Фурна (+ Микровълнова), Котлони и Телескопичен аспиратор
      if (!xray && (cab.type === 'base' || cab.type === 'tall' || (cab.type === 'wall' && cab.appliance === 'hood'))) {
        const appKind = cab.appliance || (/мивка/i.test(cab.name || '') ? 'sink'
          : (/микровълн/i.test(cab.name || '') && cab.type === 'tall' ? 'oven_microwave'
            : ((/фурн/i.test(cab.name || '') && ((cab.type === 'base' && cab.doors === 0) || cab.type === 'tall')) ? 'oven' : '')));
        const appColor = cab.applianceColor || 'black';
        const isWhiteApp = appColor === 'white';
        const wtTopY = (legH + num(cab.height, 720) + 38) * MM;

        // Вграден телескопичен аспиратор под горен шкаф (локално спрямо cabGroup, който вече е на Y = mountY!)
        if (cab.type === 'wall' && appKind === 'hood') {
          const hoodW = Math.max(0.36, cabW_m - 0.012);
          const hoodBar = new THREE.Mesh(
            new THREE.BoxGeometry(hoodW, 0.018, cabD_m + 0.045),
            new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.72 })
          );
          hoodBar.position.set(cabW_m / 2, -0.010, (cabD_m + 0.045) / 2);
          cabGroup.add(hoodBar);
        }

        const addOvenUnit = (centerY, unitH, isMicrowave = false) => {
          const ovW = Math.min(0.594, Math.max(0.45, (num(cab.width, 600) - 6) * MM));
          const ovZ = num(cab.depth, 560) * MM + 0.008;
          const frameMat = new THREE.MeshStandardMaterial({
            color: isWhiteApp ? 0xf3f4f6 : (appColor === 'inox' ? 0x9ca3af : 0x14161a),
            roughness: 0.22,
            metalness: isWhiteApp ? 0.1 : 0.55
          });
          const glassMat = new THREE.MeshStandardMaterial({
            color: 0x0b0f17,
            roughness: 0.10,
            metalness: 0.45
          });
          const ovFrame = new THREE.Mesh(new THREE.BoxGeometry(ovW, unitH, 0.024), frameMat);
          ovFrame.position.set(cabW_m / 2, centerY, ovZ);
          cabGroup.add(ovFrame);

          const ovGlass = new THREE.Mesh(
            new THREE.BoxGeometry(ovW * (isMicrowave ? 0.68 : 0.78), unitH * (isMicrowave ? 0.62 : 0.56), 0.008),
            glassMat
          );
          ovGlass.position.set(cabW_m / 2 - (isMicrowave ? ovW * 0.06 : 0), centerY - (isMicrowave ? 0 : unitH * 0.08), ovZ + 0.011);
          cabGroup.add(ovGlass);

          if (!isMicrowave) {
            const ovBar = new THREE.Mesh(new THREE.BoxGeometry(ovW * 0.76, 0.015, 0.024), handleMats[cab.handleFinish] || metalMat);
            ovBar.position.set(cabW_m / 2, centerY + unitH * 0.24, ovZ + 0.022);
            cabGroup.add(ovBar);
          } else {
            // Контролен панел на вградената микровълнова
            const ctrl = new THREE.Mesh(new THREE.BoxGeometry(ovW * 0.12, unitH * 0.55, 0.009), new THREE.MeshStandardMaterial({ color: 0x272d38, roughness: 0.3 }));
            ctrl.position.set(cabW_m / 2 + ovW * 0.36, centerY, ovZ + 0.011);
            cabGroup.add(ctrl);
          }
        };

        if (appKind === 'oven' && cab.type === 'base') {
          const ovH = 0.585;
          const ovY = (legH + num(cab.height, 720)) * MM - ovH / 2 - 0.006;
          addOvenUnit(ovY, ovH, false);
        } else if ((appKind === 'oven' || appKind === 'oven_microwave') && cab.type === 'tall') {
          // При фурна + микровълнова (oven_microwave) фурната слиза на половин долен шкаф (Y=legH+360=460 мм) точно като в реалните кухни!
          const nicheStartM = (legH + (appKind === 'oven_microwave' ? 360 : 720)) * MM;
          addOvenUnit(nicheStartM + 0.295, 0.585, false);
          if (appKind === 'oven_microwave') {
            addOvenUnit(nicheStartM + 0.595 + 0.19, 0.375, true);
          }
        }

        if (cab.type === 'base' && (cab.hasCooktop || appKind === 'cooktop' || appKind === 'hob' || appKind === 'oven')) {
          const hobW = Math.min(0.58, Math.max(0.32, cabW_m * 0.88));
          const hobD = 0.50;
          const hobMat = new THREE.MeshStandardMaterial({
            color: isWhiteApp ? 0xf8fafc : 0x111827,
            roughness: 0.14,
            metalness: 0.25
          });
          const hobMesh = new THREE.Mesh(new THREE.BoxGeometry(hobW, 0.008, hobD), hobMat);
          hobMesh.position.set(cabW_m / 2, wtTopY + 0.004, cabD_m / 2 + 0.015);
          cabGroup.add(hobMesh);

          const ringMat = new THREE.MeshStandardMaterial({ color: isWhiteApp ? 0x94a3b8 : 0x475569, roughness: 0.5 });
          [[-0.24, -0.22], [0.24, -0.22], [-0.24, 0.22], [0.24, 0.22]].forEach(([rx, rz]) => {
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.055, 0.068, 20), ringMat);
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(cabW_m / 2 + hobW * rx, wtTopY + 0.009, cabD_m / 2 + 0.015 + hobD * rz);
            cabGroup.add(ring);
          });
        }

        if (cab.type === 'base' && appKind === 'sink') {
          const sW = Math.min(0.54, Math.max(0.34, cabW_m * 0.78));
          const sD = 0.42;
          const sinkRim = new THREE.Mesh(
            new THREE.BoxGeometry(sW, 0.008, sD),
            new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.65 })
          );
          sinkRim.position.set(cabW_m / 2, wtTopY + 0.004, cabD_m / 2 + 0.01);
          cabGroup.add(sinkRim);

          const sinkBowl = new THREE.Mesh(
            new THREE.BoxGeometry(sW - 0.04, 0.009, sD - 0.04),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 })
          );
          sinkBowl.position.set(cabW_m / 2, wtTopY + 0.0045, cabD_m / 2 + 0.01);
          cabGroup.add(sinkBowl);

          // Елегантен кухненски смесител
          const tapMat = metalMat;
          const tapBase = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.22, 12), tapMat);
          tapBase.position.set(cabW_m / 2, wtTopY + 0.11, cabD_m / 2 - sD / 2 - 0.025);
          cabGroup.add(tapBase);
          const tapSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.15, 10), tapMat);
          tapSpout.rotation.x = Math.PI / 2;
          tapSpout.position.set(cabW_m / 2, wtTopY + 0.21, cabD_m / 2 - sD / 2 + 0.045);
          cabGroup.add(tapSpout);
        }
      }

      // Декоративни 3D акценти: ТВ екран + кабелен отвор, заоблени дизайнерски ъгли, скрити LED ленти/спотове и LED ореол зад огледало/ТВ пано
      if (!xray) {
        const ledColor = cab.ledTone === 'neutral' ? 0xe0f2fe : 0xffdf9a;
        const ledMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: ledColor,
          emissiveIntensity: 1.75,
          roughness: 0.2
        });

        // 1) Вътрешно топло LED осветление за витрини (`cab.hasInteriorLed`), ясно видимо през стъклото!
        if (cab.hasInteriorLed) {
          const intLedMat = new THREE.MeshStandardMaterial({
            color: 0xfff8e1,
            emissive: 0xffd27d,
            emissiveIntensity: 2.3,
            roughness: 0.15
          });
          const cabH_m = num(cab.height, 720) * MM;
          const legM = noLegTypes.includes(cab.type) ? 0 : Math.max(0, num(cab.legH, 0)) * MM;
          const innerW_m = Math.max(0.10, cabW_m - 0.044);
          const innerH_m = Math.max(0.12, cabH_m - 0.048);
          // Горна вътрешна LED лента (под тавана)
          const topStrip = new THREE.Mesh(new THREE.BoxGeometry(innerW_m, 0.008, 0.014), intLedMat);
          topStrip.position.set(cabW_m / 2, legM + cabH_m - 0.022, cabD_m - 0.055);
          cabGroup.add(topStrip);
          // Лява и дясна вертикална вътрешна LED лента по страниците (видими през стъклото)
          const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.007, innerH_m, 0.012), intLedMat);
          sideL.position.set(0.023, legM + cabH_m / 2, cabD_m - 0.048);
          const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.007, innerH_m, 0.012), intLedMat);
          sideR.position.set(cabW_m - 0.023, legM + cabH_m / 2, cabD_m - 0.048);
          cabGroup.add(sideL, sideR);
          // Мека топла вътрешна светлина, осветяваща рафтовете и гърба вътре в витрината
          const intLight = new THREE.PointLight(0xffd68a, 1.35, Math.max(1.2, cabH_m * 1.4), 1.6);
          intLight.position.set(cabW_m / 2, legM + cabH_m * 0.62, cabD_m * 0.52);
          cabGroup.add(intLight);
        }

        // 1b) ТВ гръб / декоративно пано: кабелен отвор, тънък черен ТВ екран (според tvSizeInch) и заден LED ореол
        if (cab.type === 'tv_back_panel') {
          const panelH = num(cab.height, 1200) * MM;
          const panelD = Math.max(0.02, num(cab.depth, 45) * MM);
          if (cab.hasCableHole !== false) {
            const grom = new THREE.Mesh(
              new THREE.CylinderGeometry(0.028, 0.028, 0.006, 18),
              new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.5 })
            );
            grom.rotation.x = Math.PI / 2;
            grom.position.set(cabW_m / 2, panelH * 0.46, panelD + 0.003);
            cabGroup.add(grom);
          }
          const tvInch = Math.max(0, num(cab.tvSizeInch, 0));
          if (tvInch >= 32) {
            const tvW = Math.min(cabW_m * 0.84, tvInch * 0.0221);
            const tvH = Math.min(panelH * 0.78, tvW * 0.5625);
            const tvBezel = new THREE.Mesh(
              new THREE.BoxGeometry(tvW, tvH, 0.026),
              new THREE.MeshPhysicalMaterial({ color: 0x0b0f17, roughness: 0.08, metalness: 0.35, clearcoat: 1.0 })
            );
            tvBezel.position.set(cabW_m / 2, panelH * 0.52, panelD + 0.022);
            cabGroup.add(tvBezel);
          }
          if (cab.hasLed !== false) {
            const haloGeo = this._createRoundedBoxGeometry(cabW_m + 0.024, panelH + 0.024, 0.008, num(cab.cornerRadius, 0) * MM);
            const halo = new THREE.Mesh(haloGeo, ledMat);
            halo.position.set(cabW_m / 2, panelH / 2, 0.005);
            cabGroup.add(halo);
          }
        }

        // 2) Огледало със скрита LED рамка (vanity_mirror и горно огледало на vanity_unit)
        if ((cab.type === 'vanity_mirror' || (cab.type === 'vanity_unit' && cab.hasMirrorTop !== false)) && cab.hasLed !== false) {
          const isUnit = cab.type === 'vanity_unit';
          const mW = isUnit ? Math.max(0.4, cabW_m * 0.72) : cabW_m;
          const mH = isUnit ? Math.max(0.45, num(cab.mirrorHeight, 900) * MM) : num(cab.height, 1000) * MM;
          const mY = isUnit ? (num(cab.height, 750) + 90) * MM + mH / 2 : mH / 2;
          const mR = (isUnit ? num(cab.mirrorRadius, 130) : num(cab.cornerRadius, 140)) * MM;
          const haloGeo = this._createRoundedBoxGeometry(mW + 0.026, mH + 0.026, 0.008, mR);
          const halo = new THREE.Mesh(haloGeo, ledMat);
          halo.position.set(cabW_m / 2, mY, isUnit ? 0.016 : 0.010);
          cabGroup.add(halo);
        }

        // 3) Скрити LED ленти и спотове в ниши, етажерки, витрини, ламели, плаващи кутии и овални ТВ секции
        if (cab.hasLed && !['tv_back_panel', 'vanity_mirror', 'vanity_unit'].includes(cab.type)) {
          const cabH_m = num(cab.height, 720) * MM;
          if (cab.type === 'slat_panel') {
            const sideLed = new THREE.Mesh(new THREE.BoxGeometry(0.012, cabH_m - 0.04, 0.012), ledMat);
            sideLed.position.set(cabW_m - 0.006, cabH_m / 2, 0.012);
            cabGroup.add(sideLed);
          } else if (cab.type === 'open_shelf_tower' || cab.type === 'glass_vitrine' || cab.type === 'wardrobe') {
            const spotCnt = cabW_m > 0.9 ? 2 : 1;
            const spotY = (legH + num(cab.height, 2200) - 22) * MM;
            for (let i = 1; i <= spotCnt; i++) {
              const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.006, 16), ledMat);
              spot.position.set((cabW_m * i) / (spotCnt + 1), spotY, cabD_m * 0.55);
              cabGroup.add(spot);
            }
          } else if (cab.type === 'floating_cube' || cab.type === 'dresser' || cab.type === 'desk_unit') {
            const strip = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.2, cabW_m - 0.08), 0.007, 0.014), ledMat);
            const sy = cab.type === 'desk_unit' && cab.hasHutch
              ? (num(cab.height, 750) + num(cab.hutchHeight, 1100) * 0.45) * MM
              : Math.max(0.02, legH * MM - 0.004);
            strip.position.set(cabW_m / 2, sy, cabD_m * 0.5);
            cabGroup.add(strip);
          }
        }
      }

      // Точно подравняване по реалния локален bounding box (Box3) за модули с `facing: "right"` / `"left"`,
      // така че zMin = 0 (плътно до задната стена), zMax = mainDepth (без да стърчи напред) и xMin = cab.x (без пролука/застъпване)!
      if (cab.facing === 'right' || cab.facing === 'left') {
        cabGroup.updateMatrixWorld(true);
        const carcassBox = new THREE.Box3();
        const structRoles = new Set(['side', 'bottom', 'top', 'shelf', 'back']);
        cabGroup.traverse(obj => {
          if (!obj.isMesh || obj.userData?.isPartLabel || obj.userData?.isHandle) return;
          const r = obj.userData?.role;
          if (r && !structRoles.has(r)) return;
          carcassBox.expandByObject(obj);
        });
        if (!carcassBox.isEmpty()) {
          // 1) Плътно по X към съседния модул (xMin = cab.x)
          cabGroup.position.x += (cabX - carcassBox.min.x);
          // 2) Плътно до задната стена (zMin = 0) и наравно с предната линия на основния гардероб (zMax <= mainDepth)
          const frontSiblings = roomCabs.filter(c => c.id !== cab.id && (!c.facing || c.facing === 'front') && (((num(c.rotY, 0) % 360) + 360) % 360) === 0);
          const mainDepthM = frontSiblings.length ? Math.max(...frontSiblings.map(c => num(c.depth, 560) * MM)) : 0;
          const curZSpan = carcassBox.max.z - carcassBox.min.z;
          if (mainDepthM > 0.1 && Math.abs(curZSpan - mainDepthM) <= 0.005) {
            cabGroup.position.z += (0 - carcassBox.min.z);
          } else if (mainDepthM > 0.1 && curZSpan > mainDepthM + 0.005) {
            // Ако корпусът е по-дълбок от основния, изравняваме предното лице (zMax = mainDepth), без да стърчи напред!
            cabGroup.position.z += (mainDepthM - carcassBox.max.z);
          } else {
            cabGroup.position.z += (0 - carcassBox.min.z);
          }
          cabGroup.updateMatrixWorld(true);
        }
      }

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

    // Дискретна топла LED лента под вдлъбнатите горни шкафове (само визуална — за реалистичен кухненски рендер!)
    if (!xray) {
      const recessUppers = roomCabs.filter(c => c.type === 'wall' && !c.isTopBridge && ((num(c.rotY, 0) % 360 + 360) % 360) === 0);
      if (recessUppers.length > 0) {
        const minUX = Math.min(...recessUppers.map(c => num(c.x, 0))) * MM;
        const maxUX = Math.max(...recessUppers.map(c => num(c.x, 0) + num(c.width, 600))) * MM;
        const minUY = Math.min(...recessUppers.map(c => num(c.mountY ?? c.y, 1460))) * MM;
        const ledLen = Math.max(0.2, (maxUX - minUX) - 0.04);
        const ledMesh = new THREE.Mesh(
          new THREE.BoxGeometry(ledLen, 0.006, 0.014),
          new THREE.MeshStandardMaterial({
            color: 0xfff7dc,
            emissive: 0xffdf9a,
            emissiveIntensity: 1.6,
            roughness: 0.2
          })
        );
        ledMesh.position.set((minUX + maxUX) / 2, minUY - 0.003, 0.04);
        this.furnitureGroup.add(ledMesh);
      }
    }

    this.targetOpenPct = num(state.ui.openDoorsPct, 0);
    this.targetExplodePct = num(state.ui.explodePct, 0);
    this._applyDoorAnimation(this.currentOpenPct);
    this._applyExplodeAnimation(this.currentExplodePct, false);
  }

  resetDoorAnimations() {
    this.assemblyPlay = null;
    this.currentOpenPct = 0;
    this.targetOpenPct = 0;
    this.currentExplodePct = 0;
    this.targetExplodePct = 0;
    this._applyDoorAnimation(0);
    this._applyExplodeAnimation(0, false);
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
    const clampedPct = Math.abs(pct) < 0.01 ? 0 : Math.max(0, Math.min(100, pct));
    const k = clampedPct / 100;
    const maxAngle = (Math.PI / 180) * 92; // 92°
    const maxLiftAngle = (Math.PI / 180) * 86; // 86° нагоре (газов амортисьор / AVENTOS HK)
    const maxBiFoldTop = (Math.PI / 180) * 65; // 65° горна врата AVENTOS HF
    const maxBiFoldBot = (Math.PI / 180) * 38; // 38° долна сгъваема врата AVENTOS HF
    for (const t of this.animTargets) {
      if (t.type === 'door-left') {
        t.obj.rotation.set(0, -k * maxAngle, 0);
      } else if (t.type === 'door-right') {
        t.obj.rotation.set(0, k * maxAngle, 0);
      } else if (t.type === 'door-lift') {
        t.obj.rotation.set(-k * maxLiftAngle, 0, 0);
      } else if (t.type === 'door-lift-bifold-top') {
        t.obj.rotation.set(-k * maxBiFoldTop, 0, 0);
      } else if (t.type === 'door-lift-bifold-bottom') {
        const alpha = k * maxBiFoldTop;
        t.obj.position.y = t.upperTopY - t.L1 * Math.cos(alpha);
        t.obj.position.z = t.baseZ + t.L1 * Math.sin(alpha);
        t.obj.rotation.set(k * maxBiFoldBot, 0, 0);
      } else if (t.type === 'door-slide') {
        t.obj.position.x = t.baseX + k * t.travel * t.dir;
      } else if (t.type === 'drawer') {
        t.obj.position.z = t.baseZ + k * t.travel;
      }
    }
  }

  _computeSceneBounds(state) {
    const activeRoom = getActiveRoom(state);
    const roomCabs = getRoomCabinets(state, activeRoom?.id);
    const roomW = num(activeRoom?.width, 3200) * MM;
    const roomH = num(activeRoom?.height, 2600) * MM;

    let minX = 0, maxX = roomW, minY = 0, maxY = Math.min(2.5, roomH), minZ = 0, maxZ = 0.65;
    let isUShape = false;
    if (roomCabs.length) {
      minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity; minZ = Infinity; maxZ = -Infinity;
      let hasLeft = false, hasRight = false;
      roomCabs.forEach(c => {
        const r = ((num(c.rotY, 0) % 360) + 360) % 360;
        const x0 = num(c.x, 0) * MM;
        const z0 = num(c.z, 0) * MM;
        const w = num(c.width, 600) * MM;
        const d = num(c.depth, 560) * MM;
        const dx = (r === 90 || r === 270) ? d : w;
        const dz = (r === 90 || r === 270) ? w : d;
        if (r === 90) hasLeft = true;
        if (r === 270) hasRight = true;
        minX = Math.min(minX, x0);
        maxX = Math.max(maxX, x0 + dx);
        minZ = Math.min(minZ, z0);
        maxZ = Math.max(maxZ, z0 + dz);
        const botY = (c.type === 'wall' ? num(c.mountY ?? c.y, 1460) : 0) * MM;
        const topY = (c.type === 'wall' ? num(c.mountY ?? c.y, 1460) + num(c.height, 720) : num(c.legH, 100) + num(c.height, 720)) * MM;
        minY = Math.min(minY, botY);
        maxY = Math.max(maxY, topY);
      });
      isUShape = hasLeft && hasRight;
      if (!Number.isFinite(minY)) minY = 0;
      if (!Number.isFinite(maxY) || maxY < 1.2) maxY = 2.2;
    }

    const boxW = Math.max(0.8, maxX - minX);
    const boxH = Math.max(0.8, maxY - minY);
    const boxD = Math.max(0.4, maxZ - minZ);
    const cx = (minX + maxX) / 2;
    const cy = minY + boxH * 0.49;
    const cz = (minZ + maxZ) / 2;
    return { minX, maxX, minY, maxY, minZ, maxZ, boxW, boxH, boxD, cx, cy, cz, isUShape };
  }

  _fitDistanceForBounds(bounds, marginFactor = 1.15) {
    const aspect = Math.max(0.6, this.camera.aspect || 1.5);
    const vFov = (this.camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const distH = (bounds.boxH * 0.5) / Math.tan(vFov / 2);
    const distW = (bounds.boxW * 0.5) / Math.tan(hFov / 2);
    return Math.max(2.1, Math.max(distH, distW) * marginFactor + bounds.boxD * 0.65);
  }

  setCameraPreset(preset, state) {
    this._resize();
    const b = this._computeSceneBounds(state);
    this.target.set(b.cx, b.cy, b.cz);
    const span = Math.max(1.5, b.boxW * 1.05, b.boxD * 0.95);
    const dist = Math.max(2.3, span * 1.28);

    if (preset === 'client') {
      // Студиен кадър „Клиент“: височина на човешко око (~1500 мм), 12–14° фронтално-перспективен ъгъл, 12–15% въздух около кухнята
      const fitDist = this._fitDistanceForBounds(b, 1.15);
      const eyeHeightM = 1.50;
      const cosPhi = Math.max(-0.35, Math.min(0.42, (eyeHeightM - b.cy) / fitDist));
      const phi = Math.acos(cosPhi);
      const theta = b.isUShape ? 0.14 : 0.22; // ~12.6° (или ~8° при П-образна, за да се виждат и двете крила)
      this.spherical = { radius: fitDist, theta, phi };
    } else if (preset === 'iso') {
      this.spherical = b.isUShape
        ? { radius: dist * 1.05, theta: 0.08, phi: 1.38 }
        : { radius: dist, theta: 0.45, phi: 1.18 };
    } else if (preset === 'front') {
      const fitDist = this._fitDistanceForBounds(b, 1.12);
      this.spherical = { radius: fitDist, theta: 0.0, phi: Math.PI / 2 - 0.015 };
    } else if (preset === 'back') {
      this.spherical = { radius: dist, theta: Math.PI, phi: 1.28 };
    } else if (preset === 'top') {
      this.spherical = { radius: dist * 1.15, theta: 0.0, phi: 0.14 };
    } else if (preset === 'side') {
      this.spherical = { radius: dist, theta: Math.PI / 2, phi: 1.35 };
    }
    this._updateCameraPosition();
    this.renderer.render(this.scene, this.camera);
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
    this._resize();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  /**
   * Надежден не-черен WebGL JPEG скрийншот за AI самопроверка:
   * - Временно скрива 3D номерата (#N), затваря врати/разглобяване и кадрира фронтално с 10–12% въздух
   * - Извиква renderer.render(scene, camera) непосредствено преди toDataURL('image/jpeg', quality)
   * - Възстановява предишната камера, етикети и състояние на анимацията.
   */
  captureJpegForAi(state, quality = 0.85) {
    const prevTarget = this.target.clone();
    const prevSpherical = { ...this.spherical };
    const prevOpen = this.currentOpenPct;
    const prevExplode = this.currentExplodePct;

    // 1) Скриваме временно всички 3D етикети (#1, #2...)
    const hiddenLabels = [];
    this.furnitureGroup.traverse(obj => {
      if (obj.userData?.isPartLabel && obj.visible) {
        obj.visible = false;
        hiddenLabels.push(obj);
      }
    });

    // 2) Затваряме временно вратите и разглобения изглед за чист фасаден кадър
    if (prevOpen > 0.5) this._applyDoorAnimation(0);
    if (prevExplode > 0.5) this._applyExplodeAnimation(0, false);

    // 3) Кадрираме фронтално-студийно по bounding box-а на кухнята
    this._resize(true);
    const b = this._computeSceneBounds(state);
    this.target.set(b.cx, b.cy, b.cz);
    const fitDist = this._fitDistanceForBounds(b, 1.12);
    const cosPhi = Math.max(-0.25, Math.min(0.28, (1.48 - b.cy) / fitDist));
    this.spherical = { radius: fitDist, theta: 0.04, phi: Math.acos(cosPhi) };
    this._updateCameraPosition();

    // 4) Непосредствено рендиране преди toDataURL (гарантира не-черен WebGL кадър!)
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/jpeg', quality);

    // 5) Възстановяваме предишното състояние без мигане
    hiddenLabels.forEach(obj => { obj.visible = true; });
    if (prevOpen > 0.5) this._applyDoorAnimation(prevOpen);
    if (prevExplode > 0.5) this._applyExplodeAnimation(prevExplode, false);
    this.target.copy(prevTarget);
    this.spherical = prevSpherical;
    this._updateCameraPosition();
    this.renderer.render(this.scene, this.camera);

    return dataUrl;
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
