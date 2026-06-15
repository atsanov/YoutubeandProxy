const express = require('express');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { parseStringPromise } = require('xml2js');

const app = express();

const DL_DIR = '/mnt/usb/downloads';
const PORT = 3002;
const YTDLP = '/home/atsanov/.local/bin/yt-dlp';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sessionFiles = [];

// 起動時にダウンロードディレクトリをクリーンアップ
fs.readdirSync(DL_DIR).forEach(f => {
  try { fs.unlinkSync(path.join(DL_DIR, f)); } catch(e) {}
});

function scheduleDelete(filePath, filename) {
  setTimeout(() => {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    const idx = sessionFiles.findIndex(f => f.filename === filename);
    if (idx !== -1) sessionFiles.splice(idx, 1);
  }, 3600000);
}

app.get('/', (req, res) => {
  sessionFiles.length = 0;
  fs.readdirSync(DL_DIR).forEach(f => {
    try { fs.unlinkSync(path.join(DL_DIR, f)); } catch(e) {}
  });
  res.sendFile(path.join(__dirname, 'public', 'splash.html'));
});

app.post('/download', (req, res) => {
  const { url, quality } = req.body;
  if (url === undefined || url === '') return res.json({ ok: false, message: 'URLが必要です' });
  const height = quality || '720';
  const isNico = url.includes('nicovideo.jp') || url.includes('nico.ms');
  const fmt = isNico ? 'bestvideo[height<=' + height + ']+bestaudio/best[height<=' + height + ']/best' : 'bestvideo[height<=' + height + '][ext=mp4]+bestaudio[ext=m4a]/best[height<=' + height + '][ext=mp4]/best';
  const args = ['-f', fmt, '--merge-output-format', 'mp4', '--concurrent-fragments', '4', '--no-playlist', '--cookies', '/mnt/usb/ytdl/cookies.txt', '-o', path.join(DL_DIR, '%(title)s.%(ext)s'), url];
  const beforeFiles = new Set(fs.readdirSync(DL_DIR));
  
  execFile(YTDLP, args, { timeout: 600000 }, (err, stdout, stderr) => {
    if (err) return res.json({ ok: false, message: stderr || err.message });
    const newFiles = fs.readdirSync(DL_DIR).filter(f => !beforeFiles.has(f));
    newFiles.forEach(filename => {
      const fp = path.join(DL_DIR, filename);
      const stat = fs.statSync(fp);
      const sizeMB = (stat.size / 1024 / 1024).toFixed(1) + ' MB';
      sessionFiles.push({ filename, size: sizeMB });
      scheduleDelete(fp, filename);
    });
    res.json({ ok: true });
  });
});

// 重複していた /main を統合（元々の指定に合わせて index.html にしています。splash の場合は書き換えてください）
app.get('/main', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});


app.get('/games/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'index.html'));
});

app.get('/games/play', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'games', 'play.html'));
});

app.use('/games', express.static(path.join(__dirname, 'public', 'games')));

app.get('/files', (req, res) => res.json(sessionFiles));

app.get('/dl/:file', (req, res) => {
  const fp = path.join(DL_DIR, req.params.file);
  if (fs.existsSync(fp) === false) return res.status(404).send('Not found');
  res.download(fp);
});

app.get('/fetch-article', (req, res) => {
  const url = req.query.url;
  if (!url || !url.includes('sputniknews.jp')) return res.status(400).json({ error: 'invalid url' });
  
  https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => {
    let data = '';
    r.on('data', chunk => data += chunk);
    r.on('end', () => {
      const titleMatch = data.match(/<div[^>]*class="[^"]*article__title[^"]*"[^>]*>(.*?)<\/div>/s);
      const bodyMatches = [...data.matchAll(/<div[^>]*class="[^"]*article__text[^"]*"[^>]*>(.*?)<\/div>/gs)];
      const body = bodyMatches.map(m => m[1].replace(/<[^>]+>/g, '').trim()).filter(t => t.length > 10).join('\n\n');
      const imgMatch = data.match(/<img[^>]*src="(https:\/\/cdn[^"]+\.jpg[^"]*)"[^>]*>/);
      
      res.json({
        title: titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : '',
        body: body || '',
        img: imgMatch ? imgMatch[1] : null
      });
    });
  }).on('error', () => res.json({ error: 'fetch failed' }));
});

app.get('/sputnik-rss', (req, res) => {
  https.get('https://sputniknews.jp/export/rss2/archive/index.xml', (r) => {
    let data = '';
    r.on('data', chunk => data += chunk);
    r.on('end', async () => {
      try {
        const result = await parseStringPromise(data);
        const items = result.rss.channel[0].item.slice(0, 15).map(item => ({
          title: item.title[0].replace(/【|】/g, '').trim(),
          desc: item.description[0] || '',
          link: item.link[0],
          date: item.pubDate ? item.pubDate[0] : '',
          img: item.enclosure ? item.enclosure[0].$.url : null
        }));
        res.json(items);
      } catch(e) {
        res.json([]);
      }
    });
  }).on('error', () => res.json([]));
});

app.listen(PORT, () => console.log('YT-DL起動 http://localhost:' + PORT));
