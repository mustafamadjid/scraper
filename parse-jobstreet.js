// Baca halaman JobStreet yang Anda simpan sendiri dari browser (Ctrl+S),
// lalu ubah daftar lowongannya menjadi JSON dan CSV.
// Script ini tidak mengakses internet.
//
// Pakai:
//   1. Simpan tiap halaman hasil pencarian ke folder input/
//   2. bun parse-jobstreet.js

import { readdir, mkdir } from 'node:fs/promises';
import * as cheerio from 'cheerio';

const BASE_URL = 'https://id.jobstreet.com';
const ITEM = 'article[data-automation="normalJob"], article[data-testid="job-card"]';
const FIELDS = {
  posisi: '[data-automation="jobTitle"]',
  perusahaan: '[data-automation="jobCompany"]',
  lokasi: '[data-automation="jobLocation"]',
  gaji: '[data-automation="jobSalary"]',
  tanggal: '[data-automation="jobListingDate"]',
  ringkasan: '[data-automation="jobShortDescription"]',
};

function parse(html) {
  const $ = cheerio.load(html);
  return $(ITEM)
    .toArray()
    .map((card) => {
      const row = {};
      for (const [name, selector] of Object.entries(FIELDS)) {
        // Satu kolom bisa terdiri dari beberapa elemen (mis. kota dan provinsi)
        const values = $(card).find(selector).toArray().map((el) => $(el).text().trim());
        row[name] = [...new Set(values)].join(', ');
      }
      const href = $(card).find('a[href*="/job/"]').attr('href');
      const url = href ? new URL(href, BASE_URL) : null;
      row.link = url ? url.origin + url.pathname : '';
      return row;
    });
}

function toCsv(rows) {
  const headers = Object.keys(rows[0]);
  const escape = (value) => {
    // Cegah teks dari web dijalankan sebagai rumus di Excel
    const text = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const lines = rows.map((row) => headers.map((h) => escape(row[h])).join(','));
  return '\uFEFF' + [headers.join(','), ...lines].join('\r\n');
}

await mkdir('input', { recursive: true });
const files = (await readdir('input')).filter((f) => /\.html?$/i.test(f));

const jobs = new Map(); // dikunci dengan link supaya tidak ada duplikat
for (const file of files) {
  const rows = parse(await Bun.file(`input/${file}`).text());
  console.log(`${file}: ${rows.length} lowongan`);
  for (const row of rows) jobs.set(row.link || JSON.stringify(row), row);
}

if (jobs.size === 0) {
  console.warn(
    files.length
      ? 'Tidak ada lowongan terbaca. Selector kemungkinan tidak cocok dengan halamannya.'
      : 'Folder input/ kosong. Simpan halaman JobStreet ke sana dulu.',
  );
} else {
  const results = [...jobs.values()];
  await Bun.write('output/lowongan.json', JSON.stringify(results, null, 2));
  await Bun.write('output/lowongan.csv', toCsv(results));
  console.log(`Selesai: ${results.length} lowongan disimpan di output/lowongan.csv`);
}
