import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const PRODUCT_FIELDS = ['name', 'usage', 'material', 'structure', 'scenes'];
const MAX_TEMPLATES = 100;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ID_PATTERN = /^[a-z0-9_-]{8,48}$/i;

function fail(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function normalizeProduct(value) {
  return Object.fromEntries(
    PRODUCT_FIELDS.map((field) => [field, String(value?.[field] || '').trim().slice(0, 500)])
  );
}

function normalizeProfile(value) {
  const source = normalizeProduct(value?.source);
  const target = normalizeProduct(value?.target);
  const instructions = String(value?.instructions || '').trim().slice(0, 1000);
  if (!source.name || !source.usage || !target.name || !target.usage) {
    throw fail('请填写原产品和目标产品的名称与使用方式', 400);
  }
  return { source, target, instructions };
}

function decodeImageDataUrl(dataUrl) {
  if (!dataUrl) return null;
  if (typeof dataUrl !== 'string' || dataUrl.length > 4 * 1024 * 1024) {
    throw fail('画心图片过大，请压缩后重试', 413);
  }
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw fail('画心图片仅支持 JPG、PNG、WebP', 400);
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw fail('画心图片过大，请压缩后重试', 413);
  }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const valid =
    match[1] === 'jpeg'
      ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
      : match[1] === 'png'
        ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
  if (!valid) throw fail('图片内容与格式不符，请重新上传', 400);
  return { bytes, ext, mimeType: `image/${match[1]}` };
}

export function createCopyTransferTemplateStore({ runtimeStateDir }) {
  const storeFile = path.join(runtimeStateDir, 'copy-transfer-templates.json');
  const imagesDir = path.join(runtimeStateDir, 'copy-transfer-template-images');
  let writeQueue = Promise.resolve();

  function withLock(fn) {
    const next = writeQueue.then(fn, fn);
    writeQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  async function ensureDirs() {
    await mkdir(runtimeStateDir, { recursive: true });
    await mkdir(imagesDir, { recursive: true });
  }

  async function loadRecords() {
    try {
      const raw = await readFile(storeFile, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.templates) ? parsed.templates : [];
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.error('[copy-transfer-templates] load failed:', error?.message || error);
      }
      return [];
    }
  }

  async function saveRecords(templates) {
    await ensureDirs();
    await writeFile(storeFile, JSON.stringify({ version: 1, templates }, null, 2), 'utf8');
  }

  function toClientItem(record) {
    const stamp = encodeURIComponent(String(record.updatedAt || ''));
    const sourceImageUrl = record.sourceImageFile
      ? `/api/copy-transfer/templates/${encodeURIComponent(record.id)}/image/source?v=${stamp}`
      : '';
    const targetImageUrl = record.targetImageFile
      ? `/api/copy-transfer/templates/${encodeURIComponent(record.id)}/image/target?v=${stamp}`
      : '';
    return {
      id: record.id,
      label: record.label,
      profile: record.profile,
      paintingChanged: Boolean(record.paintingChanged),
      sourceImageUrl,
      sourceImageName: String(record.sourceImageName || ''),
      targetImageUrl,
      targetImageName: String(record.targetImageName || ''),
      hasImages: Boolean(sourceImageUrl || targetImageUrl),
      updatedAt: record.updatedAt,
    };
  }

  async function removeImageFile(fileName) {
    if (!fileName) return;
    const safe = path.basename(fileName);
    await unlink(path.join(imagesDir, safe)).catch(() => {});
  }

  return {
    async list() {
      const records = await loadRecords();
      return { ok: true, templates: records.map(toClientItem) };
    },

    async save(body) {
      return withLock(async () => {
        await ensureDirs();
        const profile = normalizeProfile(body?.profile);
        const label = `${profile.source.name} → ${profile.target.name}`;
        const paintingChanged = Boolean(body?.paintingChanged);
        const existingId = ID_PATTERN.test(String(body?.id || '')) ? String(body.id) : '';

        const records = await loadRecords();
        const existing =
          (existingId ? records.find((item) => item.id === existingId) : null) ||
          records.find((item) => item.label === label) ||
          null;
        const id = existing?.id || `tpl_${randomBytes(8).toString('hex')}`;

        let sourceImageFile = existing?.sourceImageFile || '';
        let sourceImageName = existing?.sourceImageName || '';
        let targetImageFile = existing?.targetImageFile || '';
        let targetImageName = existing?.targetImageName || '';

        if (!paintingChanged) {
          await removeImageFile(sourceImageFile);
          await removeImageFile(targetImageFile);
          sourceImageFile = '';
          sourceImageName = '';
          targetImageFile = '';
          targetImageName = '';
        } else {
          // Handle source image (optional)
          if (body?.painting?.source) {
            const decoded = decodeImageDataUrl(body.painting.source);
            const nextFile = `${id}_source.${decoded.ext}`;
            if (sourceImageFile && sourceImageFile !== nextFile) await removeImageFile(sourceImageFile);
            await writeFile(path.join(imagesDir, nextFile), decoded.bytes);
            sourceImageFile = nextFile;
            sourceImageName = String(body?.sourceImageName || '原画心.jpg').slice(0, 120);
          } else if (body?.keepSourceImage !== true) {
            await removeImageFile(sourceImageFile);
            sourceImageFile = '';
            sourceImageName = '';
          }

          // Handle target image (required when paintingChanged is true)
          if (body?.painting?.target) {
            const decoded = decodeImageDataUrl(body.painting.target);
            const nextFile = `${id}_target.${decoded.ext}`;
            if (targetImageFile && targetImageFile !== nextFile) await removeImageFile(targetImageFile);
            await writeFile(path.join(imagesDir, nextFile), decoded.bytes);
            targetImageFile = nextFile;
            targetImageName = String(body?.targetImageName || '目标画心.jpg').slice(0, 120);
          } else if (body?.keepTargetImage !== true || !targetImageFile) {
            throw fail('勾选了“画心内容有变化”时，必须上传目标产品画心图片', 400);
          }
        }

        const now = new Date().toISOString();
        const record = {
          id,
          label,
          profile,
          paintingChanged,
          sourceImageFile,
          sourceImageName,
          targetImageFile,
          targetImageName,
          updatedAt: now,
        };

        const filtered = records.filter((item) => item.id !== id && item.label !== label);
        const nextRecords = [...filtered, record].slice(-MAX_TEMPLATES);
        await saveRecords(nextRecords);

        return {
          ok: true,
          template: toClientItem(record),
          templates: nextRecords.map(toClientItem),
        };
      });
    },

    async remove(rawId) {
      return withLock(async () => {
        const id = String(rawId || '').trim();
        if (!ID_PATTERN.test(id)) throw fail('模板编号无效', 400);
        const records = await loadRecords();
        const target = records.find((item) => item.id === id);
        if (!target) throw fail('模板不存在或已被删除', 404);
        await removeImageFile(target.sourceImageFile);
        await removeImageFile(target.targetImageFile);
        const nextRecords = records.filter((item) => item.id !== id);
        await saveRecords(nextRecords);
        return { ok: true, templates: nextRecords.map(toClientItem) };
      });
    },

    async getImage(rawId, kind) {
      const id = String(rawId || '').trim();
      if (!ID_PATTERN.test(id) || (kind !== 'source' && kind !== 'target')) {
        throw fail('图片参数无效', 400);
      }
      const records = await loadRecords();
      const target = records.find((item) => item.id === id);
      const fileName = kind === 'source' ? target?.sourceImageFile : target?.targetImageFile;
      if (!fileName) throw fail('画心图片不存在', 404);
      const filePath = path.join(imagesDir, path.basename(fileName));
      if (!existsSync(filePath)) throw fail('画心图片文件已丢失', 404);
      const ext = path.extname(filePath).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { filePath, mimeType, bytes: await readFile(filePath) };
    },
  };
}
