'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const storage = require('./lib/storage');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_JSON_BODY_BYTES = 30 * 1024 * 1024; // allows compressed Before + After image payloads

const loginAttempts = new Map();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body.'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getAuthenticatedSession(req) {
  const cookies = parseCookies(req);
  return storage.getSession(cookies.ba_admin_session);
}

function requireAdmin(req, res) {
  const session = getAuthenticatedSession(req);
  if (!session) {
    sendError(res, 401, 'Admin authentication required.');
    return null;
  }
  return session;
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const entry = loginAttempts.get(ip);
  if (!entry) return true;
  if (now - entry.firstAttemptAt > windowMs) {
    loginAttempts.delete(ip);
    return true;
  }
  return entry.count < 12;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAttemptAt > windowMs) {
    loginAttempts.set(ip, { count: 1, firstAttemptAt: now });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogins(ip) {
  loginAttempts.delete(ip);
}

function serveStaticFile(res, filePath, cacheControl = 'public, max-age=300') {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(content);
  });
}

function sanitizeField(raw, idx) {
  const allowedTypes = new Set(['text', 'email', 'tel', 'number', 'textarea', 'select', 'checkbox', 'date']);
  const type = allowedTypes.has(raw.type) ? raw.type : 'text';
  const label = String(raw.label || '').trim().slice(0, 100);
  if (!label) {
    throw new Error(`Field #${idx + 1} must have a label.`);
  }
  const id = String(raw.id || `field-${crypto.randomBytes(4).toString('hex')}`)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 50);
  const options = type === 'select'
    ? (Array.isArray(raw.options)
      ? raw.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 50)
      : String(raw.options || '').split(',').map((o) => o.trim()).filter(Boolean).slice(0, 50))
    : [];
  if (type === 'select' && options.length === 0) {
    throw new Error(`Dropdown field "${label}" must have at least one option.`);
  }
  return {
    id: id || `field-${idx + 1}`,
    label,
    type,
    placeholder: String(raw.placeholder || '').trim().slice(0, 140),
    required: Boolean(raw.required),
    options
  };
}

function buildImageRecord(meta, prefix) {
  if (!meta || !meta.dataUrl) {
    throw new Error(`Missing compressed image data for ${prefix}.`);
  }
  const saved = storage.saveDataUrlImage(meta.dataUrl, prefix);
  return {
    url: saved.url,
    filename: saved.filename,
    width: Math.max(1, Number(meta.width) || 1),
    height: Math.max(1, Number(meta.height) || 1),
    originalWidth: Math.max(1, Number(meta.originalWidth) || Number(meta.width) || 1),
    originalHeight: Math.max(1, Number(meta.originalHeight) || Number(meta.height) || 1),
    bytes: saved.bytes,
    originalBytes: Math.max(saved.bytes, Number(meta.originalBytes) || saved.bytes),
    format: saved.format,
    quality: Math.min(100, Math.max(10, Number(meta.quality) || 80)),
    scalePercent: Math.min(200, Math.max(5, Number(meta.scalePercent) || 100))
  };
}

async function handleRequest(req, res) {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const method = req.method.toUpperCase();

    // --- Static & Page Routes ---
    if (method === 'GET' && pathname === '/') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
    }
    if (method === 'GET' && (pathname === '/admin' || pathname === '/admin/')) {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'admin.html'), 'no-cache');
    }
    if (method === 'GET' && pathname.startsWith('/uploads/')) {
      const requested = path.basename(pathname);
      const safeFile = path.join(storage.UPLOADS_DIR, requested);
      if (!safeFile.startsWith(storage.UPLOADS_DIR)) {
        return sendError(res, 403, 'Forbidden');
      }
      return serveStaticFile(res, safeFile, 'public, max-age=86400');
    }
    if (method === 'GET' && (pathname === '/styles.css' || pathname === '/app.js' || pathname === '/admin.js')) {
      const file = path.join(PUBLIC_DIR, path.basename(pathname));
      return serveStaticFile(res, file, 'no-cache');
    }

    // --- Public API ---
    if (method === 'GET' && pathname === '/api/public/site') {
      const db = storage.getDb();
      const publishedShowcases = (db.showcases || []).filter((item) => item.published !== false);
      return sendJson(res, 200, {
        settings: db.settings,
        showcases: publishedShowcases,
        form: db.form
      });
    }

    if (method === 'POST' && pathname === '/api/public/submissions') {
      const body = await readJsonBody(req);
      const db = storage.getDb();
      if (!db.form || !db.form.enabled) {
        return sendError(res, 400, 'This form is currently closed.');
      }
      const rawValues = body.values && typeof body.values === 'object' ? body.values : {};
      const cleanedAnswers = [];

      for (const field of db.form.fields || []) {
        const val = rawValues[field.id];
        if (field.type === 'checkbox') {
          const checked = Boolean(val);
          if (field.required && !checked) {
            return sendError(res, 400, `"${field.label}" is required.`);
          }
          cleanedAnswers.push({
            fieldId: field.id,
            label: field.label,
            type: field.type,
            value: checked ? 'Yes' : 'No'
          });
          continue;
        }

        const strVal = String(val ?? '').trim();
        if (field.required && !strVal) {
          return sendError(res, 400, `"${field.label}" is required.`);
        }
        if (strVal && field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
          return sendError(res, 400, `Please enter a valid email address for "${field.label}".`);
        }
        cleanedAnswers.push({
          fieldId: field.id,
          label: field.label,
          type: field.type,
          value: strVal.slice(0, 2000)
        });
      }

      const submission = {
        id: `sub-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        submittedAt: new Date().toISOString(),
        read: false,
        answers: cleanedAnswers
      };
      db.submissions = [submission, ...(db.submissions || [])];
      storage.saveDb(db);
      return sendJson(res, 201, { ok: true, id: submission.id });
    }

    // --- Auth API ---
    if (method === 'GET' && pathname === '/api/auth/me') {
      const session = getAuthenticatedSession(req);
      if (!session) {
        return sendJson(res, 200, { authenticated: false });
      }
      const auth = storage.getAuth();
      return sendJson(res, 200, {
        authenticated: true,
        username: session.username,
        isDefaultCredentials: Boolean(auth.isDefaultCredentials)
      });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (!checkLoginRateLimit(ip)) {
        return sendError(res, 429, 'Too many failed login attempts. Please wait a few minutes.');
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const auth = storage.getAuth();

      if (username !== auth.username || !storage.verifyPassword(password, auth.passwordSalt, auth.passwordHash)) {
        recordFailedLogin(ip);
        return sendError(res, 401, 'Invalid username or password.');
      }

      clearFailedLogins(ip);
      const token = storage.createSession(auth.username);
      return sendJson(
        res,
        200,
        {
          authenticated: true,
          username: auth.username,
          isDefaultCredentials: Boolean(auth.isDefaultCredentials)
        },
        {
          'Set-Cookie': `ba_admin_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`
        }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const cookies = parseCookies(req);
      storage.deleteSession(cookies.ba_admin_session);
      return sendJson(
        res,
        200,
        { ok: true },
        {
          'Set-Cookie': 'ba_admin_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
        }
      );
    }

    // --- Admin API (Auth Required) ---
    if (pathname.startsWith('/api/admin/')) {
      const session = requireAdmin(req, res);
      if (!session) return;

      if (method === 'GET' && pathname === '/api/admin/dashboard') {
        const db = storage.getDb();
        const auth = storage.getAuth();
        return sendJson(res, 200, {
          username: auth.username,
          isDefaultCredentials: Boolean(auth.isDefaultCredentials),
          settings: db.settings,
          showcases: db.showcases || [],
          form: db.form,
          submissions: db.submissions || []
        });
      }

      if (method === 'POST' && pathname === '/api/admin/showcases') {
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim().slice(0, 140);
        if (!title) return sendError(res, 400, 'Slide title is required.');

        const beforeImage = buildImageRecord(body.beforeImage, 'before');
        const afterImage = buildImageRecord(body.afterImage, 'after');
        const now = new Date().toISOString();

        const db = storage.getDb();
        const showcase = {
          id: `showcase-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          slideNumber: (db.showcases || []).length + 1,
          title,
          description: String(body.description || '').trim().slice(0, 600),
          promptName: String(body.promptName || '').trim().slice(0, 140),
          promptText: String(body.promptText || '').trim().slice(0, 8000),
          beforeLabel: String(body.beforeLabel || 'Before').trim().slice(0, 40) || 'Before',
          afterLabel: String(body.afterLabel || 'After').trim().slice(0, 40) || 'After',
          published: body.published !== false,
          beforeImage,
          afterImage,
          createdAt: now,
          updatedAt: now
        };
        db.showcases = [...(db.showcases || []), showcase];
        storage.saveDb(db);
        return sendJson(res, 201, { showcase });
      }

      if (method === 'POST' && pathname === '/api/admin/showcases/reorder') {
        const body = await readJsonBody(req);
        const ids = Array.isArray(body.ids) ? body.ids : [];
        const db = storage.getDb();
        const byId = new Map((db.showcases || []).map((s) => [s.id, s]));
        const reordered = [];
        for (const id of ids) {
          if (byId.has(id)) {
            reordered.push(byId.get(id));
            byId.delete(id);
          }
        }
        for (const leftover of byId.values()) {
          reordered.push(leftover);
        }
        reordered.forEach((item, index) => {
          item.slideNumber = index + 1;
        });
        db.showcases = reordered;
        storage.saveDb(db);
        return sendJson(res, 200, { showcases: db.showcases });
      }

      const showcaseMatch = pathname.match(/^\/api\/admin\/showcases\/([^/]+)$/);
      if (showcaseMatch) {
        const id = decodeURIComponent(showcaseMatch[1]);
        const db = storage.getDb();
        const idx = (db.showcases || []).findIndex((s) => s.id === id);
        if (idx === -1) return sendError(res, 404, 'Showcase item not found.');

        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const current = db.showcases[idx];
          const oldBeforeFile = current.beforeImage?.filename;
          const oldAfterFile = current.afterImage?.filename;

          const next = {
            ...current,
            slideNumber: idx + 1,
            title: body.title !== undefined ? String(body.title).trim().slice(0, 140) : current.title,
            description: body.description !== undefined ? String(body.description).trim().slice(0, 600) : current.description,
            promptName: body.promptName !== undefined ? String(body.promptName).trim().slice(0, 140) : (current.promptName || ''),
            promptText: body.promptText !== undefined ? String(body.promptText).trim().slice(0, 8000) : (current.promptText || ''),
            beforeLabel: body.beforeLabel !== undefined ? (String(body.beforeLabel).trim().slice(0, 40) || 'Before') : current.beforeLabel,
            afterLabel: body.afterLabel !== undefined ? (String(body.afterLabel).trim().slice(0, 40) || 'After') : current.afterLabel,
            published: body.published !== undefined ? Boolean(body.published) : current.published,
            beforeImage: body.beforeImage && body.beforeImage.dataUrl ? buildImageRecord(body.beforeImage, 'before') : current.beforeImage,
            afterImage: body.afterImage && body.afterImage.dataUrl ? buildImageRecord(body.afterImage, 'after') : current.afterImage,
            updatedAt: new Date().toISOString()
          };
          if (!next.title) return sendError(res, 400, 'Slide title is required.');

          db.showcases[idx] = next;
          storage.saveDb(db);

          if (oldBeforeFile && oldBeforeFile !== next.beforeImage?.filename) {
            storage.deleteUploadFileIfUnused(oldBeforeFile, db);
          }
          if (oldAfterFile && oldAfterFile !== next.afterImage?.filename) {
            storage.deleteUploadFileIfUnused(oldAfterFile, db);
          }
          return sendJson(res, 200, { showcase: next });
        }

        if (method === 'DELETE') {
          const [removed] = db.showcases.splice(idx, 1);
          storage.saveDb(db);
          storage.deleteUploadFileIfUnused(removed.beforeImage?.filename, db);
          storage.deleteUploadFileIfUnused(removed.afterImage?.filename, db);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (method === 'PUT' && pathname === '/api/admin/form') {
        const body = await readJsonBody(req);
        const rawFields = Array.isArray(body.fields) ? body.fields : [];
        const fields = rawFields.map((f, idx) => sanitizeField(f, idx));
        const db = storage.getDb();
        db.form = {
          enabled: body.enabled !== false,
          title: String(body.title || 'Contact Form').trim().slice(0, 120) || 'Contact Form',
          subtitle: String(body.subtitle || '').trim().slice(0, 400),
          submitLabel: String(body.submitLabel || 'Submit').trim().slice(0, 40) || 'Submit',
          fields
        };
        storage.saveDb(db);
        return sendJson(res, 200, { form: db.form });
      }

      const subMatch = pathname.match(/^\/api\/admin\/submissions\/([^/]+)$/);
      if (subMatch) {
        const id = decodeURIComponent(subMatch[1]);
        const db = storage.getDb();
        const idx = (db.submissions || []).findIndex((s) => s.id === id);
        if (idx === -1) return sendError(res, 404, 'Submission not found.');

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          db.submissions[idx].read = Boolean(body.read);
          storage.saveDb(db);
          return sendJson(res, 200, { submission: db.submissions[idx] });
        }

        if (method === 'DELETE') {
          db.submissions.splice(idx, 1);
          storage.saveDb(db);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (method === 'PUT' && pathname === '/api/admin/settings') {
        const body = await readJsonBody(req);
        const db = storage.getDb();
        db.settings = {
          brandName: String(body.brandName || 'BeforeAfter Studio').trim().slice(0, 80) || 'BeforeAfter Studio',
          heroEyebrow: String(body.heroEyebrow || '').trim().slice(0, 80),
          heroTitle: String(body.heroTitle || 'See Every Detail Transformed').trim().slice(0, 140),
          heroSubtitle: String(body.heroSubtitle || '').trim().slice(0, 400),
          showCompressionBadges: body.showCompressionBadges !== false
        };
        storage.saveDb(db);
        return sendJson(res, 200, { settings: db.settings });
      }

      if (method === 'PUT' && pathname === '/api/admin/credentials') {
        const body = await readJsonBody(req);
        const currentPassword = String(body.currentPassword || '');
        const newUsername = String(body.newUsername || '').trim();
        const newPassword = String(body.newPassword || '');
        const auth = storage.getAuth();

        if (!storage.verifyPassword(currentPassword, auth.passwordSalt, auth.passwordHash)) {
          return sendError(res, 403, 'Current password is incorrect.');
        }

        const updated = storage.updateCredentials(newUsername || auth.username, newPassword);
        storage.invalidateAllSessions();
        const newToken = storage.createSession(updated.username);
        return sendJson(
          res,
          200,
          { ok: true, username: updated.username },
          {
            'Set-Cookie': `ba_admin_session=${encodeURIComponent(newToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`
          }
        );
      }
    }

    return sendError(res, 404, 'Endpoint not found.');
  } catch (err) {
    const status = err.statusCode || 400;
    return sendError(res, status, err.message || 'Unexpected server error.');
  }
}

const server = http.createServer(handleRequest);

storage.getAuth();
storage.getDb();

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Server running at http://localhost:${PORT} (Admin: http://localhost:${PORT}/admin)`);
  });
}

module.exports = { server, handleRequest };
