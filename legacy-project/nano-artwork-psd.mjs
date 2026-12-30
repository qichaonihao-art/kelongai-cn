import { createMediaProcessExecutor } from './media-process-queue.mjs';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { promisify } from 'node:util';
import { createDeflate } from 'node:zlib';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';

const exec = createMediaProcessExecutor(promisify(execFile));
const MAX_PIXELS = 8192 * 8192;
const CHANNELS = [0, 1, 2, -1];

async function fetchImage(url, file) {
  if (!/^https?:\/\//i.test(url)) throw new Error('画稿文件地址无效');
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`画稿或分层参考图无法读取（HTTP ${response.status}）`);
  let bytes = 0;
  await pipeline(response.body, new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > 256 * 1024 * 1024) callback(new Error('画稿文件超过 256 MB'));
      else callback(null, chunk);
    },
  }), createWriteStream(file));
}

async function dimensions(file) {
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height', '-of', 'json', file], { timeout: 15_000 });
  const { width, height } = JSON.parse(stdout).streams?.[0] || {};
  if (!width || !height || width * height > MAX_PIXELS || Math.max(width, height) > 30000) {
    throw new Error('画稿像素尺寸超出 PSD 导出范围');
  }
  return { width, height };
}

async function decode(file, output, filter) {
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-threads', '1', '-filter_threads', '1',
    '-noautorotate', '-i', file, ...(filter ? ['-vf', filter] : []),
    '-frames:v', '1', '-threads', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', output], { timeout: 120_000 });
}

function channel(target, { mode = 'zip_pred', rows = 0 } = {}) {
  const file = createWriteStream(target);
  const stream = mode === 'rle' ? file : createDeflate({ level: 5 });
  const done = mode === 'rle' ? once(file, 'finish') : pipeline(stream, file);
  // Observe errors while rows are still being produced.
  void done.catch(() => {});
  return {
    stream,
    done,
    target,
    mode,
    rowLengths: mode === 'rle' ? Buffer.alloc(rows * 2) : null,
    row: 0,
  };
}

function makeLayer(directory, index, name, bounds) {
  return {
    name, ...bounds,
    channels: CHANNELS.map((_, band) => channel(path.join(directory, `layer-${index}-${band}.zip`), { mode: 'zip_pred' })),
  };
}

function layerRecord(layer, index, lengths) {
  const fallback = Buffer.from(`Layer ${index + 1}`);
  const padded = Math.ceil((fallback.length + 1) / 4) * 4;
  const name = Buffer.from(layer.name, 'utf16le').swap16();
  const extra = 8 + padded + 16 + name.length;
  const record = Buffer.alloc(58 + extra);
  [layer.top, layer.left, layer.bottom, layer.right].forEach((value, i) => record.writeUInt32BE(value, i * 4));
  record.writeUInt16BE(4, 16);
  CHANNELS.forEach((id, band) => {
    record.writeInt16BE(id, 18 + band * 6);
    record.writeUInt32BE(2 + lengths[band], 20 + band * 6);
  });
  record.write('8BIMnorm', 42);
  record[50] = 255;
  record.writeUInt32BE(extra, 54);
  record[66] = fallback.length;
  fallback.copy(record, 67);
  const offset = 66 + padded;
  record.write('8BIMluni', offset);
  record.writeUInt32BE(4 + name.length, offset + 8);
  record.writeUInt32BE(name.length / 2, offset + 12);
  name.copy(record, offset + 16);
  return record;
}

function locateBounds(pixels, ref, target) {
  let left = ref.width, top = ref.height, right = 0, bottom = 0;
  let transparent = false;
  for (let y = 0; y < ref.height; y++) {
    for (let x = 0; x < ref.width; x++) {
      const alpha = pixels[(y * ref.width + x) * 4 + 3];
      if (alpha < 16) transparent = true;
      if (alpha < 24) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (!transparent || !right) throw new Error('分层参考图缺少有效的透明前景');
  return {
    left: Math.max(0, Math.floor((left - 2) * target.width / ref.width)),
    right: Math.min(target.width, Math.ceil((right + 2) * target.width / ref.width)),
    top: Math.max(0, Math.floor((top - 2) * target.height / ref.height)),
    bottom: Math.min(target.height, Math.ceil((bottom + 2) * target.height / ref.height)),
  };
}

function axisMap(length, reference) {
  return Array.from({ length }, (_, i) => {
    const position = Math.max(0, Math.min(reference - 1, (i + 0.5) * reference / length - 0.5));
    const low = Math.floor(position);
    return { low, high: Math.min(low + 1, reference - 1), fraction: position - low };
  });
}

function predictRow(row) {
  const predicted = Buffer.allocUnsafe(row.length);
  if (!row.length) return predicted;
  predicted[0] = row[0];
  for (let i = 1; i < row.length; i++) {
    predicted[i] = (row[i] - row[i - 1]) & 0xff;
  }
  return predicted;
}

async function append(channel, row) {
  let bytes = row;
  if (channel.mode === 'rle') {
    bytes = packBits(row);
    channel.rowLengths.writeUInt16BE(bytes.length, channel.row++ * 2);
  } else if (channel.mode === 'zip_pred') {
    bytes = predictRow(row);
  }
  if (!channel.stream.write(bytes)) await once(channel.stream, 'drain');
}

function packBits(input) {
  const output = Buffer.allocUnsafe(input.length + Math.ceil(input.length / 128));
  let read = 0;
  let write = 0;
  while (read < input.length) {
    let repeated = 1;
    while (repeated < 128 && read + repeated < input.length && input[read + repeated] === input[read]) repeated++;
    if (repeated >= 3) {
      output[write++] = 257 - repeated;
      output[write++] = input[read];
      read += repeated;
      continue;
    }
    const start = read++;
    while (read < input.length && read - start < 128) {
      if (read + 2 < input.length && input[read] === input[read + 1] && input[read] === input[read + 2]) break;
      read++;
    }
    output[write++] = read - start - 1;
    input.copy(output, write, start, read);
    write += read - start;
  }
  return output.subarray(0, write);
}

async function readRow(handle, row) {
  let offset = 0;
  while (offset < row.length) {
    const { bytesRead } = await handle.read(row, offset, row.length - offset, null);
    if (!bytesRead) throw new Error('高清原图像素数据不完整');
    offset += bytesRead;
  }
}

async function renderChannels({ layers, merged, original, mini, ref, target, plates, overlay }) {
  const xAxis = axisMap(target.width, ref.width);
  const yAxis = axisMap(target.height, ref.height);
  const sourceRow = Buffer.alloc(target.width * 4);
  const read = await open(original, 'r');
  const counts = layers.map(() => 0);
  const ratio = Math.min(1, 640 / Math.max(target.width, target.height));
  const previewWidth = Math.max(1, Math.round(target.width * ratio));
  const previewHeight = Math.max(1, Math.round(target.height * ratio));
  const previews = layers.map(() => Buffer.alloc(previewWidth * previewHeight * 4));
  let previewRow = 0;
  try {
    for (let y = 0; y < target.height; y++) {
      await readRow(read, sourceRow);
      const upper = yAxis[y].low * ref.width;
      const lower = yAxis[y].high * ref.width;
      const dy = yAxis[y].fraction;
      const rows = layers.map(layer => y >= layer.top && y < layer.bottom
        ? CHANNELS.map(() => Buffer.alloc(layer.right - layer.left)) : null);
      const composite = CHANNELS.map(() => Buffer.allocUnsafe(target.width));
      for (let x = 0; x < target.width; x++) {
        const pixel = x * 4;
        const { low, high, fraction: dx } = xAxis[x];
        const a = (upper + low) * 4, b = (upper + high) * 4;
        const c = (lower + low) * 4, d = (lower + high) * 4;
        // Guide the interpolated mask with original-image colors near its edge.
        const distance = offset => {
          const delta = Math.abs(sourceRow[pixel] - mini[offset]) + Math.abs(sourceRow[pixel + 1] - mini[offset + 1])
            + Math.abs(sourceRow[pixel + 2] - mini[offset + 2]);
          return 1 + delta / 36;
        };
        let wa = (1 - dx) * (1 - dy), wb = dx * (1 - dy), wc = (1 - dx) * dy, wd = dx * dy;
        let winner = 0, opacity = 0;
        for (let i = 1; i < plates.length; i++) {
          if (!rows[i] || x < layers[i].left || x >= layers[i].right) continue;
          const mask = plates[i];
          const m0 = mask[a + 3], m1 = mask[b + 3], m2 = mask[c + 3], m3 = mask[d + 3];
          let alpha = m0;
          if (m0 !== m1 || m0 !== m2 || m0 !== m3) {
            const ga = wa / distance(a), gb = wb / distance(b), gc = wc / distance(c), gd = wd / distance(d);
            alpha = Math.round((ga * m0 + gb * m1 + gc * m2 + gd * m3) / (ga + gb + gc + gd));
          }
          if (alpha >= 24 && alpha >= opacity) {
            winner = i;
            opacity = alpha;
          }
        }
        const sourceAlpha = sourceRow[pixel + 3];
        // Keep the original beneath soft edges. Replace only the covered core
        // with the model background so moving the object exposes a filled area.
        const patch = winner && opacity >= 244;
        for (let band = 0; band < 4; band++) {
          const value = sourceRow[pixel + band];
          composite[band][x] = value;
          rows[0][band][x] = patch ? Math.round(wa * plates[0][a + band] + wb * plates[0][b + band]
            + wc * plates[0][c + band] + wd * plates[0][d + band]) : value;
          if (winner) rows[winner][band][x - layers[winner].left] = band === 3
            ? Math.round(sourceAlpha * (patch ? 1 : opacity / 255)) : value;
        }
        if (winner && sourceAlpha) counts[winner]++;
      }
      if (overlay && rows[plates.length]) {
        const row = rows[plates.length];
        const { left, top, right } = layers[plates.length];
        const width = right - left;
        for (let x = 0; x < width; x++) {
          const source = ((y - top) * width + x) * 4;
          const alpha = overlay[source + 3] / 255;
          const outputX = left + x;
          const baseAlpha = composite[3][outputX] / 255 * (1 - alpha);
          const total = alpha + baseAlpha;
          for (let band = 0; band < 4; band++) row[band][x] = overlay[source + band];
          if (!alpha) continue;
          for (let band = 0; band < 3; band++) {
            composite[band][outputX] = Math.round((alpha * row[band][x] + baseAlpha * composite[band][outputX]) / total);
          }
          composite[3][outputX] = Math.round(total * 255);
        }
      }
      if (y === Math.floor((previewRow + 0.5) * target.height / previewHeight)) {
        for (const [i, row] of rows.entries()) {
          if (!row) continue;
          for (let px = 0; px < previewWidth; px++) {
            const column = Math.floor((px + 0.5) * target.width / previewWidth) - layers[i].left;
            if (column < 0 || column >= row[0].length) continue;
            const start = (previewRow * previewWidth + px) * 4;
            for (let band = 0; band < 4; band++) previews[i][start + band] = row[band][column];
          }
        }
        previewRow++;
      }
      for (const [index, row] of rows.entries()) {
        if (row) await Promise.all(row.map((bytes, band) => append(layers[index].channels[band], bytes)));
      }
      await Promise.all(composite.map((bytes, band) => append(merged[band], bytes)));
    }
    if (counts.slice(1, plates.length).some(count => !count)) throw new Error('部分前景无法与高清原图匹配，请重新指定分层元素');
  } finally {
    await read.close();
  }
  return { previews, previewWidth, previewHeight };
}

export async function prepareArtworkPsd({ directory, sourceUrl, layerUrls, overlay }) {
  const input = path.join(directory, 'source.img');
  await fetchImage(sourceUrl, input);
  const target = await dimensions(input);
  const plates = [];
  let ref;
  for (const [index, url] of layerUrls.entries()) {
    const file = path.join(directory, 'plate.img');
    const raw = path.join(directory, 'plate.rgba');
    await fetchImage(url, file);
    const size = await dimensions(file);
    ref ??= size;
    if (size.width !== ref.width || size.height !== ref.height || size.width * size.height > 4_300_000) {
      throw new Error('分层参考图的像素尺寸不一致或超出 2K 范围');
    }
    if (Math.abs(size.width * target.height - size.height * target.width) > 2 * Math.max(target.width, target.height)) {
      throw new Error('分层参考图与原图的宽高比不同，无法准确对齐');
    }
    await decode(file, raw);
    plates.push(await readFile(raw));
    await Promise.all([unlink(raw), unlink(file)]);
  }

  const original = path.join(directory, 'source.rgba');
  const miniPath = path.join(directory, 'source-mini.rgba');
  await decode(input, miniPath, `scale=${ref.width}:${ref.height}:flags=area`);
  await decode(input, original);
  const mini = await readFile(miniPath);
  await Promise.all([unlink(input), unlink(miniPath)]);

  const bounds = [{ left: 0, top: 0, right: target.width, bottom: target.height },
    ...plates.slice(1).map(plate => locateBounds(plate, ref, target))];
  let overlayPixels;
  if (overlay) {
    const { width, height } = await dimensions(overlay.file);
    const { left, top } = overlay;
    if (left + width > target.width || top + height > target.height) throw new Error('画稿文字层尺寸与高清原图不匹配');
    const raw = path.join(directory, 'text.rgba');
    await decode(overlay.file, raw);
    overlayPixels = await readFile(raw);
    await unlink(raw);
    bounds.push({ left, top, right: left + width, bottom: top + height });
  }
  const layers = bounds.map((box, index) => makeLayer(directory, index,
    index === 0 ? '背景' : index === plates.length ? '平台文字（像素层）' : `前景 ${index}`, box));
  // Merged Image Data uses RLE (compression=1): universally supported by Photoshop, macOS Preview, and ffmpeg,
  // while shrinking solid alpha/flat regions dramatically vs raw uncompressed planes.
  const merged = CHANNELS.map((_, band) => channel(path.join(directory, `merged-${band}.rle`), { mode: 'rle', rows: target.height }));
  const allChannels = [...layers.flatMap(layer => layer.channels), ...merged];
  try {
    const { previews, previewWidth, previewHeight } = await renderChannels({
      layers, merged, original, mini, ref, target, plates, overlay: overlayPixels,
    });
    allChannels.forEach(({ stream }) => stream.end());
    await Promise.all(allChannels.map(({ done }) => done));
    for (const [index, preview] of previews.entries()) {
      const raw = path.join(directory, 'preview.rgba');
      await writeFile(raw, preview);
      await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pixel_format', 'rgba',
        '-video_size', `${previewWidth}x${previewHeight}`, '-i', raw, '-frames:v', '1', '-threads', '1',
        path.join(directory, `preview-${index}.png`)], { timeout: 30_000 });
      await unlink(raw);
    }
  } catch (error) {
    allChannels.forEach(({ stream }) => stream.destroy());
    await Promise.allSettled(allChannels.map(({ done }) => done));
    throw error;
  }
  await unlink(original);
  layers.reverse();
  const packed = await Promise.all(layers.map(async layer => {
    const sizes = await Promise.all(layer.channels.map(async ({ target: file }) => (await stat(file)).size));
    return { sizes, layer };
  }));
  const mergedRleSize = (await Promise.all(merged.map(async ({ target: file, rowLengths }) => (await stat(file)).size + rowLengths.length)))
    .reduce((sum, size) => sum + size, 0);
  const records = packed.map(({ sizes, layer }, index) => layerRecord(layer, index, sizes));
  const layerLength = 2 + records.reduce((sum, record, index) => sum + record.length
    + packed[index].sizes.reduce((total, size) => total + 2 + size, 0), 0);
  const pad = layerLength % 2;
  if (layerLength + mergedRleSize > 2_000_000_000) throw new Error('图层超过 PSD 约 2 GB 的容量，请减少分层元素');
  const header = Buffer.alloc(44);
  header.write('8BPS', 0);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(4, 12);
  header.writeUInt32BE(target.height, 14);
  header.writeUInt32BE(target.width, 18);
  header.writeUInt16BE(8, 22);
  header.writeUInt16BE(3, 24);
  header.writeUInt32BE(8 + layerLength + pad, 34);
  header.writeUInt32BE(layerLength + pad, 38);
  header.writeInt16BE(-layers.length, 42);

  const output = path.join(directory, 'artwork.psd');
  const zipWithPrediction = Buffer.from([0, 3]);
  const rle = Buffer.from([0, 1]);
  await pipeline(async function* () {
    yield header;
    yield* records;
    for (const layer of layers) for (const { target: file } of layer.channels) {
      yield zipWithPrediction;
      yield* createReadStream(file);
    }
    yield Buffer.alloc(pad + 4);
    yield rle;
    for (const { rowLengths } of merged) yield rowLengths;
    for (const { target: file } of merged) yield* createReadStream(file);
  }, createWriteStream(output));
  await Promise.all(allChannels.map(({ target: file }) => unlink(file)));
  return output;
}

if (!isMainThread) {
  prepareArtworkPsd(workerData).then(
    filename => parentPort.postMessage({ filename }),
    error => parentPort.postMessage({ error: error.message }),
  );
}
