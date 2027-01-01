import sharp from 'sharp';
// Simple generated placeholder icon: amber "C" on slate-900. Replace with final art before store submission.
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" rx="${pad ? 0 : 96}" fill="#0f172a"/>
<text x="50%" y="54%" font-family="Arial, Helvetica, sans-serif" font-size="${pad ? 300 : 340}" font-weight="800" fill="#f59e0b" text-anchor="middle" dominant-baseline="middle">C</text>
</svg>`;
for (const [name, size, pad] of [['icon-192.png',192,false],['icon-512.png',512,false],['icon-maskable-512.png',512,true],['apple-touch-icon.png',180,true]]) {
  await sharp(Buffer.from(svg(pad))).resize(size,size).png().toFile(`public/icons/${name}`);
  console.log(name);
}
