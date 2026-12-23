// Scraper sederhana: ambil data dari halaman HTML, ikuti pagination,
// lalu simpan ke JSON dan CSV.
//
// Pakai:
//   bun scraper.js                       -> pakai CONFIG di bawah
//   bun scraper.js <url> [maksHalaman]   -> ganti URL awal / jumlah halaman

import * as cheerio from 'cheerio';

// ====== Sesuaikan bagian ini dengan situs target ======
const CONFIG = {
  startUrl: 'https://quotes.toscrape.com/',
  maxPages: 3,
  delayMs: 1000, // jeda antar halaman supaya tidak membebani server
  itemSelector: '.quote', // satu elemen = satu baris data
  nextSelector: 'li.next a', // link "halaman berikutnya"
  fields: {
    // nama kolom: { selector, attr (opsional), multiple (opsional) }
    teks: { selector: '.text' },
    penulis: { selector: '.author' },
    tag: { selector: '.tag', multiple: true },
    linkPenulis: { selector: 'span a', attr: 'href' },
  },
};
// ======================================================

const USER_AGENT = 'Mozilla/5.0 (compatible; SimpleScraper/1.0)';

async function fetchHtml(url, retries = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return await res.text();

      const error = new Error(`HTTP ${res.status} untuk ${url}`);
      // Error 4xx (kecuali 429) tidak akan sembuh dengan diulang
      error.fatal = res.status < 500 && res.status !== 429;
      throw error;
    } catch (error) {
      if (error.fatal || attempt >= retries) throw error;
      console.warn(`Gagal (${error.message}), coba lagi ${attempt}/${retries - 1}...`);
      await Bun.sleep(attempt * 2000);
    }
  }
}

function parsePage(html, pageUrl) {
  const $ = cheerio.load(html);

  const items = $(CONFIG.itemSelector)
    .toArray()
    .map((element) => {
      const row = {};
      for (const [name, field] of Object.entries(CONFIG.fields)) {
        const values = $(element)
          .find(field.selector)
          .toArray()
          .map((node) => {
            if (!field.attr) return $(node).text().trim();
            const value = $(node).attr(field.attr) ?? '';
            const isLink = field.attr === 'href' || field.attr === 'src';
            return isLink && value ? new URL(value, pageUrl).href : value;
          });
        row[name] = field.multiple ? values : (values[0] ?? '');
      }
      return row;
    });

  const next = $(CONFIG.nextSelector).attr('href');
  return { items, nextUrl: next ? new URL(next, pageUrl).href : null };
}

function toCsv(rows) {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escape = (value) => {
    let text = Array.isArray(value) ? value.join('; ') : String(value);
    // Cegah teks dari web dijalankan sebagai rumus saat dibuka di Excel
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const lines = rows.map((row) => headers.map((h) => escape(row[h])).join(','));
  // \uFEFF (BOM) supaya Excel membaca UTF-8 dengan benar
  return '\uFEFF' + [headers.join(','), ...lines].join('\r\n');
}

async function main() {
  const [urlArg, pagesArg] = Bun.argv.slice(2);
  const maxPages = Number(pagesArg) || CONFIG.maxPages;

  const results = [];
  const visited = new Set();
  let url = urlArg || CONFIG.startUrl;

  while (url && !visited.has(url) && visited.size < maxPages) {
    visited.add(url);
    console.log(`[${visited.size}/${maxPages}] ${url}`);

    try {
      const { items, nextUrl } = parsePage(await fetchHtml(url), url);
      console.log(`  ${items.length} data ditemukan`);
      results.push(...items);
      url = nextUrl;
    } catch (error) {
      console.error(`  Berhenti: ${error.message}`);
      process.exitCode = 1;
      break; // data yang sudah terkumpul tetap disimpan
    }

    if (url && visited.size < maxPages) await Bun.sleep(CONFIG.delayMs);
  }

  if (results.length === 0) {
    console.warn('Tidak ada data. Periksa URL dan selector di CONFIG.');
    return;
  }

  // Bun.write otomatis membuat folder output/ kalau belum ada
  await Bun.write('output/data.json', JSON.stringify(results, null, 2));
  await Bun.write('output/data.csv', toCsv(results));
  console.log(`Selesai: ${results.length} data disimpan di folder output/`);
}

await main();
