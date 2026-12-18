import sharp from 'sharp';

// Only deduplicate an exact suffix/prefix overlap. Keep repeated requirements elsewhere.
export function mergeScreenshots(pages: string[]) {
  const lines: string[] = [];
  for (const page of pages) {
    const next = page.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    let overlap = Math.min(lines.length, next.length);
    while (overlap && !next.slice(0, overlap).every((line, i) => line === lines[lines.length - overlap + i])) overlap--;
    lines.push(...next.slice(overlap));
  }
  return lines.join('\n');
}

export async function recognizeScreenshots(images: Buffer[]) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('chi_sim+eng');
  try {
    const pages: string[] = [];
    for (const image of images) {
      const input = sharp(image, { limitInputPixels: 24_000_000 });
      const { format, pages: frames } = await input.metadata();
      if (!format || !['png', 'jpeg', 'webp'].includes(format) || (frames || 1) > 1) throw new Error('截图格式无效');
      const png = await input.rotate().resize({ width: 1800, withoutEnlargement: true }).flatten({ background: 'white' }).png().toBuffer();
      const { data } = await worker.recognize(png);
      pages.push(data.text);
    }
    const text = mergeScreenshots(pages);
    if (!text || text.length > 50_000) throw new Error('请调整截图范围');
    return text;
  } finally {
    await worker.terminate();
  }
}
