const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const bcrypt = require('bcrypt');
const Database = require('better-sqlite3');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const SESSION_SECRET = process.env.SESSION_SECRET || 'pixelcraft-secret-key-change-in-production';
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, 'uploads');
const OUTPUT_DIR = process.env.OUTPUT_DIR || path.join(__dirname, 'output');

const app = express();

app.set('trust proxy', 1);

app.use(session({
  store: new FileStore({ path: path.join(DATA_DIR, 'sessions') }),
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax'
  }
}));

app.use(cors({
  origin: true,
  credentials: true
}));
app.use(express.json());
app.use(express.static('public'));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/app', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'app.html'));
});

app.use('/output', express.static(OUTPUT_DIR));
app.use('/uploads', express.static(UPLOADS_DIR));

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(path.join(DATA_DIR, 'sessions'))) fs.mkdirSync(path.join(DATA_DIR, 'sessions'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'app.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    original_name TEXT NOT NULL,
    copies_count INTEGER NOT NULL,
    output_size INTEGER NOT NULL,
    format TEXT NOT NULL,
    remove_bg INTEGER NOT NULL,
    white_canvas INTEGER NOT NULL,
    results TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )
`);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPEG, PNG, WEBP, and HEIC are allowed.'));
    }
  }
});

const logoUpload = multer({
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid logo file type. Only PNG, JPEG, and WEBP are allowed.'));
    }
  }
});

const logoDir = path.join(__dirname, 'logos');
if (!fs.existsSync(logoDir)) fs.mkdirSync(logoDir, { recursive: true });

const logoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, logoDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `logo_${uuidv4()}.png`;
    cb(null, uniqueName);
  }
});

const logoSave = multer({ storage: logoStorage });

function hslToHex(h, s, l) {
  l /= 100;
  const a = s * Math.min(l, 1 - l) / 100;
  const f = n => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function getLightColors(count) {
  const colors = [];
  const usedColors = new Set();
  
  for (let i = 0; i < count; i++) {
    const hue = (i * 137.508) % 360;
    const saturation = 45 + Math.floor(Math.random() * 25);
    const lightness = 80 + Math.floor(Math.random() * 10);
    const color = hslToHex(hue, saturation, lightness).toUpperCase();
    
    let attempts = 0;
    let finalColor = color;
    while (usedColors.has(finalColor) && attempts < 200) {
      const h = (hue + attempts * 17 + Math.floor(Math.random() * 10)) % 360;
      finalColor = hslToHex(h, saturation, lightness).toUpperCase();
      attempts++;
    }
    
    usedColors.add(finalColor);
    colors.push(finalColor);
  }
  
  return colors;
}

async function tryRemoveBackground(inputPath) {
  try {
    const metadata = await sharp(inputPath).metadata();
    const { width, height, channels } = metadata;
    const sampleChannels = channels || 3;
    console.log('BG removal: input size', width, 'x', height, 'channels', channels);
    
    const resizeTo = Math.min(500, Math.max(width, height));
    const aspectRatio = width / height;
    let rw, rh;
    if (aspectRatio > 1) {
      rw = resizeTo;
      rh = Math.round(resizeTo / aspectRatio);
    } else {
      rh = resizeTo;
      rw = Math.round(resizeTo * aspectRatio);
    }
    
    const rawData = await sharp(inputPath)
      .resize(rw, rh, { fit: 'fill' })
      .raw()
      .toBuffer();
    
    const totalPixels = rawData.length / sampleChannels;
    
    const edgeWidth = 2;
    const edgePixels = [];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        if (y < edgeWidth || y >= rh - edgeWidth || x < edgeWidth || x >= rw - edgeWidth) {
          const idx = (y * rw + x) * sampleChannels;
          edgePixels.push({
            r: rawData[idx],
            g: rawData[idx + 1],
            b: rawData[idx + 2]
          });
        }
      }
    }
    
    const colorBuckets = {};
    edgePixels.forEach(p => {
      const bucketSize = 8;
      const key = `${Math.round(p.r / bucketSize) * bucketSize},${Math.round(p.g / bucketSize) * bucketSize},${Math.round(p.b / bucketSize) * bucketSize}`;
      colorBuckets[key] = (colorBuckets[key] || 0) + 1;
    });
    
    let dominantColor = null;
    let maxCount = 0;
    for (const [key, count] of Object.entries(colorBuckets)) {
      if (count > maxCount) {
        maxCount = count;
        dominantColor = key.split(',').map(Number);
      }
    }
    
    if (!dominantColor) {
      dominantColor = [240, 240, 240];
    }
    
    const avgR = dominantColor[0];
    const avgG = dominantColor[1];
    const avgB = dominantColor[2];
    
    const tolerance = 25;
    
    const visited = new Uint8Array(rw * rh);
    const transparent = new Uint8Array(rw * rh);
    const queue = [];
    
    const corners = [[0, 0], [rw - 1, 0], [0, rh - 1], [rw - 1, rh - 1]];
    for (const [cx, cy] of corners) {
      const idx = cy * rw + cx;
      if (!visited[idx]) {
        visited[idx] = 1;
        const pixIdx = idx * sampleChannels;
        const r = rawData[pixIdx];
        const g = rawData[pixIdx + 1];
        const b = rawData[pixIdx + 2];
        const dist = Math.sqrt(
          Math.pow(r - avgR, 2) +
          Math.pow(g - avgG, 2) +
          Math.pow(b - avgB, 2)
        );
        if (dist < tolerance) {
          transparent[idx] = 1;
          queue.push([cx, cy]);
        }
      }
    }
    
    const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    while (queue.length > 0) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < rw && ny >= 0 && ny < rh) {
          const nIdx = ny * rw + nx;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            const pixIdx = nIdx * sampleChannels;
            const r = rawData[pixIdx];
            const g = rawData[pixIdx + 1];
            const b = rawData[pixIdx + 2];
            const dist = Math.sqrt(
              Math.pow(r - avgR, 2) +
              Math.pow(g - avgG, 2) +
              Math.pow(b - avgB, 2)
            );
            if (dist < tolerance) {
              transparent[nIdx] = 1;
              queue.push([nx, ny]);
            }
          }
        }
      }
    }
    
    const centerStartX = Math.floor(rw * 0.25);
    const centerEndX = Math.floor(rw * 0.75);
    const centerStartY = Math.floor(rh * 0.25);
    const centerEndY = Math.floor(rh * 0.75);
    
    
    const pixels = [];
    let transparentCount = 0;
    for (let i = 0; i < totalPixels; i++) {
      if (transparent[i]) {
        pixels.push(0, 0, 0, 0);
        transparentCount++;
      } else {
        const pixIdx = i * sampleChannels;
        pixels.push(rawData[pixIdx], rawData[pixIdx + 1], rawData[pixIdx + 2], 255);
      }
    }
    
    const buffer = Buffer.from(pixels);
    return await sharp(buffer, {
      raw: { width: rw, height: rh, channels: 4 }
    }).png().toBuffer();
  } catch (error) {
    console.error('Local background removal error:', error);
    return await sharp(inputPath).png().toBuffer();
  }
}

async function processImage(imagePath, bgColor, outputPath, size = 1000, format = 'jpeg', removeBg = true, logos = [], overlayText = '') {
  try {
    let processedBuffer;
    
    if (removeBg) {
      processedBuffer = await tryRemoveBackground(imagePath);
    } else {
      processedBuffer = await sharp(imagePath).png().toBuffer();
    }
    
    const tempPath = path.join(UPLOADS_DIR, `temp_${uuidv4()}.png`);
    fs.writeFileSync(tempPath, processedBuffer);
    
    const img = await sharp(tempPath).metadata();
    const { width, height } = img;
    
    const scale = Math.min(size / width, size / height);
    const newWidth = Math.round(width * scale);
    const newHeight = Math.round(height * scale);
    
    const resized = await sharp(tempPath)
      .resize(newWidth, newHeight, { fit: 'inside' })
      .toBuffer();
    
    const finalComposites = [{
      input: resized,
      gravity: 'center'
    }];
    
    const overlayComposites = await buildOverlayComposites(size, logos, overlayText, bgColor);
    finalComposites.push(...overlayComposites);
    
    const createOptions = {
      create: {
        width: size,
        height: size,
        channels: 4,
        background: bgColor
      }
    };
    
    const result = await sharp(createOptions).composite(finalComposites);
    
    if (format === 'png') {
      await result.png().toFile(outputPath);
    } else if (format === 'webp') {
      await result.webp({ quality: 92 }).toFile(outputPath);
    } else {
      await result.jpeg({ quality: 92 }).toFile(outputPath);
    }
    
    fs.unlinkSync(tempPath);
    return outputPath;
  } catch (error) {
    console.error('Processing error:', error);
    
    const fallbackBuffer = await sharp(imagePath)
      .resize(size, size, { fit: 'inside' })
      .toBuffer();
    
    const fallbackComposites = [{ input: fallbackBuffer, gravity: 'center' }];
    const overlayComposites = await buildOverlayComposites(size, logos, overlayText, bgColor);
    const allComposites = [...fallbackComposites, ...overlayComposites];
    
    const fallback = await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: bgColor
      }
    }).composite(allComposites);
    
    await fallback.toFormat(format, { quality: 92 }).toFile(outputPath);
    return outputPath;
  }
}

async function removeLogoBackground(logoBuffer) {
  try {
    const metadata = await sharp(logoBuffer).metadata();
    const { width, height, channels } = metadata;
    const sampleChannels = channels || 3;
    
    const rawData = await sharp(logoBuffer)
      .resize(Math.min(200, Math.max(width, height)), Math.min(200, Math.max(width, height)), { fit: 'fill' })
      .raw()
      .toBuffer();
    
    const rw = Math.min(200, Math.max(width, height));
    const rh = Math.min(200, Math.max(width, height));
    
    const edgeWidth = 2;
    const edgePixels = [];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        if (y < edgeWidth || y >= rh - edgeWidth || x < edgeWidth || x >= rw - edgeWidth) {
          const idx = (y * rw + x) * sampleChannels;
          edgePixels.push({
            r: rawData[idx],
            g: rawData[idx + 1],
            b: rawData[idx + 2]
          });
        }
      }
    }
    
    const colorBuckets = {};
    edgePixels.forEach(p => {
      const bucketSize = 16;
      const key = `${Math.round(p.r / bucketSize) * bucketSize},${Math.round(p.g / bucketSize) * bucketSize},${Math.round(p.b / bucketSize) * bucketSize}`;
      colorBuckets[key] = (colorBuckets[key] || 0) + 1;
    });
    
    let dominantColor = [240, 240, 240];
    let maxCount = 0;
    for (const [key, count] of Object.entries(colorBuckets)) {
      if (count > maxCount) {
        maxCount = count;
        dominantColor = key.split(',').map(Number);
      }
    }
    
    const tolerance = 30;
    const originalRaw = await sharp(logoBuffer).raw().toBuffer();
    const pixels = [];
    
    for (let i = 0; i < originalRaw.length; i += sampleChannels) {
      const r = originalRaw[i];
      const g = originalRaw[i + 1];
      const b = originalRaw[i + 2];
      const a = sampleChannels === 4 ? originalRaw[i + 3] : 255;
      
      const dist = Math.sqrt(
        Math.pow(r - dominantColor[0], 2) +
        Math.pow(g - dominantColor[1], 2) +
        Math.pow(b - dominantColor[2], 2)
      );
      
      if (dist < tolerance) {
        pixels.push(0, 0, 0, 0);
      } else {
        pixels.push(r, g, b, 255);
      }
    }
    
    const buffer = Buffer.from(pixels);
    return await sharp(buffer, {
      raw: { width: width, height: height, channels: 4 }
    }).png().toBuffer();
  } catch (error) {
    console.error('Logo background removal error:', error);
    return logoBuffer;
  }
}

async function buildOverlayComposites(size, logos, overlayText, bgColor) {
  const composites = [];
  
  if (logos && logos.length > 0) {
    const logoSize = Math.round(size * 0.12);
    const margin = Math.round(size * 0.03);
    let logoX = size - logoSize - margin;
    let logoY = margin;
    
    for (let i = 0; i < logos.length; i++) {
      const logoPath = logos[i];
      if (fs.existsSync(logoPath)) {
        try {
          let logoBuffer = await sharp(logoPath)
            .resize(logoSize, logoSize, { fit: 'inside' })
            .png()
            .toBuffer();
          
          logoBuffer = await removeLogoBackground(logoBuffer);
          
          const logoWithBg = await sharp({
            create: {
              width: logoSize,
              height: logoSize,
              channels: 4,
              background: bgColor || { r: 0, g: 0, b: 0, alpha: 0 }
            }
          })
          .composite([{
            input: logoBuffer,
            gravity: 'center'
          }])
          .png()
          .toBuffer();
          
          composites.push({
            input: logoWithBg,
            top: logoY,
            left: logoX
          });
          logoX -= logoSize + margin;
          if (logoX < 0) {
            logoX = size - logoSize - margin;
            logoY += logoSize + margin;
          }
        } catch (e) {
          console.error('Error processing logo:', e);
        }
      }
    }
  }
  
  if (overlayText && overlayText.trim()) {
    const fontSize = Math.round(size * 0.04);
    const textWidth = overlayText.length * fontSize * 0.65;
    const textHeight = fontSize * 1.4;
    const maxX = Math.max(10, size - textWidth - 20);
    const maxY = Math.max(10, size - textHeight - 20);
    const randomX = Math.max(10, Math.floor(Math.random() * maxX));
    const randomY = Math.max(textHeight, Math.floor(Math.random() * maxY));
    
    const textSvg = `<svg width="${textWidth + 20}" height="${textHeight + 10}" xmlns="http://www.w3.org/2000/svg">
      <text x="10" y="${fontSize + 5}" font-family="Arial, sans-serif" font-size="${fontSize}px" font-weight="bold" fill="rgba(0,0,0,0.3)">${overlayText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}</text>
    </svg>`;
    
    const textBuffer = await sharp(Buffer.from(textSvg)).png().toBuffer();
    
    composites.push({
      input: textBuffer,
      top: randomY,
      left: randomX
    });
  }
  
  return composites;
}
function requireAuth(req, res, next) {
  if (req.session && req.session.userId) {
    next();
  } else {
    res.status(401).json({ error: 'Please sign in to continue' });
  }
}

app.post('/api/signup', async (req, res) => {
  try {
    const { email, password, name } = req.body;
    
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Email, password, and name are required' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const result = db.prepare('INSERT INTO users (email, password, name) VALUES (?, ?, ?)').run(email, hashedPassword, name);
    
    req.session.userId = result.lastInsertRowid;
    req.session.userEmail = email;
    req.session.userName = name;
    
    res.json({ success: true, user: { id: result.lastInsertRowid, email, name } });
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed')) {
      return res.status(400).json({ error: 'Email already registered' });
    }
    console.error('Signup error:', error);
    res.status(500).json({ error: 'Signup failed' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    
    const valid = await bcrypt.compare(password, user.password);
    
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    
    req.session.userId = user.id;
    req.session.userEmail = user.email;
    req.session.userName = user.name;
    
    res.json({ success: true, user: { id: user.id, email: user.email, name: user.name } });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

app.get('/api/me', (req, res) => {
  if (req.session && req.session.userId) {
    res.json({ 
      authenticated: true, 
      user: { 
        id: req.session.userId, 
        email: req.session.userEmail, 
        name: req.session.userName 
      } 
    });
  } else {
    res.json({ authenticated: false });
  }
});

app.get('/api/history', requireAuth, (req, res) => {
  try {
    const history = db.prepare('SELECT * FROM history WHERE user_id = ? ORDER BY created_at DESC').all(req.session.userId);
    res.json({ history });
  } catch (error) {
    console.error('History error:', error);
    res.status(500).json({ error: 'Failed to load history' });
  }
});

app.delete('/api/history', requireAuth, (req, res) => {
  try {
    const { ids } = req.body;
    
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No history items selected' });
    }
    
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM history WHERE id IN (${placeholders})`).run(...ids);
    
    res.json({ success: true });
  } catch (error) {
    console.error('Delete history error:', error);
    res.status(500).json({ error: 'Failed to delete history' });
  }
});

app.post('/upload-logos', requireAuth, logoSave.array('logos', 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No logos uploaded' });
    }
    
    const logoPaths = [];
    for (const file of req.files) {
      const inputPath = path.join(logoDir, file.filename);
      const pngName = `logo_${uuidv4()}.png`;
      const pngPath = path.join(logoDir, pngName);
      await sharp(inputPath).png().toFile(pngPath);
      fs.unlinkSync(inputPath);
      logoPaths.push(`/logos/${pngName}`);
    }
    
    res.json({ success: true, logos: logoPaths });
  } catch (error) {
    console.error('Logo upload error:', error);
    res.status(500).json({ error: 'Logo upload failed' });
  }
});

app.use('/logos', express.static(logoDir));


app.post('/upload', requireAuth, upload.array('images', 20), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No images uploaded' });
    }

    const copiesPerImage = Math.max(1, Math.min(10, parseInt(req.body.copies) || 1));
    const outputSize = Math.max(100, Math.min(3000, parseInt(req.body.size) || 1000));
    const outputFormat = (req.body.format || 'jpeg').toLowerCase();
    const removeBg = req.body.removeBg !== 'false';
    const overlayText = (req.body.overlayText || '').trim();

    const logoPaths = (Array.isArray(req.body.logos) ? req.body.logos : (req.body.logos || '').split(',')).filter(Boolean).map(p => {
      if (p.startsWith('/logos/')) {
        return path.join(logoDir, path.basename(p));
      }
      return p;
    });

    const results = [];
    const totalCopies = req.files.length * copiesPerImage;
    const allColors = getLightColors(totalCopies);
    let colorIndex = 0;

    const validFormats = ['jpeg', 'jpg', 'png', 'webp'];
    const format = validFormats.includes(outputFormat) ? outputFormat : 'jpeg';
    const ext = format === 'jpeg' ? 'jpg' : format;

    for (const file of req.files) {
      if (!file || !file.path) {
        continue;
      }

      const imageId = uuidv4();
      const imageCopies = [];

      for (let i = 0; i < copiesPerImage; i++) {
        const color = allColors[colorIndex] || '#FFFFFF';
        colorIndex++;

        const outputFilename = `${imageId}_copy${i + 1}.${ext}`;
        const outputPath = path.join(OUTPUT_DIR, outputFilename);

        try {
          await processImage(file.path, color, outputPath, outputSize, format, removeBg, logoPaths, overlayText);
        } catch (copyError) {
          console.error('Copy processing error:', copyError);
          try { fs.unlinkSync(file.path); } catch (cleanupError) {}
          return res.status(500).json({ error: 'Processing failed: ' + copyError.message });
        }

        imageCopies.push({
          copyNumber: i + 1,
          filename: outputFilename,
          url: `/output/${outputFilename}`,
          backgroundColor: color
        });
      }

      results.push({
        originalName: file.originalname || 'image',
        id: imageId,
        copies: imageCopies
      });

      try { fs.unlinkSync(file.path); } catch (cleanupError) {}
    }

    if (results.length === 0) {
      return res.status(400).json({ error: 'No images were processed' });
    }

    try {
      const historyEntry = {
        user_id: req.session.userId,
        original_name: results[0].originalName,
        copies_count: copiesPerImage,
        output_size: outputSize,
        format: format,
        remove_bg: removeBg ? 1 : 0,
        white_canvas: 0,
        results: JSON.stringify(results)
      };

      db.prepare('INSERT INTO history (user_id, original_name, copies_count, output_size, format, remove_bg, white_canvas, results) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        historyEntry.user_id,
        historyEntry.original_name,
        historyEntry.copies_count,
        historyEntry.output_size,
        historyEntry.format,
        historyEntry.remove_bg,
        historyEntry.white_canvas,
        historyEntry.results
      );
    } catch (dbError) {
      console.error('History insert error:', dbError);
    }

    res.json({ success: true, images: results });
  } catch (error) {
    console.error('Upload error:', error);
    const status = res.statusCode === 200 ? 500 : res.statusCode;
    res.status(status).json({ error: 'Processing failed: ' + error.message });
  }
});

app.get('/download/:filename', requireAuth, (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(OUTPUT_DIR, filename);
  
  if (fs.existsSync(filePath)) {
    res.download(filePath, filename);
  } else {
    res.status(404).json({ error: 'File not found' });
  }
});

app.get('/download-all', requireAuth, async (req, res) => {
  try {
    const files = fs.readdirSync(OUTPUT_DIR).filter(f => {
      const ext = path.extname(f).toLowerCase();
      return ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);
    });
    
    if (files.length === 0) {
      return res.status(404).json({ error: 'No processed images found' });
    }
    
    res.json({ files: files.map(f => `/output/${f}`) });
  } catch (error) {
    res.status(500).json({ error: 'Failed to list files' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
