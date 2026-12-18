import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

// Only deduplicate an exact suffix/prefix overlap. Keep repeated requirements elsewhere.
export function mergeScreenshots(pages: string[]) {
  const lines: string[] = [];
  for (const page of pages) {
    const next = page.split(/\r?\n/)
      .map(line => line.trim().replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, ''))
      .filter(Boolean);
    let overlap = Math.min(lines.length, next.length);
    while (overlap && !next.slice(0, overlap).every((line, i) => line === lines[lines.length - overlap + i])) overlap--;
    lines.push(...next.slice(overlap));
  }
  return lines.join('\n');
}

export async function recognizeScreenshots(images: Buffer[]) {
  const { createWorker } = await import('tesseract.js');
  const resolve = createRequire(import.meta.url).resolve;
  // Tesseract needs both language files in one directory. Only language data touches disk.
  const langPath = await mkdtemp(join(tmpdir(), 'resume-pilot-lang-'));
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let deadline: NodeJS.Timeout | undefined;
  try {
    for (const code of ['chi_sim', 'eng']) {
      const file = code + '.traineddata.gz';
      await copyFile(resolve(`@tesseract.js-data/${code}/4.0.0_best_int/${file}`), join(langPath, file));
    }
    worker = await new Promise<Awaited<ReturnType<typeof createWorker>>>((accept, reject) => {
      deadline = setTimeout(() => reject(new Error('文字识别初始化超时')), 30_000);
      createWorker('eng+chi_sim', undefined, { langPath, cacheMethod: 'none', errorHandler: reject })
        .then(accept, reject);
    });
    clearTimeout(deadline);
    if (!worker) throw new Error('文字识别初始化失败');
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
    clearTimeout(deadline);
    await worker?.terminate();
    await rm(langPath, { recursive: true, force: true });
  }
}
