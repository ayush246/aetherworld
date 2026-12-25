/** Textures painted on a canvas: lit windows, and the rune circle under shrines and gates. */
import * as THREE from 'three';

/** One window to a cell: frame, glass lit from inside, and here and there a blind half drawn. */
export function windowTexture(): THREE.CanvasTexture {
  const S = 8;
  const cv = document.createElement('canvas');
  cv.width = 64 * S;
  cv.height = 128 * S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, cv.height);
  g.scale(S, S);
  for (let y = 4; y < 128; y += 10) {
    for (let x = 4; x < 64; x += 10) {
      if (Math.random() >= 0.55) continue;
      const [top, low] = Math.random() < 0.8 ? ['#8fe6ff', '#3f9cc4'] : ['#ffe2a0', '#d8923a'];
      const light = g.createLinearGradient(0, y, 0, y + 5);
      light.addColorStop(0, top);
      light.addColorStop(1, low);
      g.globalAlpha = 0.4 + Math.random() * 0.6;
      g.fillStyle = light;
      g.fillRect(x, y, 6, 5);
      g.globalAlpha = 0.75;
      g.fillStyle = '#000';
      if (Math.random() < 0.3) g.fillRect(x, y, 6, 1 + Math.random() * 2.5);
      g.globalAlpha = 1;
      g.fillRect(x + 1.85, y, 0.3, 5);
      g.fillRect(x + 3.85, y, 0.3, 5);
      g.fillRect(x, y + 3.4, 6, 0.25);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let runeTex: THREE.CanvasTexture | null = null;
export function runeTexture(): THREE.CanvasTexture {
  if (runeTex) return runeTex;
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  g.translate(s / 2, s / 2);
  g.strokeStyle = g.fillStyle = '#ffffff';
  g.lineWidth = 6;
  for (const r of [240, 222, 150, 90]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = 4;
  for (const off of [0, Math.PI]) {
    g.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = off + (i / 3) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) g.moveTo(Math.cos(a) * 222, Math.sin(a) * 222);
      else g.lineTo(Math.cos(a) * 222, Math.sin(a) * 222);
    }
    g.stroke();
  }
  g.font = 'bold 26px serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const glyphs = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  for (let i = 0; i < 24; i++) {
    g.save();
    g.rotate((i / 24) * Math.PI * 2);
    g.fillText(glyphs[i], 0, -186);
    g.restore();
  }
  runeTex = new THREE.CanvasTexture(cv);
  runeTex.colorSpace = THREE.SRGBColorSpace;
  return runeTex;
}
