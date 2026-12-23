export default {
  keywords: ['analis kimia', 'quality control'],
  lokasi: 'Indonesia',

  // Hanya lamar kalau judul lowongan mengandung salah satu kata ini.
  // Kosongkan ([]) untuk melamar semua hasil pencarian.
  judulHarusMengandung: ['kimia', 'chemist', 'analis', 'quality', 'qc', 'laborat'],

  maksLamaran: 5, // batas lamaran per sekali jalan

  // false = script mengisi sampai halaman tinjau, Anda yang menekan "Kirim"
  // true  = script menekan "Kirim" sendiri
  kirimOtomatis: false,

  jedaDetik: 8, // jeda antar lowongan
};
