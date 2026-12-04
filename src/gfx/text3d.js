// Large 3D letters without a font file: the text is drawn to a canvas and
// stacked as alpha-tested layers, giving solid extruded letters with a
// bevelled, metallic front face and darker sides.
import * as THREE from 'three';

export function makeText3D(text, { color = '#ffd36a', edge = '#5a3400', height = 0.32, depth = 0.09, layers = 14, glow = 1.6 } = {}) {
  const fontPx = 140;
  const pad = 30;
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = `900 ${fontPx}px Cinzel, Georgia, 'Times New Roman', serif`;
  g.font = font;
  const w = Math.min(4096, Math.ceil(g.measureText(text).width) + pad * 2);
  c.width = w; c.height = fontPx + pad * 2;
  const draw = (fill, stroke) => {
    g.clearRect(0, 0, c.width, c.height);
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (stroke) { g.lineWidth = 10; g.lineJoin = 'round'; g.strokeStyle = stroke; g.strokeText(text, c.width / 2, c.height / 2 + 6); }
    g.fillStyle = fill;
    g.fillText(text, c.width / 2, c.height / 2 + 6);
  };
  // Front face: vertical metallic gradient.
  const grd = g.createLinearGradient(0, pad, 0, c.height - pad);
  const col = new THREE.Color(color);
  const light = col.clone().lerp(new THREE.Color(1, 1, 1), 0.65).getStyle();
  const dark = col.clone().multiplyScalar(0.55).getStyle();
  grd.addColorStop(0, light);
  grd.addColorStop(0.45, color);
  grd.addColorStop(0.55, dark);
  grd.addColorStop(1, color);
  draw(grd, edge);
  const front = new THREE.CanvasTexture(c);
  front.colorSpace = THREE.SRGBColorSpace;
  front.anisotropy = 8;
  const c2 = document.createElement('canvas');
  c2.width = c.width; c2.height = c.height;
  const g2 = c2.getContext('2d');
  g2.drawImage(c, 0, 0);
  g2.globalCompositeOperation = 'source-in';
  g2.fillStyle = edge;
  g2.fillRect(0, 0, c2.width, c2.height);
  const side = new THREE.CanvasTexture(c2);
  side.colorSpace = THREE.SRGBColorSpace;
  const aspect = c.width / c.height;
  const geo = new THREE.PlaneGeometry(height * aspect * 1.0, height * (c.height / fontPx) * 0.72);
  const group = new THREE.Group();
  const frontMat = new THREE.MeshBasicMaterial({ map: front, transparent: true, alphaTest: 0.5, color: new THREE.Color(glow, glow, glow), side: THREE.DoubleSide });
  const sideMat = new THREE.MeshBasicMaterial({ map: side, transparent: true, alphaTest: 0.5, color: new THREE.Color(0.55, 0.5, 0.45) });
  for (let i = 0; i < layers; i++) {
    const m = new THREE.Mesh(geo, i === layers - 1 ? frontMat : sideMat);
    m.position.z = (i / (layers - 1)) * depth - depth;
    group.add(m);
  }
  group.userData.width = height * aspect;
  return {
    group,
    dispose() { geo.dispose(); front.dispose(); side.dispose(); frontMat.dispose(); sideMat.dispose(); },
    setOpacity(o) { frontMat.opacity = o; sideMat.opacity = o; frontMat.alphaTest = sideMat.alphaTest = o < 1 ? 0.01 : 0.5; },
  };
}
