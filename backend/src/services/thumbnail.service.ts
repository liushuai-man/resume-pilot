import { chromium, type Browser } from 'playwright-core';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let browser: Browser | null = null;

// 预览图尺寸 (A4比例: 210:297)
const PREVIEW_WIDTH = 1200;
const PREVIEW_HEIGHT = 1697;

// 缩略图尺寸
const THUMBNAIL_WIDTH = 300;
const THUMBNAIL_HEIGHT = 424;

async function initBrowser() {
  if (!browser) {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROMIUM_PATH || undefined,
    });
  }
  return browser;
}

export async function generatePreviewImage(
  htmlContent: string,
  outputPath: string
): Promise<string> {
  const browser = await initBrowser();
  const page = await browser.newPage();

  try {
    await page.setViewportSize({ width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT });
    await page.setContent(htmlContent, { waitUntil: 'load' });
    await page.evaluate('document.fonts.ready');

    await page.screenshot({
      path: outputPath,
      type: 'png',
      fullPage: true,
    });

    return outputPath;
  } finally {
    await page.close();
  }
}

export async function generateThumbnailFromPreview(
  previewPath: string,
  outputPath: string
): Promise<string> {
  const sharp = (await import('sharp')).default;
  await sharp(previewPath)
    .resize({
      width: THUMBNAIL_WIDTH,
      height: THUMBNAIL_HEIGHT,
      fit: 'cover',
    })
    .webp({ quality: 80 })
    .toFile(outputPath);

  return outputPath;
}

export async function closeBrowser() {
  if (browser) {
    await browser.close();
    browser = null;
  }
}

export async function ensureTemplateDirExists(
  templateId: string
): Promise<void> {
  const templateDir = path.join(__dirname, '../uploads/templates', templateId);
  await fs.mkdir(templateDir, { recursive: true });
}
