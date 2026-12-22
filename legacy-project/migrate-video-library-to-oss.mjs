import 'dotenv/config';
import { existsSync } from 'node:fs';
import { stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { headOssObject, resolveOssMediaConfig, uploadFileToOss } from './oss-psd-transfer.mjs';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');

const runtimeStateDir = path.resolve(process.env.RUNTIME_STATE_DIR || path.join(process.cwd(), 'runtime-state'));
const videoLibraryDir = path.resolve(process.env.VIDEO_LIBRARY_DIR || path.join(path.dirname(runtimeStateDir), 'kelongai-media', 'video-library'));
const dbPath = path.join(runtimeStateDir, 'collection.sqlite');

const mediaConfig = resolveOssMediaConfig();
if (!mediaConfig) {
  console.error('OSS 未配置或已禁用（请检查 OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET / OSS_BUCKET / OSS_REGION）');
  process.exit(1);
}
if (!existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath);
try {
  try { db.exec(`ALTER TABLE video_library_items ADD COLUMN oss_object_key TEXT NOT NULL DEFAULT ''`); } catch {}
  try { db.exec(`ALTER TABLE video_library_items ADD COLUMN oss_preview_key TEXT NOT NULL DEFAULT ''`); } catch {}

  const activeEnhancements = new Set(
    db.prepare(`SELECT source_item_id FROM video_enhancement_tasks WHERE status NOT IN ('completed', 'failed', 'skipped')`)
      .all()
      .map(r => Number(r.source_item_id)),
  );

  const rows = db.prepare(`
    SELECT id, stored_name, sha256, mime_type, file_size, oss_object_key, oss_preview_key
    FROM video_library_items
    WHERE COALESCE(oss_object_key, '') = '' OR COALESCE(oss_preview_key, '') = ''
    ORDER BY id ASC
  `).all();

  const formatMB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  let candidateOriginals = 0;
  let candidatePreviews = 0;
  let candidateBytes = 0;
  let migratedOriginals = 0;
  let migratedPreviews = 0;
  let freedBytes = 0;
  let skippedEnhancing = 0;
  let failed = 0;

  for (const row of rows) {
    const id = Number(row.id);
    if (activeEnhancements.has(id)) {
      skippedEnhancing++;
      continue;
    }
    const sourcePath = path.join(videoLibraryDir, row.stored_name);
    const previewKeyBase = String(row.sha256 || '').trim() || path.parse(String(row.stored_name || '')).name;
    const previewName = `${previewKeyBase}.preview-v2.mp4`;
    const previewPath = path.join(videoLibraryDir, previewName);

    const needOriginal = !String(row.oss_object_key || '').trim() && existsSync(sourcePath);
    const needPreview = !String(row.oss_preview_key || '').trim() && existsSync(previewPath);
    if (!needOriginal && !needPreview) continue;

    const sourceSize = needOriginal ? (await stat(sourcePath)).size : 0;
    const previewSize = needPreview ? (await stat(previewPath)).size : 0;
    if (needOriginal) { candidateOriginals++; candidateBytes += sourceSize; }
    if (needPreview) { candidatePreviews++; candidateBytes += previewSize; }
    if (dryRun) continue;

    try {
      let via = '';
      if (needOriginal) {
        const objectKey = `${mediaConfig.prefix}/${row.stored_name}`;
        const uploaded = await uploadFileToOss(mediaConfig, {
          filePath: sourcePath,
          objectKey,
          contentType: row.mime_type || 'video/mp4',
        });
        const verified = await headOssObject(mediaConfig, uploaded.objectKey);
        if (!verified.exists || verified.size !== sourceSize) {
          throw new Error(`原片远端大小不匹配（本地 ${sourceSize}B，远端 ${verified.size}B）`);
        }
        db.prepare('UPDATE video_library_items SET oss_object_key = ?, updated_at = unixepoch() WHERE id = ?')
          .run(uploaded.objectKey, id);
        await unlink(sourcePath);
        migratedOriginals++;
        freedBytes += sourceSize;
        via = uploaded.via;
      }

      if (needPreview) {
        const previewObjectKey = `${mediaConfig.prefix}/previews/${previewName}`;
        const uploadedPreview = await uploadFileToOss(mediaConfig, {
          filePath: previewPath,
          objectKey: previewObjectKey,
          contentType: 'video/mp4',
        });
        const verifiedPreview = await headOssObject(mediaConfig, uploadedPreview.objectKey);
        if (!verifiedPreview.exists || verifiedPreview.size !== previewSize) {
          throw new Error(`预览版远端大小不匹配（本地 ${previewSize}B，远端 ${verifiedPreview.size}B）`);
        }
        db.prepare('UPDATE video_library_items SET oss_preview_key = ?, updated_at = unixepoch() WHERE id = ?')
          .run(uploadedPreview.objectKey, id);
        await unlink(previewPath);
        migratedPreviews++;
        freedBytes += previewSize;
        via = via || uploadedPreview.via;
      }

      const doneCount = migratedOriginals + migratedPreviews;
      if (doneCount % 20 === 0 || doneCount <= 2) {
        console.log(`[migrate] 已迁移原片 ${migratedOriginals} 条 + 预览 ${migratedPreviews} 条，累计释放 ${formatMB(freedBytes)}（通道: ${via}）`);
      }
    } catch (error) {
      failed++;
      console.error(`[migrate] id=${id} 失败（未校验通过的本地文件均已保留）：${error?.message || error}`);
    }
  }

  console.log('\n=== 迁移汇总 ===');
  console.log(`模式：${dryRun ? '演练模式 (--dry-run，未改动任何文件)' : '正式迁移'}`);
  console.log(`OSS 目标：${mediaConfig.bucket}/${mediaConfig.prefix}/ (${mediaConfig.region})`);
  console.log(`待迁移：原片 ${candidateOriginals} 条 + 预览版 ${candidatePreviews} 条（共 ${formatMB(candidateBytes)}）`);
  if (!dryRun) {
    console.log(`已迁移并释放本地空间：原片 ${migratedOriginals} 条 + 预览版 ${migratedPreviews} 条（共释放 ${formatMB(freedBytes)}）`);
    console.log(`失败（本地文件保留未删）：${failed} 条`);
  }
  console.log(`跳过（正在画质增强中）：${skippedEnhancing} 条`);
} finally {
  db.close();
}
