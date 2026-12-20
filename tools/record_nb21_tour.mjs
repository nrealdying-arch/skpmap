// อัดวิดีโอทัวร์อาคาร 21 จากโหมด ?tour=nb21 -> building21_tour.mp4 (1920x1080, H.264 yuv420p, 30fps)
// ใช้: npm i playwright-core   แล้ว   node tools/record_nb21_tour.mjs [--chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"] [--fps 30] [--out building21_tour.mp4]
// ต้องมี ffmpeg ใน PATH ; เพลง: ใช้ bgm.mp3 ในโฟลเดอร์โปรเจกต์ถ้ามี ไม่งั้นใช้ bgm_ambient.wav (สร้างด้วย python tools/make_ambient_bgm.py)
import { chromium } from 'playwright-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const RS = +arg('scale', 1), FPS = +arg('fps', 30), W = 1920, H = 1080, DUR = 75, CHUNK = 15;
const OUT = path.resolve(root, arg('out', 'building21_tour.mp4')), TMP = path.join(root, '.tour_tmp');
const CHROME = arg('chrome', process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/google-chrome');
const THREE_DIR = arg('three', '');   // (ไม่บังคับ) โฟลเดอร์ node_modules/three ในเครื่อง เมื่อเปิด CDN ไม่ได้
fs.mkdirSync(TMP, { recursive: true });
const types = { '.html': 'text/html', '.js': 'application/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(f).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0);
const port = srv.address().port;
let browser, page;
async function openPage() {
browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-dev-shm-usage'].filter(a => process.env.TOUR_GPU ? !/swiftshader/.test(a) : true) });
page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
if (THREE_DIR) await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/**', r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().split('three@0.160.0/')[1].split('?')[0]), contentType: 'application/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
await page.goto(`http://127.0.0.1:${port}/index.html?tour=nb21`);
console.log('กำลังโหลดโมเดล…');
await page.waitForFunction(() => window.__tourFrame && document.getElementById('tourCap'), null, { timeout: 0, polling: 1000 });
await page.waitForTimeout(2000);
}
await openPage();
const PREVIEW = arg('preview', '');   // เช่น --preview 5,30,55 = บันทึกภาพนิ่งตรวจก่อนอัดจริง
if (PREVIEW) {
  const t0 = Date.now();
  for (const t of PREVIEW.split(',').map(Number)) { const u = await page.evaluate(([x, rs]) => window.__tourFrame(x, 1920, 1080, 0.92, rs), [t, RS]); fs.writeFileSync(path.join(TMP, `preview_${t}.jpg`), Buffer.from(u.slice(u.indexOf(',') + 1), 'base64')); }
  console.log('preview ms/frame', (Date.now() - t0) / PREVIEW.split(',').length); await browser.close(); srv.close(); process.exit(0);
}
const total = Math.round(DUR * FPS), parts = [];
for (let c0 = 0; c0 < total; c0 += CHUNK * FPS) {
  const c1 = Math.min(total, c0 + CHUNK * FPS), name = path.join(TMP, `part_${String(parts.length).padStart(2, '0')}.mp4`);
  parts.push(name); if (fs.existsSync(name)) { console.log('ข้าม (มีแล้ว)', name); continue; }
  for (let attempt = 1; ; attempt++) {
  let ff = null;
  try {
  const tmp = name.replace(/\.mp4$/, '.tmp.mp4');
  ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = c0; f < c1; f++) {
    const url = await page.evaluate(([t, rs]) => window.__tourFrame(t, 1920, 1080, 0.92, rs), [f / FPS, RS]);
    const buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((f - c0) % FPS === 0) process.stdout.write(`\rเฟรม ${f}/${total} (${((Date.now() - t0) / Math.max(1, f - c0 + 1)).toFixed(0)} ms/เฟรม)   `);
  }
  ff.stdin.end(); const code = await new Promise(r => ff.on('close', r));
  if (code !== 0) throw new Error('ffmpeg ล้มเหลว ' + name); fs.renameSync(tmp, name);
  break;
  } catch (e) {   // หน้าเว็บ/WebGL ล่ม (หน่วยความจำไม่พอ) -> เปิดหน้าใหม่แล้วอัดช่วงนี้ซ้ำ
    console.error('\nอัดช่วง', name, 'ไม่สำเร็จ:', e.message, '-> เปิดหน้าใหม่ (ครั้งที่', attempt, ')');
    try { ff && ff.kill('SIGKILL'); } catch (e3) {}
    if (attempt >= 4) throw e;
    try { await browser.close(); } catch (e2) {}
    await openPage();
  }
  }
}
await browser.close(); srv.close();
fs.writeFileSync(path.join(TMP, 'list.txt'), parts.map(p => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
const video = path.join(TMP, 'video.mp4');
spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(TMP, 'list.txt'), '-c', 'copy', video], { stdio: 'inherit' });
let bgm = path.join(root, 'bgm.mp3'); if (!fs.existsSync(bgm)) bgm = path.join(root, 'bgm_ambient.wav');
if (fs.existsSync(bgm)) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-stream_loop', '-1', '-i', bgm, '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
    '-af', `volume=0.55,afade=t=in:st=0:d=2.5,afade=t=out:st=${DUR - 4}:d=4`, '-c:a', 'aac', '-b:a', '192k', '-t', String(DUR), '-movflags', '+faststart', OUT], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ใส่เพลงไม่สำเร็จ');
} else fs.copyFileSync(video, OUT);
console.log('\nเสร็จแล้ว:', OUT, '\nเพลงที่ใช้:', fs.existsSync(bgm) ? bgm : '(ไม่มี)');
