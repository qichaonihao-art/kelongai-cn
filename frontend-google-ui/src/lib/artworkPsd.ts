export interface ArtworkPsdLayer {
  name: string;
  pixels: Uint8ClampedArray;
}

// PSD v1, 8-bit RGB. Use raw planar channels to keep this export dependency-free.
// The file stores layer records top-first, followed by their channel data.
export function writeArtworkPsd(width: number, height: number, layers: ArtworkPsdLayer[], composite: Uint8ClampedArray): Blob {
  const pixelCount = width * height;
  const channelLength = pixelCount + 2;
  const topFirst = [...layers].reverse();
  const records = topFirst.map(({ name }, index) => {
    const fallbackName = `Layer ${layers.length - index}`;
    const pascalLength = Math.ceil((1 + fallbackName.length) / 4) * 4;
    const unicodeLength = 4 + name.length * 2;
    const extraLength = 8 + pascalLength + 12 + unicodeLength;
    const record = new ArrayBuffer(58 + extraLength);
    const view = new DataView(record);
    view.setUint32(8, height);
    view.setUint32(12, width);
    view.setUint16(16, 4);
    [0, 1, 2, -1].forEach((channel, position) => {
      view.setInt16(18 + position * 6, channel);
      view.setUint32(20 + position * 6, channelLength);
    });
    view.setUint32(42, 0x3842494d); // 8BIM
    view.setUint32(46, 0x6e6f726d); // norm
    view.setUint8(50, 255);
    view.setUint32(54, extraLength);
    view.setUint8(66, fallbackName.length);
    new Uint8Array(record, 67, fallbackName.length).set(new TextEncoder().encode(fallbackName));
    const unicodeOffset = 66 + pascalLength;
    view.setUint32(unicodeOffset, 0x3842494d);
    view.setUint32(unicodeOffset + 4, 0x6c756e69); // luni
    view.setUint32(unicodeOffset + 8, unicodeLength);
    view.setUint32(unicodeOffset + 12, name.length);
    for (let char = 0; char < name.length; char++) view.setUint16(unicodeOffset + 16 + char * 2, name.charCodeAt(char));
    return record;
  });
  const layerInfoLength = 2 + records.reduce((total, record) => total + record.byteLength, 0)
    + layers.length * 4 * channelLength;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  view.setUint32(0, 0x38425053); // 8BPS
  view.setUint16(4, 1);
  view.setUint16(12, 3);
  view.setUint32(14, height);
  view.setUint32(18, width);
  view.setUint16(22, 8);
  view.setUint16(24, 3);
  view.setUint32(34, 8 + layerInfoLength);
  view.setUint32(38, layerInfoLength);
  view.setInt16(42, layers.length);

  const layerChannels = topFirst.map(({ pixels }) => {
    const bytes = new Uint8Array(4 * channelLength);
    for (let channel = 0; channel < 4; channel++) {
      const start = channel * channelLength + 2;
      for (let pixel = 0; pixel < pixelCount; pixel++) bytes[start + pixel] = pixels[pixel * 4 + channel];
    }
    return bytes.buffer;
  });
  const merged = new Uint8Array(2 + 3 * pixelCount);
  for (let channel = 0; channel < 3; channel++) {
    const start = 2 + channel * pixelCount;
    for (let pixel = 0; pixel < pixelCount; pixel++) merged[start + pixel] = composite[pixel * 4 + channel];
  }
  return new Blob([header, ...records, ...layerChannels, new ArrayBuffer(4), merged.buffer], { type: 'image/vnd.adobe.photoshop' });
}
