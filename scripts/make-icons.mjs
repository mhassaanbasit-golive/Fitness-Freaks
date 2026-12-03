import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const publicDir = path.resolve(process.cwd(), 'public');
const svgPath = path.join(publicDir, 'icon.svg');

if (!fs.existsSync(svgPath)) {
  console.error('Missing public/icon.svg');
  process.exit(1);
}

const svgBuffer = fs.readFileSync(svgPath);

async function makeIcon(filename, size, paddingRatio = 0) {
  const outPath = path.join(publicDir, filename);
  if (paddingRatio > 0) {
    const innerSize = Math.round(size * (1 - paddingRatio * 2));
    const inner = await sharp(svgBuffer).resize(innerSize, innerSize).png().toBuffer();
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: '#070707',
      },
    })
      .composite([{ input: inner, gravity: 'center' }])
      .png()
      .toFile(outPath);
  } else {
    await sharp(svgBuffer).resize(size, size).png().toFile(outPath);
  }
}

await makeIcon('pwa-192x192.png', 192);
await makeIcon('pwa-512x512.png', 512);
await makeIcon('pwa-maskable-512x512.png', 512, 0.14);
await makeIcon('apple-touch-icon.png', 180);

console.log('Generated PWA PNG icons in public/');
