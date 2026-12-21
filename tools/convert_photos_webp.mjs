// ใช้: node tools/convert_photos_webp.mjs photo  — แปลง jpg/png เป็น WebP กว้างไม่เกิน 1280px quality 78 (ภาพที่ใช้เป็น texture ป้ายคงความละเอียด quality 92) แล้วลบไฟล์เดิม
import sharp from 'sharp'; import fs from 'fs'; import path from 'path';
const root = process.argv[2]; const TEX = new Set(['skp_logo.png','sign_chokularb.png','sign_1210.png','school_sign_front.png']);
let before = 0, after = 0, n = 0;
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of walk(root)) {
  if (!/\.(jpe?g|png)$/i.test(f)) continue;
  const base = path.basename(f), isTex = TEX.has(base);
  let p = sharp(f, { failOn: 'none' }).rotate(); const m = await sharp(f).metadata();
  if (!isTex && m.width > 1280) p = p.resize({ width: 1280, withoutEnlargement: true });
  const out = f.replace(/\.(jpe?g|png)$/i, '.webp');
  await p.webp(isTex ? { quality: 92, alphaQuality: 100, smartSubsample: true, effort: 6 } : { quality: 78, effort: 5 }).toFile(out);
  before += fs.statSync(f).size; after += fs.statSync(out).size; n++; fs.unlinkSync(f);
}
console.log(n, 'files', (before/1048576).toFixed(1), 'MB ->', (after/1048576).toFixed(1), 'MB');
