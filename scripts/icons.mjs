import sharp from 'sharp';
import fs from 'node:fs/promises';
const paths={
 chat:'<path d="M25 28h78v57H56L35 101V85H25z"/><path d="M44 49h40M44 63h28"/>',
 phone:'<path d="M38 23c-9 0-15 8-13 17 8 35 29 56 64 64 9 2 17-4 17-13V77L83 66l-10 13c-11-5-19-13-24-24l13-10-11-23z"/>',
 video:'<rect x="19" y="35" width="67" height="58" rx="12"/><path d="m86 53 25-15v52L86 75z"/>',
 settings:'<path d="M54 17h20l5 16 15 9 16-3 10 17-11 13v18l11 13-10 17-16-3-15 9-5 16H54l-5-16-15-9-16 3L8 100l11-13V69L8 56l10-17 16 3 15-9z" transform="translate(0 -10) scale(1 .96)"/><circle cx="64" cy="64" r="18"/>',
 user:'<circle cx="64" cy="42" r="20"/><path d="M25 107c0-25 17-39 39-39s39 14 39 39"/>',
 group:'<circle cx="48" cy="45" r="17"/><circle cx="86" cy="51" r="13"/><path d="M15 107c0-24 14-37 33-37s33 13 33 37M88 78c17 0 26 12 26 29"/>',
 channel:'<path d="m25 53 70-24v70L25 75zM25 53v22M44 81l8 25h18L59 86"/><path d="M108 48v32"/>',
 story:'<circle cx="64" cy="64" r="43"/><path d="M64 36v56M36 64h56M44 44l40 40M84 44 44 84"/>'
};
await fs.mkdir('public/icons',{recursive:true});
for(const [name,body] of Object.entries(paths)){const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><g fill="none" stroke="#1688ed" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;await fs.writeFile(`public/icons/${name}.svg`,svg);await sharp(Buffer.from(svg)).png().toFile(`public/icons/${name}.png`);await sharp(Buffer.from(svg)).webp({quality:90}).toFile(`public/icons/${name}.webp`);}
console.log('Created 8 SVG, PNG and WebP icons.');
