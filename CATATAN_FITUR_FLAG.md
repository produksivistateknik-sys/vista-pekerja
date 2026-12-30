# Catatan flag fitur vista-pekerja

## `VITE_FITUR_TIDAK_DIPERLUKAN` — tanda "tidak diperlukan / tidak dipakai" dari admin (Rilis B1, 30 Des 2026)

| | |
|---|---|
| Nama | `VITE_FITUR_TIDAK_DIPERLUKAN` |
| Nilai nyala | persis `1` (nilai lain / tidak diisi = **mati**) |
| Default | **MATI** — tanpa variabel ini aplikasi operator identik dengan sebelum Rilis B1 |
| Dibaca | saat **build** (Vite). Mengubah nilai di Vercel baru berlaku setelah **build ulang / redeploy** |
| Kode | `src/lib/tandaOperator.ts` (`FITUR_TIDAK_DIPERLUKAN`), dipakai `src/components/OperatorView.tsx` |
| Uji | `npm run uji:tanda` (klien tiruan); `node scripts/uji-tanda-operator.mjs --mutasi` (uji mutasi) |

### Yang berubah bila NYALA
- Peta tanda dimuat dari view `v_komponen_dikecualikan_aktif` untuk panel di renhar hari itu: saat memuat tugas, saat
  daftar panel berubah, saat HP dibuka kembali, dan setelah event realtime timer BUSBAR/WIRING panel tugas itu.
- Kartu BUSBAR / WIRING CONTROL / WIRING POWER yang ditandai (per kode atau `'*'` seluruh proses) **disembunyikan**, juga dari
  popup pilih komponen. Chip statistik memakai rumus LAMA dikurangi kode bertanda saja (B1.1). Proses lain tidak disaring.
- **Flag nyala TANPA tanda = identik dengan flag mati** (jumlah kartu & angka chip), dibuktikan uji I3/R1 yang menjalankan
  potongan kode ASLI OperatorView (branch) dan main pada data sintetis.
- Kartu bertanda yang **masih punya timer berjalan** tetap tampil dengan label "Tidak diperlukan (admin) - hentikan timer";
  hanya tombol **Selesai** (tanpa Mulai, tanpa Simpan), tampil walau komponen belum dikumpulkan di HP itu dan **apa pun progres
  tersimpannya** (B1.2 K-4: BUSBAR per tahap maupun WIRING); di tabel desktop sel kartu menempel di kiri saat tabel digeser
  (lebar maks `calc(100vw - 48px)`). Selesai gagal -> pesan galat, tombol aktif lagi.
- **Aturan hitungan (B1.2 K-3):** kartu bertanda **bukan pekerjaan** - TIDAK dihitung di mana pun, termasuk yang masih ber-timer
  (kartunya tetap tampil hanya utk tombol Selesai): chip statistik, header "x/y selesai", hitungan tab status, kartu pemilih
  jenis/panel, hitungan grup ("N panel · N komponen", "Mulai Bareng/Pilih Operator (N komponen)", angka di modal Mulai Bareng),
  dan pesan "semua selesai". Grup yang isinya hanya kartu bertanda: tombol aksi massal disembunyikan, label grup menulis
  "N timer perlu dihentikan".
- Tombol **Mulai** (semua jalur, termasuk Mulai massal dan tahap BUSBAR) memeriksa server (`komponen_dikecualikan_aktif`):
  bertanda -> ditolak dan peta tanda dimuat ulang. Batas waktu pemeriksaan 4 detik. Selama pemeriksaan tanda **dan**
  pemeriksaan WIRING tuntas (cekMulaiWiring) tombol kartu itu menampilkan "..." dan nonaktif - status loading **per kartu**
  (B1.2 K-1/K-2), tidak saling timpa dgn kartu lain. Pemeriksaan gagal / lewat batas waktu: WIRING ditolak dengan pesan koneksi; BUSBAR tetap boleh dimulai.
- Muat tanda pertama gagal -> kartu tampil seperti biasa + pesan kecil "Tanda admin belum termuat"; muat ulang gagal ->
  data terakhir yang berhasil tetap dipakai **hanya bila daftar panelnya sama** dgn muat terakhir yang berhasil (B1.2 M-1).
  Gagal utk daftar panel yang beda (mis. renhar berganti, atau berhasil -> renhar kosong -> gagal) = spt muat pertama gagal:
  peta dikosongkan + pesan. Galat dicatat sekali per rangkaian gagal; pesan hilang saat muat berikutnya berhasil.
- Tidak berubah: Riwayat, Arsip Seksi, Pengingat Wiring, Proses Aktif, PASANG KOMPONEN (termasuk tahap "WIRING"-nya),
  tujuh fungsi status `panelHelpers.tsx` (cek:cermin).

### Cara menyalakan (HANYA lewat Vercel, jangan di kode / jangan commit `.env`)
1. Vercel -> proyek **vista-pekerja** -> Settings -> Environment Variables.
2. Tambah `VITE_FITUR_TIDAK_DIPERLUKAN` = `1`, pilih lingkungannya:
   - **Preview** dulu (branch uji, mis. `tanda-operator-b1`) untuk dicoba admin/supervisor;
   - **Production** hanya setelah aturan waktu rilis di bawah terpenuhi.
3. Redeploy (Deployments -> ... -> Redeploy) supaya build membaca nilai baru.
4. Mematikan: hapus variabel / ubah ke `0`, lalu redeploy. Tidak ada data yang perlu dibersihkan.

Flag dengan nama sama di **vista-teknik** (admin) adalah proyek Vercel terpisah dan diatur sendiri-sendiri.

### Aturan waktu rilis (CLAUDE.md G.5: push ke `main` = langsung live ke operator)
- Merge branch ke `main` **boleh** dengan flag mati (perilaku identik), tetapi tetap konfirmasi ke user dulu.
- Menyalakan flag di **Production** hanya bila:
  1. migrasi tanda di server sudah aktif dan terverifikasi (tabel/view/fungsi `komponen_dikecualikan_aktif`, RPC tandai/batal;
     untuk tanda per kode WIRING: migrasi `20261229010000` vista-teknik);
  2. user sudah mengonfirmasi waktunya dan operator/supervisor sudah diberi tahu (kartu bisa hilang dari HP);
  3. sebaiknya di luar jam sibuk shift, dengan admin siap membatalkan tanda yang keliru dari Detail Progress.
- Bila ada masalah: matikan flag + redeploy (kembali ke perilaku lama), bukan revert data.
