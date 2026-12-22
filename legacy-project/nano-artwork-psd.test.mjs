import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { prepareArtworkPsd } from './nano-artwork-psd.mjs';
import { planNanoImage } from './nano-banana-image.mjs';

const origin = 'https://fixture.test';
test('upscale request uses the selected tier and inserts only the required 8K intermediate', () => {
  const source = { sourceUrl: origin + '/original.png', sourceResolution: '1k' };
  for (const resolution of ['2K', '4K', '8K']) {
    const body = { nano_action: 'upscale', source_width: 1024, source_height: 1024, resolution };
    const plan = planNanoImage({ body, ...source });
    assert.equal(plan.resolution, resolution);
    assert.equal(plan.payload.resolution, resolution === '8K' ? '2K' : resolution);
    assert.equal(plan.intermediate, resolution === '8K');
  }
  assert.throws(() => planNanoImage({ ...source, sourceResolution: '4k',
    body: { nano_action: 'upscale', source_width: 4096, source_height: 2160, resolution: '2K' } }), /已达到/);
});

function pixelFromPackBits(packed, index) {
  for (let position = 0; position < packed.length;) {
    const control = packed.readInt8(position++);
    if (control >= 0) {
      if (index <= control) return packed[position + index];
      position += control + 1;
      index -= control + 1;
    } else if (control !== -128) {
      if (index < 1 - control) return packed[position];
      position++;
      index -= 1 - control;
    }
  }
  throw new Error('RLE row did not provide the expected pixel');
}

function pixelFromZipPrediction(compressed, rowWidth, rowIndex, colIndex) {
  const raw = inflateSync(compressed);
  const start = rowIndex * rowWidth;
  let value = 0;
  for (let x = 0; x <= colIndex; x++) {
    value = (value + raw[start + x]) & 0xff;
  }
  return value;
}

test('native PSD preserves original foreground pixels and writes an independent text layer', async () => {
  const scale = process.env.KELONG_TEST_8K === '1' ? 128 : 1;
  const width = 64 * scale;
  const height = 36 * scale;
  const directory = await mkdtemp(path.join(tmpdir(), 'nano-psd-test-'));
  const raw = path.join(directory, 'fixture.rgba');
  const originalFetch = globalThis.fetch;
  async function image(name, w, h, getColor) {
    const rgba = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set(getColor(x, y), (y * w + x) * 4);
    await writeFile(raw, rgba);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${w}x${h}`,
      '-i', raw, '-frames:v', '1', '-threads', '1', path.join(directory, name)]);
  }
  let file;
  try {
    const background = [12, 28, 71, 255];
    const originalPixel = [207, 52, 47, 255];
    const testX = width / 2, testY = height / 2;
    await image('original.png', width, height, (x, y) => {
      if (x === testX && y === testY) return originalPixel;
      return x >= width / 4 && x < 3 * width / 4 && y >= height / 4 && y < 3 * height / 4 ? [240, 60, 30, 255] : background;
    });
    await image('background.png', 16, 9, () => background);
    await image('subject.png', 16, 9, (x, y) => x >= 4 && x < 12 && y >= 2 && y < 7 ? [255, 225, 0, 255] : [0, 0, 0, 0]);
    await image('text.png', 4, 3, () => [0, 220, 200, 200]);
    globalThis.fetch = async url => new Response(Readable.toWeb(createReadStream(path.join(directory, new URL(url).pathname.slice(1)))));
    const output = await prepareArtworkPsd({ directory, sourceUrl: origin + '/original.png',
      layerUrls: [origin + '/background.png', origin + '/subject.png'],
      overlay: { file: path.join(directory, 'text.png'), left: 4, top: 4 },
    });
    file = await open(output);
    const header = Buffer.alloc(1024);
    await file.read(header, 0, header.length, 0);
    assert.equal(header.toString('ascii', 0, 4), '8BPS');
    assert.equal(header.readUInt32BE(18), width);
    assert.equal(header.readUInt32BE(14), height);
    assert.equal(header.readInt16BE(42), -3);
    let position = 44;
    const layers = [];
    for (let index = 0; index < 3; index++) {
      const box = [0, 4, 8, 12].map(offset => header.readInt32BE(position + offset));
      layers.push({ box, lengths: [20, 26, 32, 38].map(offset => header.readUInt32BE(position + offset)) });
      position += 58 + header.readUInt32BE(position + 54);
    }
    assert.deepEqual(layers[0].box, [4, 4, 7, 8]);
    const expected = [[0, 220, 200, 200], originalPixel, background];
    for (const [index, { box: [top, left, bottom, right], lengths }] of layers.entries()) {
      const testRow = index ? testY - top : 0;
      const testColumn = index ? testX - left : 0;
      const rowWidth = right - left;
      const values = [];
      for (const length of lengths) {
        const channelData = Buffer.alloc(length);
        await file.read(channelData, 0, length, position);
        assert.equal(channelData.readUInt16BE(0), 3, 'layer channel should use ZIP with prediction');
        values.push(pixelFromZipPrediction(channelData.subarray(2), rowWidth, testRow, testColumn));
        position += length;
      }
      assert.deepEqual(values, expected[index]);
    }
    const mergedStart = 38 + header.readUInt32BE(34);
    const mergedComp = Buffer.alloc(2);
    await file.read(mergedComp, 0, 2, mergedStart);
    assert.equal(mergedComp.readUInt16BE(0), 1, 'merged image data should use RLE compression');
    const rowTableBytes = 4 * height * 2;
    const rowTable = Buffer.alloc(rowTableBytes);
    await file.read(rowTable, 0, rowTableBytes, mergedStart + 2);
    let dataCursor = mergedStart + 2 + rowTableBytes;
    for (let band = 0; band < 4; band++) {
      let targetRowOffset = dataCursor;
      for (let y = 0; y < height; y++) {
        const len = rowTable.readUInt16BE((band * height + y) * 2);
        if (y === testY) {
          const rowBytes = Buffer.alloc(len);
          await file.read(rowBytes, 0, len, targetRowOffset);
          assert.equal(pixelFromPackBits(rowBytes, testX), originalPixel[band]);
        }
        targetRowOffset += len;
      }
      dataCursor = targetRowOffset;
    }
    execFileSync('ffmpeg', ['-v', 'error', '-i', output, '-frames:v', '1', '-f', 'null', '-']);
  } finally {
    globalThis.fetch = originalFetch;
    await file?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
