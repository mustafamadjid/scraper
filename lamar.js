// Cari lowongan JobStreet sesuai keyword di config.js, lalu lamar.
//
// Pakai:  bun lamar.js
//
// Login dilakukan sendiri di jendela browser. Sesi login tersimpan di folder
// browser-profile/ (jangan dibagikan ke siapa pun).

import { createInterface } from 'node:readline/promises';
import { chromium } from 'playwright';
import config from './config.js';

const BASE_URL = process.env.BASE_URL || 'https://id.jobstreet.com';
const HISTORY_FILE = 'output/lamaran.json';
const MAKS_LANGKAH = 8;

const rl = createInterface({ input: process.stdin, output: process.stdout });
const tanya = async (teks) => (await rl.question(teks)).trim().toLowerCase();

const slug = (teks) => teks.trim().replace(/\s+/g, '-');

// Kalau situs meminta verifikasi / menolak akses, script berhenti dan
// menyerahkannya ke Anda. Tidak ada upaya melewatinya secara otomatis.
async function buka(page, url) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
  const judul = await page.title();
  if ([403, 429].includes(res?.status()) || /just a moment|attention required|access denied/i.test(judul)) {
    console.log(`\nSitus meminta verifikasi atau menolak akses (${res?.status()}).`);
    const jawab = await tanya('Selesaikan sendiri di browser lalu tekan Enter, atau ketik "q" untuk berhenti: ');
    const masihDiblokir = /just a moment|attention required|access denied/i.test(await page.title());
    if (jawab === 'q' || masihDiblokir) throw new Error('Diblokir situs, script dihentikan.');
  }
}

async function cariLowongan(page, keyword) {
  await buka(page, `${BASE_URL}/id/${slug(keyword)}-jobs/in-${slug(config.lokasi)}`);
  const link = page.locator('a[data-automation="jobTitle"]');
  await link.first().waitFor({ timeout: 15_000 }).catch(() => {});

  const hasil = await link.evaluateAll((elemen) =>
    elemen.map((a) => ({ judul: a.textContent.trim(), href: a.getAttribute('href') })),
  );

  return hasil
    .map(({ judul, href }) => ({ judul, id: href?.match(/\/job\/(\d+)/)?.[1] }))
    .filter(({ judul, id }) => {
      const kata = config.judulHarusMengandung;
      return id && (kata.length === 0 || kata.some((k) => judul.toLowerCase().includes(k.toLowerCase())));
    });
}

async function terkirim(page) {
  if (/\/apply\/success/.test(page.url())) return true;
  return page.getByText(/lamaran(mu| anda)? (telah|sudah) (ter)?kirim|application (has been )?sent/i)
    .first().isVisible().catch(() => false);
}

// Kembalikan status: 'terkirim', 'dilewati', atau 'eksternal'
async function lamar(page, lowongan) {
  await buka(page, `${BASE_URL}/id/job/${lowongan.id}`);

  const tombol = page.locator('[data-automation="job-detail-apply"]').first();
  await tombol.waitFor({ timeout: 15_000 }).catch(() => {});
  if (!(await tombol.isVisible())) {
    console.log('  Tombol lamar tidak ada (sudah dilamar atau lowongan ditutup).');
    return 'dilewati';
  }
  // Tanpa "Lamaran Cepat", tombolnya mengarah ke situs perusahaan
  if (!/cepat|quick/i.test(await tombol.innerText())) return 'eksternal';

  await buka(page, `${BASE_URL}/id/job/${lowongan.id}/apply`);

  const tombolKirim = page.getByRole('button', { name: /^(kirim lamaran|submit application)$/i });
  const tombolLanjut = page.getByRole('button', { name: /^(lanjut|lanjutkan|continue)$/i });

  for (let langkah = 0; langkah < MAKS_LANGKAH; langkah++) {
    await tombolKirim.or(tombolLanjut).first().waitFor({ timeout: 15_000 }).catch(() => {});

    if (await tombolKirim.isVisible()) {
      if (!config.kirimOtomatis) break;
      await tombolKirim.click();
      await page.waitForTimeout(4000);
      if (await terkirim(page)) return 'terkirim';
      break;
    }
    if (!(await tombolLanjut.isVisible())) break;

    const sebelum = page.url();
    await tombolLanjut.click();
    await page.waitForTimeout(2000);
    // Halaman tidak pindah: biasanya ada pertanyaan wajib yang belum diisi
    if (page.url() === sebelum && (await page.locator('[aria-invalid="true"]').count()) > 0) break;
  }

  // Pertanyaan dari perusahaan sengaja tidak dijawab otomatis
  console.log('  Periksa formulir di browser, lengkapi, lalu kirim kalau sudah sesuai.');
  const jawab = await tanya('  Enter kalau sudah selesai, "s" untuk lewati, "q" untuk berhenti: ');
  if (jawab === 'q') throw new Error('Dihentikan oleh Anda.');
  if (jawab === 's') return 'dilewati';
  if (await terkirim(page)) return 'terkirim';
  return (await tanya('  Lamarannya sudah terkirim? (y/n): ')) === 'y' ? 'terkirim' : 'dilewati';
}

async function main() {
  const file = Bun.file(HISTORY_FILE);
  const riwayat = (await file.exists()) ? await file.json() : {};

  const context = await chromium.launchPersistentContext('browser-profile', {
    channel: 'msedge',
    headless: false,
    viewport: null,
  });

  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await buka(page, `${BASE_URL}/id`);
    await tanya('Login ke akun JobStreet di browser (kalau belum), lalu tekan Enter di sini... ');

    let jumlah = 0;
    for (const keyword of config.keywords) {
      if (jumlah >= config.maksLamaran) break;

      const daftar = await cariLowongan(page, keyword);
      console.log(`\nKeyword "${keyword}": ${daftar.length} lowongan cocok`);

      for (const lowongan of daftar) {
        if (jumlah >= config.maksLamaran) break;
        if (['terkirim', 'eksternal'].includes(riwayat[lowongan.id]?.status)) continue;

        console.log(`- ${lowongan.judul}`);
        const status = await lamar(page, lowongan);
        console.log(`  Status: ${status}`);
        if (status === 'terkirim') jumlah++;

        riwayat[lowongan.id] = {
          judul: lowongan.judul,
          status,
          link: `${BASE_URL}/id/job/${lowongan.id}`,
          waktu: new Date().toISOString(),
        };
        // Disimpan setiap kali supaya tidak melamar dua kali kalau script mati
        await Bun.write(HISTORY_FILE, JSON.stringify(riwayat, null, 2));
        await page.waitForTimeout(config.jedaDetik * 1000);
      }
    }
    console.log(`\nSelesai: ${jumlah} lamaran terkirim. Riwayat di ${HISTORY_FILE}`);
  } finally {
    await context.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rl.close();
}
