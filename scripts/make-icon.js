const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const SIZE = 1024;
const LOGO_PATH = path.join(__dirname, '../src/renderer/assets/icon-mark.svg');
const OUT_DIR = path.join(__dirname, '../build');
const ICON_PNG = path.join(OUT_DIR, 'icon.png');
const ICONSET_DIR = path.join(OUT_DIR, 'icon.iconset');
const ICNS_PATH = path.join(OUT_DIR, 'icon.icns');

fs.mkdirSync(OUT_DIR, { recursive: true });

async function main() {
  // Scale mark to fit with padding, invert to white on dark square
  const padding = Math.round(SIZE * 0.22);
  const target = SIZE - padding * 2;
  const MARK_W = 87;
  const MARK_H = 84;
  const targetW = MARK_W >= MARK_H ? target : Math.round(target * (MARK_W / MARK_H));
  const targetH = MARK_H >= MARK_W ? target : Math.round(target * (MARK_H / MARK_W));

  const logo = await sharp(LOGO_PATH, { density: 1024 })
    .resize(targetW, targetH)
    .negate({ alpha: false })
    .toBuffer();

  await sharp({
    create: {
      width: SIZE,
      height: SIZE,
      channels: 4,
      background: { r: 10, g: 10, b: 10, alpha: 1 },
    },
  })
    .composite([{ input: logo, top: Math.round((SIZE - targetH) / 2), left: Math.round((SIZE - targetW) / 2) }])
    .png()
    .toFile(ICON_PNG);

  console.log(`icon.png written`);

  // Generate .icns via iconset (macOS only)
  if (process.platform !== 'darwin') {
    console.log('Skipping .icns (macOS only)');
    return;
  }

  fs.mkdirSync(ICONSET_DIR, { recursive: true });

  const sizes = [16, 32, 64, 128, 256, 512, 1024];
  for (const s of sizes) {
    const isRetina = s > 512;
    const logicalSize = isRetina ? s / 2 : s;
    const suffix = isRetina ? `@2x` : '';
    const name = `icon_${logicalSize}x${logicalSize}${suffix}.png`;
    await sharp(ICON_PNG).resize(s, s).toFile(path.join(ICONSET_DIR, name));
    // Also write the non-retina variants for 32 and 128 at double size
    if (!isRetina && s <= 512 && s * 2 <= SIZE) {
      const name2x = `icon_${s}x${s}@2x.png`;
      await sharp(ICON_PNG).resize(s * 2, s * 2).toFile(path.join(ICONSET_DIR, name2x));
    }
  }

  execSync(`iconutil -c icns "${ICONSET_DIR}" -o "${ICNS_PATH}"`);
  fs.rmSync(ICONSET_DIR, { recursive: true });
  console.log(`icon.icns written`);
}

main().catch((err) => { console.error(err); process.exit(1); });
