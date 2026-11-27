'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const AUTH_PATH = path.join(DATA_DIR, 'auth.json');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const sessions = new Map();

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function atomicWriteJson(filePath, data) {
  const tempPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function ensureAuthInitialized() {
  ensureDirs();
  if (fs.existsSync(AUTH_PATH)) {
    return JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8'));
  }
  const initialUsername = process.env.ADMIN_USERNAME || 'admin';
  const initialPassword = process.env.ADMIN_PASSWORD || 'admin123';
  const { salt, hash } = hashPassword(initialPassword);
  const authData = {
    username: initialUsername,
    passwordSalt: salt,
    passwordHash: hash,
    isDefaultCredentials: !process.env.ADMIN_PASSWORD,
    updatedAt: new Date().toISOString()
  };
  atomicWriteJson(AUTH_PATH, authData);
  return authData;
}

function getAuth() {
  return ensureAuthInitialized();
}

function updateCredentials(newUsername, newPassword) {
  const auth = ensureAuthInitialized();
  const username = String(newUsername || '').trim();
  if (!username || username.length < 3 || username.length > 64) {
    throw new Error('Username must be between 3 and 64 characters.');
  }
  if (!newPassword || String(newPassword).length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  const { salt, hash } = hashPassword(String(newPassword));
  const next = {
    username,
    passwordSalt: salt,
    passwordHash: hash,
    isDefaultCredentials: false,
    updatedAt: new Date().toISOString()
  };
  atomicWriteJson(AUTH_PATH, next);
  return next;
}

function createSession(username) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    username,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS
  });
  return token;
}

function getSession(token) {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function deleteSession(token) {
  if (token) sessions.delete(token);
}

function invalidateAllSessions() {
  sessions.clear();
}

// --- Pure Node PNG generator for clean initial demo Before & After images ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const THEME_PALETTES = [
  {
    // 1: Golden Hour Pavilion
    afterSkyTop: [32, 58, 125],
    afterSkyBot: [237, 193, 190],
    glass: [248, 192, 104],
    ridge: [46, 42, 68],
    groundGlow: [38, 28, 12]
  },
  {
    // 2: Emerald Twilight
    afterSkyTop: [14, 52, 66],
    afterSkyBot: [72, 185, 168],
    glass: [120, 245, 210],
    ridge: [20, 56, 62],
    groundGlow: [12, 42, 38]
  },
  {
    // 3: Violet Dusk
    afterSkyTop: [38, 22, 74],
    afterSkyBot: [216, 118, 186],
    glass: [248, 164, 232],
    ridge: [52, 32, 78],
    groundGlow: [40, 18, 44]
  },
  {
    // 4: Warm Terracotta Sunset
    afterSkyTop: [78, 30, 38],
    afterSkyBot: [242, 148, 92],
    glass: [255, 206, 128],
    ridge: [64, 34, 42],
    groundGlow: [46, 22, 14]
  },
  {
    // 5: Crisp Cobalt Studio
    afterSkyTop: [18, 38, 92],
    afterSkyBot: [108, 188, 248],
    glass: [168, 226, 255],
    ridge: [28, 48, 86],
    groundGlow: [16, 32, 52]
  }
];

function generateDemoPng(width, height, variant, themeIndex = 0) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  const isAfter = variant === 'after';
  const pal = THEME_PALETTES[themeIndex % THEME_PALETTES.length];

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    const ny = y / height;
    for (let x = 0; x < width; x += 1) {
      const nx = x / width;
      const idx = rowStart + 1 + x * 3;

      let r, g, b;
      if (ny < 0.62) {
        const skyT = ny / 0.62;
        if (isAfter) {
          const p = Math.pow(skyT, 1.2);
          r = Math.round(pal.afterSkyTop[0] + (pal.afterSkyBot[0] - pal.afterSkyTop[0]) * p);
          g = Math.round(pal.afterSkyTop[1] + (pal.afterSkyBot[1] - pal.afterSkyTop[1]) * p);
          b = Math.round(pal.afterSkyTop[2] + (pal.afterSkyBot[2] - pal.afterSkyTop[2]) * p);
        } else {
          const haze = 165 + 45 * skyT;
          r = Math.round(haze * 0.92);
          g = Math.round(haze * 0.96);
          b = Math.round(haze * 1.03);
        }

        const sunX = 0.25 + ((themeIndex * 0.14 + 0.47) % 0.55);
        const dx = nx - sunX;
        const dy = (ny - 0.28) * (height / width);
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.16) {
          const glow = Math.pow(1 - dist / 0.16, 2.2);
          if (isAfter) {
            r = Math.min(255, Math.round(r + glow * 85));
            g = Math.min(255, Math.round(g + glow * 75));
            b = Math.min(255, Math.round(b + glow * 45));
          } else {
            r = Math.min(255, Math.round(r + glow * 22));
            g = Math.min(255, Math.round(g + glow * 22));
            b = Math.min(255, Math.round(b + glow * 24));
          }
        }
      } else {
        const groundT = (ny - 0.62) / 0.38;
        const sunX = 0.25 + ((themeIndex * 0.14 + 0.47) % 0.55);
        const refGlow = Math.exp(-Math.pow((nx - sunX) * 3.5, 2));
        if (isAfter) {
          r = Math.round(40 - 20 * groundT + pal.groundGlow[0] * refGlow);
          g = Math.round(46 - 18 * groundT + pal.groundGlow[1] * refGlow);
          b = Math.round(64 - 16 * groundT + pal.groundGlow[2] * refGlow);
        } else {
          r = Math.round(115 - 28 * groundT);
          g = Math.round(118 - 28 * groundT);
          b = Math.round(124 - 26 * groundT);
        }
      }

      const ridge1 = 0.56 - 0.1 * Math.sin(nx * 5.2 + 0.4 + themeIndex * 0.7) - 0.04 * Math.cos(nx * 13.0);
      if (ny > ridge1 && ny <= 0.62) {
        if (isAfter) {
          r = pal.ridge[0]; g = pal.ridge[1]; b = pal.ridge[2];
        } else {
          r = 126; g = 132; b = 140;
        }
      }

      const inBuilding = nx >= 0.18 && nx <= 0.62 && ny >= 0.36 && ny <= 0.62;
      const inRoof = nx >= 0.15 && nx <= 0.65 && ny >= 0.33 && ny < 0.36;
      if (inRoof) {
        r = isAfter ? 28 : 94;
        g = isAfter ? 31 : 98;
        b = isAfter ? 40 : 104;
      } else if (inBuilding) {
        const windowCol = ((nx - 0.2) * 14) % 1;
        const windowRow = ((ny - 0.38) * 16) % 1;
        const isGlass = nx > 0.21 && nx < 0.59 && ny > 0.39 && ny < 0.60 && windowCol > 0.16 && windowRow > 0.18;
        if (isGlass) {
          if (isAfter) {
            r = pal.glass[0]; g = pal.glass[1]; b = pal.glass[2];
          } else {
            r = 140; g = 149; b = 158;
          }
        } else {
          r = isAfter ? 36 : 102;
          g = isAfter ? 40 : 106;
          b = isAfter ? 50 : 112;
        }
      }

      if (!isAfter) {
        const grain = (((x * 374761393 + y * 668265263) ^ 0x5bf03635) & 15) - 7;
        r = Math.max(0, Math.min(255, r + grain));
        g = Math.max(0, Math.min(255, g + grain));
        b = Math.max(0, Math.min(255, b + grain));
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

const DEFAULT_SLIDE_TEMPLATES = [
  {
    id: 'showcase-demo-1',
    title: 'Architectural Color & Lighting Grade',
    description: 'Slide 1 showcase with compressed Before & After rendering and prompt.',
    promptName: 'Golden Hour Architectural Enhance Prompt',
    promptText: 'Transform overcast exterior photo into warm golden-hour sunlight, enhance architectural glass reflections, boost natural contrast and warm highlights while preserving crisp concrete textures.'
  },
  {
    id: 'showcase-slide-2',
    title: 'Twilight Emerald Studio Grade',
    description: 'Slide 2 showcase — edit this title, images, and prompt in the Admin Panel.',
    promptName: 'Emerald Twilight Retouch Prompt',
    promptText: 'Convert daylight building view to balanced emerald twilight ambiance, illuminate interior glass softly, add subtle cyan-teal sky gradient and clean shadow recovery.'
  },
  {
    id: 'showcase-slide-3',
    title: 'Violet Dusk Atmosphere Edit',
    description: 'Slide 3 showcase — edit this title, images, and prompt in the Admin Panel.',
    promptName: 'Violet Dusk Color Grading Prompt',
    promptText: 'Apply cinematic violet and magenta dusk color grading, deepen mountain silhouettes, add warm reflective glow on foreground surfaces while maintaining sharp edges.'
  },
  {
    id: 'showcase-slide-4',
    title: 'Warm Terracotta Sunset Finish',
    description: 'Slide 4 showcase — edit this title, images, and prompt in the Admin Panel.',
    promptName: 'Terracotta Sunset Transformation Prompt',
    promptText: 'Re-light scene with rich terracotta sunset tones, enhance warm amber interior illumination, remove haze and noise for a crisp editorial finish.'
  },
  {
    id: 'showcase-slide-5',
    title: 'Crisp Cobalt Clean Look',
    description: 'Slide 5 showcase — edit this title, images, and prompt in the Admin Panel.',
    promptName: 'Cobalt Studio Minimalist Prompt',
    promptText: 'Apply high-clarity cobalt blue sky grading, neutralize dull gray tones, sharpen architectural lines and balance highlights for a modern studio look.'
  }
];

function createSlideSeed(index) {
  const tpl = DEFAULT_SLIDE_TEMPLATES[index] || {
    id: `showcase-slide-${index + 1}`,
    title: `Slide ${index + 1} Showcase`,
    description: `Slide ${index + 1} description`,
    promptName: `Slide ${index + 1} Prompt`,
    promptText: `Enter your prompt for Slide ${index + 1} in the Admin Panel.`
  };

  const suffix = index === 0 ? '' : `-${index + 1}`;
  const beforeFilename = `demo-before${suffix}.png`;
  const afterFilename = `demo-after${suffix}.png`;
  const beforePath = path.join(UPLOADS_DIR, beforeFilename);
  const afterPath = path.join(UPLOADS_DIR, afterFilename);

  if (!fs.existsSync(beforePath)) {
    fs.writeFileSync(beforePath, generateDemoPng(960, 600, 'before', index));
  }
  if (!fs.existsSync(afterPath)) {
    fs.writeFileSync(afterPath, generateDemoPng(960, 600, 'after', index));
  }

  const beforeStat = fs.statSync(beforePath);
  const afterStat = fs.statSync(afterPath);
  const now = new Date().toISOString();

  return {
    id: tpl.id,
    slideNumber: index + 1,
    title: tpl.title,
    description: tpl.description,
    promptName: tpl.promptName,
    promptText: tpl.promptText,
    beforeLabel: 'Before',
    afterLabel: 'After',
    published: true,
    beforeImage: {
      url: `/uploads/${beforeFilename}`,
      filename: beforeFilename,
      width: 960,
      height: 600,
      originalWidth: 1920,
      originalHeight: 1200,
      bytes: beforeStat.size,
      originalBytes: beforeStat.size * 4,
      format: 'image/png',
      quality: 82,
      scalePercent: 50
    },
    afterImage: {
      url: `/uploads/${afterFilename}`,
      filename: afterFilename,
      width: 960,
      height: 600,
      originalWidth: 1920,
      originalHeight: 1200,
      bytes: afterStat.size,
      originalBytes: afterStat.size * 4,
      format: 'image/png',
      quality: 82,
      scalePercent: 50
    },
    createdAt: now,
    updatedAt: now
  };
}

function defaultDatabase() {
  const showcases = [];
  for (let i = 0; i < 5; i += 1) {
    showcases.push(createSlideSeed(i));
  }

  return {
    settings: {
      brandName: 'BeforeAfter Studio',
      heroEyebrow: 'Visual Comparison Showcase',
      heroTitle: 'See Every Detail Transformed',
      heroSubtitle: 'Select slides 1 to 5, drag the comparison slider, scale to inspect details, and copy the prompt below.',
      showCompressionBadges: true
    },
    showcases
  };
}

function migrateDbIfNeeded(db) {
  let changed = false;
  if (!Array.isArray(db.showcases)) {
    db.showcases = [];
    changed = true;
  }

  // Ensure existing slides have promptName, promptText, and slideNumber
  db.showcases.forEach((item, idx) => {
    const tpl = DEFAULT_SLIDE_TEMPLATES[idx];
    if (item.slideNumber !== idx + 1) {
      item.slideNumber = idx + 1;
      changed = true;
    }
    if (typeof item.promptName !== 'string') {
      item.promptName = tpl ? tpl.promptName : `Slide ${idx + 1} Prompt`;
      changed = true;
    }
    if (typeof item.promptText !== 'string') {
      item.promptText = tpl ? tpl.promptText : '';
      changed = true;
    }
  });

  // Ensure there are 5 slides (1..5)
  while (db.showcases.length < 5) {
    db.showcases.push(createSlideSeed(db.showcases.length));
    changed = true;
  }

  // Update legacy default heroSubtitle only if untouched
  if (
    db.settings &&
    db.settings.heroSubtitle === 'Drag the comparison slider, switch to side-by-side mode, and adjust the zoom scale to inspect every compressed Before & After transformation.'
  ) {
    db.settings.heroSubtitle = 'Select slides 1 to 5, drag the comparison slider, scale to inspect details, and copy the prompt below.';
    changed = true;
  }

  return changed;
}

function getDb() {
  ensureDirs();
  if (!fs.existsSync(DB_PATH)) {
    const initial = defaultDatabase();
    atomicWriteJson(DB_PATH, initial);
    return initial;
  }
  const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  if (migrateDbIfNeeded(db)) {
    atomicWriteJson(DB_PATH, db);
  }
  return db;
}

function saveDb(db) {
  ensureDirs();
  atomicWriteJson(DB_PATH, db);
  return db;
}

const MIME_TO_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png'
};

function saveDataUrlImage(dataUrl, prefix) {
  if (typeof dataUrl !== 'string') {
    throw new Error('Invalid image payload.');
  }
  const match = dataUrl.match(/^data:(image\/(?:webp|jpeg|jpg|png));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Unsupported image format. Please compress as WebP, JPEG, or PNG.');
  }
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = MIME_TO_EXT[mime];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded image is empty.');
  }
  if (buffer.length > 12 * 1024 * 1024) {
    throw new Error('Compressed image exceeds 12 MB limit.');
  }

  ensureDirs();
  const safePrefix = String(prefix || 'img').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `${safePrefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buffer);
  return {
    filename,
    url: `/uploads/${filename}`,
    bytes: buffer.length,
    format: mime
  };
}

function deleteUploadFileIfUnused(filename, db) {
  if (!filename) return;
  const safeName = path.basename(filename);
  const stillReferenced = (db.showcases || []).some(
    (item) =>
      (item.beforeImage && item.beforeImage.filename === safeName) ||
      (item.afterImage && item.afterImage.filename === safeName)
  );
  if (stillReferenced) return;
  const target = path.join(UPLOADS_DIR, safeName);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  UPLOADS_DIR,
  getAuth,
  verifyPassword,
  updateCredentials,
  createSession,
  getSession,
  deleteSession,
  invalidateAllSessions,
  getDb,
  saveDb,
  saveDataUrlImage,
  deleteUploadFileIfUnused
};
