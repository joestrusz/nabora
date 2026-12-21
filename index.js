import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { createObjectCsvWriter } from 'csv-writer';
import yts from 'yt-search';
import { YtDlp } from 'ytdlp-nodejs';

const ytdlp = new YtDlp();
const outputDir = path.resolve('./mp3');

// Ensure the mp3 folder exists
fs.mkdirSync(outputDir, { recursive: true });

const SCREENSHOTS_DIR = './screenshots';
const OUTPUT_CSV = './pandora_tracks.csv';
const VALID_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const csvWriter = createObjectCsvWriter({
  path: OUTPUT_CSV,
  header: [
    { id: 'filename', title: 'Relative Path' },
    { id: 'song', title: 'Song Title' },
    { id: 'artist', title: 'Artist Name' },
    { id: 'youtubeUrl', title: 'YouTube Link' },
    { id: 'mp3FilePath', title: 'MP3 File Path' }, // <-- Added column
  ],
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanOcrText(str) {
  if (!str) return 'Unknown';
  return str
    .replace(/\s+\[?E\]?$/i, '')
    .replace(/[^a-zA-Z0-9)\]'!?]+$/, '')
    .trim();
}

async function findYouTubeLink(song, artist) {
  try {
    const query = `${song} ${artist} official audio`;
    const result = await yts(query);
    const topVideo = result.videos?.[0];

    return topVideo ? topVideo.url : 'Not Found';
  } catch (error) {
    console.error(`  -> YouTube lookup failed for "${song}":`, error.message);
    return 'Lookup Error';
  }
}

/**
 * Downloads the YouTube audio as an MP3 and returns the saved file path.
 * @param {string} youtubeUrl - The matched YouTube watch URL
 * @param {{ song: string, artist: string, filename: string }} trackInfo - Track metadata
 * @returns {Promise<string>} The saved MP3 path or a status message
 */
async function processYouTubeTrack(youtubeUrl, trackInfo) {
  if (!youtubeUrl || !youtubeUrl.startsWith('http')) {
    console.log(`  -> Skipping download (no valid URL for "${trackInfo.song}")`);
    return 'Skipped (No URL)';
  }

  try {
    const result = await ytdlp
      .download(youtubeUrl)
      .extractAudio()
      .audioFormat('mp3')
      .output(outputDir)
      .run();

    const mp3FilePath = result?.filePaths?.[0];

    if (!mp3FilePath) {
      console.log(`  -> Warning: Download finished, but no file path returned for "${trackInfo.song}"`);
      return 'Unknown Path';
    }

    const mp3FileName = path.basename(mp3FilePath);
    console.log('  -> Saved File Name:', mp3FileName);
    console.log('  -> Saved Full Path:', mp3FilePath);

    return mp3FilePath;
  } catch (error) {
    console.error(`  -> Download failed for "${trackInfo.song}":`, error.message);
    return 'Download Failed';
  }
}

async function isPandoraScreenshot(imagePath, metadata, worker) {
  const { width, height } = metadata;

  if (height / width < 1.5) {
    return { valid: false, reason: 'Not portrait aspect ratio' };
  }

  const fileName = path.basename(imagePath).toLowerCase();
  if (fileName.includes('pandora')) {
    return { valid: true };
  }

  const [headerBuffer, footerBuffer] = await Promise.all([
    sharp(imagePath)
      .extract({
        left: Math.floor(width * 0.05),
        top: Math.floor(height * 0.03),
        width: Math.floor(width * 0.90),
        height: Math.floor(height * 0.15),
      })
      .grayscale()
      .normalize()
      .toBuffer(),
    sharp(imagePath)
      .extract({
        left: Math.floor(width * 0.02),
        top: Math.floor(height * 0.88),
        width: Math.floor(width * 0.96),
        height: Math.floor(height * 0.10),
      })
      .grayscale()
      .normalize()
      .toBuffer(),
  ]);

  const [headerRes, footerRes] = await Promise.all([
    worker.recognize(headerBuffer),
    worker.recognize(footerBuffer),
  ]);

  const combinedText = `${headerRes.data.text} ${footerRes.data.text}`
    .toUpperCase()
    .replace(/\s+/g, ' ');

  const pandoraKeywords = [
    'NOW PLAYING',
    'RADIO',
    'MY COLLECTION',
    'FOR YOU',
    'STATION',
    'PLAYLIST',
    'PANDORA',
  ];

  const matched = pandoraKeywords.some((kw) => combinedText.includes(kw));

  return {
    valid: matched,
    reason: matched ? '' : `No Pandora keywords found (Saw: "${combinedText.slice(0, 60).trim()}")`,
  };
}

async function preprocessTrackArea(imagePath, metadata) {
  const { width, height } = metadata;

  const cropRegion = {
    left: Math.floor(width * 0.05),
    top: Math.floor(height * 0.58),
    width: Math.floor(width * 0.78),
    height: Math.floor(height * 0.20),
  };

  return sharp(imagePath)
    .extract(cropRegion)
    .grayscale()
    .normalize()
    .threshold(160)
    .toBuffer();
}

async function processScreenshots() {
  const entries = fs.readdirSync(SCREENSHOTS_DIR, {
    recursive: true,
    withFileTypes: true,
  });

  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath || entry.path, entry.name))
    .filter((fullPath) => VALID_EXTENSIONS.has(path.extname(fullPath).toLowerCase()));

  if (files.length === 0) {
    console.log(`No images found in ${SCREENSHOTS_DIR} or its subfolders.`);
    return;
  }

  console.log(`Found ${files.length} image(s). Scanning for Pandora screenshots...`);
  const worker = await createWorker('eng');
  const records = [];
  let skippedCount = 0;

  for (const fullPath of files) {
    const relativePath = path.relative(SCREENSHOTS_DIR, fullPath);

    try {
      const metadata = await sharp(fullPath).metadata();
      const check = await isPandoraScreenshot(fullPath, metadata, worker);

      if (!check.valid) {
        console.log(`Skipping: ${relativePath} -> ${check.reason}`);
        skippedCount++;
        continue;
      }

      console.log(`Processing Pandora screenshot: ${relativePath}...`);
      const croppedBuffer = await preprocessTrackArea(fullPath, metadata);
      const { data: { text } } = await worker.recognize(croppedBuffer);

      const lines = text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 1);

      const song = cleanOcrText(lines[0]);
      const rawArtist = lines[1] ? lines[1].split(' - ')[0] : '';
      const artist = cleanOcrText(rawArtist);

      if (song === 'Unknown' || artist === 'Unknown') {
        console.log(`  -> Skipped (Could not parse song/artist cleanly)`);
        skippedCount++;
        continue;
      }

      console.log(`  -> Found: "${song}" by "${artist}". Searching YouTube...`);
      const youtubeUrl = await findYouTubeLink(song, artist);
      console.log(`  -> YouTube: ${youtubeUrl}`);

      // Capture the returned mp3FilePath
      const mp3FilePath = await processYouTubeTrack(youtubeUrl, {
        song,
        artist,
        filename: relativePath,
      });

      // Include mp3FilePath in the CSV record
      records.push({
        filename: relativePath,
        song,
        artist,
        youtubeUrl,
        mp3FilePath,
      });

      await sleep(500);
    } catch (error) {
      console.error(`  -> Failed to process ${relativePath}:`, error.message);
    }
  }

  await worker.terminate();

  if (records.length > 0) {
    await csvWriter.writeRecords(records);
    console.log(`\nDone! Saved ${records.length} Pandora tracks to ${OUTPUT_CSV} (Skipped ${skippedCount} images).`);
  } else {
    console.log(`\nNo valid Pandora screenshots found (Skipped ${skippedCount} images).`);
  }
}

processScreenshots();
