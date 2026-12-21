// ใช้: node tools/optimize_glb.mjs model_src/x.glb model/x.glb  (ต้องติดตั้ง @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp)
// ย่อ texture (ป้าย/ตัวหนังสือ ≤1024px, อื่น ๆ ≤512px) -> WebP, ลดสามเหลี่ยมเฟอร์นิเจอร์ instanced ที่ซ้ำจำนวนมาก (ไม่แตะ WALK_/WALL_), dedup/prune, บีบอัด Meshopt โดยคง quantization/ตำแหน่งโหนดเดิม
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, reorder, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp'; import fs from 'fs'; import path from 'path';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const SIGN_RE = /Sign|Text|Letter|Plaque|Board|Poster|Logo|Emblem|Name|Backdrop|Label|Banner|Portrait|Photo|Picture|Frame|Number|Menu|Map|Notice|Sticker|Clock|Screen|Display|Flag|Award|Trophy|Cert/i;
const [src, dst] = process.argv.slice(2);
const log = {};
const doc = await io.read(src); const root = doc.getRoot();
doc.createExtension(EXTTextureWebP).setRequired(true);
// 1) simplify heavy instanced furniture/door meshes (never WALK_/WALL_)
const done = new Set(); let triBefore = 0, triAfter = 0;
const triCount = p => (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
for (const n of root.listNodes()) {
  const m = n.getMesh(); if (!m || done.has(m)) continue;
  const ig = n.getExtension('EXT_mesh_gpu_instancing'); const k = ig ? ig.listAttributes()[0].getCount() : 1;
  if (process.env.NOSIMP || !/^(FURN|DOOR)_/.test(n.getName()) || k < 20) continue;
  // skip mesh if also used by a WALK/WALL node
  if (m.listParents().some(p => p.propertyType === 'Node' && /^(WALK|WALL)_/.test(p.getName()))) continue;
  done.add(m);
  let ms = 0; { const sa = ig.getAttribute('SCALE'); const v = []; if (sa) for (let i = 0; i < sa.getCount(); i++) { sa.getElement(i, v); ms = Math.max(ms, ...v.map(Math.abs)); } else ms = 1; }
  const err = ms * 2 <= 3.2 ? 0.03 : 0.008;
  for (const p of m.listPrimitives()) { if (p.getMode() !== 4) continue; const t0 = triCount(p); if (t0 < 40) continue;
    triBefore += t0 * k;
    const backup = {}; for (const s of p.listSemantics()) backup[s] = p.getAttribute(s); const bIdx = p.getIndices().clone();
    simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: 0.5, error: err, lockBorder: false });
    const t1 = triCount(p), vc = p.getAttribute('POSITION').getCount();
    if (t1 < 4 || vc < 4 || t1 > t0 * 0.9) { for (const s in backup) p.setAttribute(s, backup[s]); p.setIndices(bIdx); } else bIdx.dispose();
    triAfter += triCount(p) * k; }
}
function weldPrimitive_(p) { /* positions already welded by earlier pipeline */ }
log.simplifiedTris = [Math.round(triBefore), Math.round(triAfter)];
// 2) textures: resize (signs 1024, others 512) + WebP
const usage = new Map();
for (const mat of root.listMaterials()) {
  const owners = []; for (const prim of mat.listParents()) if (prim.propertyType === 'Primitive') for (const mesh of prim.listParents()) if (mesh.propertyType === 'Mesh') for (const nd of mesh.listParents()) if (nd.propertyType === 'Node') owners.push(nd.getName());
  for (const [slot, fn] of [['base','getBaseColorTexture'],['normal','getNormalTexture'],['mr','getMetallicRoughnessTexture'],['emis','getEmissiveTexture'],['occ','getOcclusionTexture']]) {
    const t = mat[fn](); if (!t) continue; let u = usage.get(t); if (!u) usage.set(t, u = { slots: new Set(), names: [] });
    u.slots.add(slot); u.names.push(mat.getName(), ...owners); }
}
log.tex = [];
for (const t of root.listTextures()) {
  const img = t.getImage(); if (!img) continue; const u = usage.get(t) || { slots: new Set(['base']), names: [] };
  const sign = u.names.some(s => SIGN_RE.test(s || '')) ; const normal = u.slots.has('normal');
  const max = (sign || normal) ? 1024 : 512;
  const meta = await sharp(img).metadata(); let alpha = false;
  if (meta.hasAlpha) { const st = await sharp(img).stats(); alpha = st.channels[3] && st.channels[3].min < 255; }
  let pipe = sharp(img); if (Math.max(meta.width, meta.height) > max) pipe = pipe.resize({ width: max, height: max, fit: 'inside', kernel: 'lanczos3' });
  if (!alpha && meta.hasAlpha) pipe = pipe.removeAlpha();
  const out = await pipe.webp(normal ? { quality: 92, smartSubsample: true } : sign ? { quality: 90, smartSubsample: true, alphaQuality: 100, effort: 5 } : { quality: 80, alphaQuality: 90, effort: 5 }).toBuffer();
  const om = await sharp(out).metadata();
  if (out.length >= img.byteLength && om.width === meta.width) { log.tex.push({ n: t.getName() || '', kept: true, kb: Math.round(img.byteLength/1024) }); continue; }
  t.setImage(new Uint8Array(out)).setMimeType('image/webp'); if (t.getURI()) t.setURI(t.getURI().replace(/\.(png|jpe?g)$/i, '.webp'));
  log.tex.push({ n: t.getName() || '', from: `${meta.width}x${meta.height}`, to: `${om.width}x${om.height}`, kb: [Math.round(img.byteLength/1024), Math.round(out.length/1024)], sign, alpha });
}
{ const buf = root.listBuffers()[0]; for (const a of root.listAccessors()) if (!a.getBuffer()) a.setBuffer(buf); }
await doc.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
  prune({ keepLeaves: true, keepAttributes: true, keepIndices: true, keepSolidTextures: true, keepExtras: true, propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE, PropertyType.MATERIAL, PropertyType.MESH, PropertyType.SAMPLER, PropertyType.BUFFER] }),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  prune({ keepLeaves: true, keepAttributes: true, keepIndices: true, keepSolidTextures: true, keepExtras: true, propertyTypes: [PropertyType.ACCESSOR, PropertyType.PRIMITIVE] }),
);
{ const buf = root.listBuffers()[0]; for (const a of root.listAccessors()) if (!a.getBuffer()) a.setBuffer(buf); }
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(dst, doc);
log.kb = [Math.round(fs.statSync(src).size/1024), Math.round(fs.statSync(dst).size/1024)];
console.log(path.basename(src), JSON.stringify({ kb: log.kb, tris: log.simplifiedTris, tex: log.tex.length }));
fs.writeFileSync(dst + '.log.json', JSON.stringify(log, null, 1));
