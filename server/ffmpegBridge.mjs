import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const PORT = 5174;

function checkFfmpeg() {
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-version'], { timeout: 3000 }, (err) => resolve(!err));
  });
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

const server = http.createServer(async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health' && req.method === 'GET') {
    const ok = await checkFfmpeg();
    res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok, ffmpeg: ok }));
    return;
  }

  if (req.url === '/transcode-mp4' && req.method === 'POST') {
    const ok = await checkFfmpeg();
    if (!ok) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'FFmpeg не найден в PATH' }));
      return;
    }

    const tmpDir = os.tmpdir();
    const id = `rl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const inFile = path.join(tmpDir, `${id}.webm`);
    const outFile = path.join(tmpDir, `${id}.mp4`);

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      fs.writeFileSync(inFile, Buffer.concat(chunks));
      const args = [
        '-y',
        '-i', inFile,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '20',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-movflags', '+faststart',
        outFile
      ];
      execFile('ffmpeg', args, { timeout: 600_000 }, (err) => {
        try { fs.unlinkSync(inFile); } catch {}
        if (err || !fs.existsSync(outFile)) {
          try { fs.unlinkSync(outFile); } catch {}
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Ошибка FFmpeg конвертации' }));
          return;
        }
        const mp4 = fs.readFileSync(outFile);
        try { fs.unlinkSync(outFile); } catch {}
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Disposition': 'attachment; filename="resolvelite_h264.mp4"',
          'Content-Length': mp4.length
        });
        res.end(mp4);
      });
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', async () => {
  const ok = await checkFfmpeg();
  console.log(`[ResolveLite FFmpeg Bridge] http://127.0.0.1:${PORT} | ffmpeg=${ok ? 'OK' : 'NOT FOUND'}`);
});
