// STATUS BUKA/TUTUP GUDANG (14 Des 2026, tahap 2 fitur jadwal otomatis) - FUNGSI MURNI (tanpa React/Supabase) supaya bisa diuji
// skrip (scripts/uji-status-gudang.mjs). Sumber kebenaran status = server: RPC status_gudang_efektif() (migration vista-teknik
// 20261214010000). Di sini hanya: merapikan hasil RPC, teks tampilan, jadwal timer lokal, dan alat bantu lembar jadwal Gudang.
// Waktu tampilan SELALU jam WIB (UTC+7), tidak bergantung zona waktu HP; tanggal kalender dari lib/tanggalWib (helper bersama).
import { tanggalWibDari } from './tanggalWib.ts'

export type ModeGudang = 'manual' | 'otomatis'
export type StatusGudang = {
  terbuka: boolean
  mode: ModeGudang
  sebab: 'manual' | 'jadwal' | 'di luar jadwal'
  berubahPadaMs: number | null // perubahan status nyata berikutnya (null = manual / tidak ada perubahan dalam 8 hari)
  // true = dibalik lokal oleh timer saat jam berubah tiba, belum dipastikan server (RPC sedang/akan dipanggil)
  perkiraan?: boolean
  // true = RPC tidak tersedia -> perilaku lama (hanya is_locked)
  cadangan?: boolean
}

const WIB_MS = 7 * 3600 * 1000
const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] // indeks = hari ISO - 1
export const HARI_PENDEK = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
export const namaHari = (hariIso: number): string => HARI[hariIso - 1] ?? ''

// Baris mentah RPC (status_gudang_efektif / atur_mode_gudang / atur_jadwal_gudang) -> StatusGudang. null bila bentuknya salah.
export function rapikanStatus(baris: unknown): StatusGudang | null {
  const r = (Array.isArray(baris) ? baris[0] : baris) as Record<string, unknown> | null | undefined
  if (!r || typeof r.terbuka !== 'boolean') return null
  const mode: ModeGudang = r.mode === 'otomatis' ? 'otomatis' : 'manual'
  const sebab = r.sebab === 'jadwal' || r.sebab === 'di luar jadwal' ? r.sebab : 'manual'
  const ms = r.berubah_pada == null ? NaN : Date.parse(String(r.berubah_pada))
  return { terbuka: r.terbuka, mode, sebab, berubahPadaMs: Number.isFinite(ms) ? ms : null }
}

// Selisih jam server terhadap jam HP. waktu_server dari RPC; t0/t1 = Date.now() sebelum & sesudah panggilan (titik tengah
// mengurangi pengaruh lama jaringan). Hasil: jamServer ≈ Date.now() + selisih. Waktu server tidak valid -> 0.
export function hitungSelisih(waktuServer: unknown, t0: number, t1: number): number {
  const s = Date.parse(String(waktuServer ?? ''))
  return Number.isFinite(s) ? Math.round(s - (t0 + t1) / 2) : 0
}

// Lama tunggu timer lokal sampai jam berubah (dikoreksi selisih) + MARGIN. null = tidak perlu timer. Minimal 250 ms (jangan
// berputar), maksimal batas setTimeout (2^31-1 ms ≈ 24,8 hari; berubah_pada server paling jauh 8 hari).
// MARGIN 1 detik: selisih diperkirakan dari titik tengah panggilan (galat s/d ½ waktu tempuh jaringan); tanpa margin timer bisa
// berbunyi SEBELUM jam server lewat -> server menjawab status lama -> layar berkedip & RPC tambahan (temuan regresi-penguji).
export const TUNDA_MIN_MS = 250
export const MARGIN_TIMER_MS = 1000
export function tundaTimerMs(berubahPadaMs: number | null, selisihMs: number, sekarangMs: number): number | null {
  if (berubahPadaMs == null || !Number.isFinite(berubahPadaMs)) return null
  const t = berubahPadaMs - (sekarangMs + selisihMs) + MARGIN_TIMER_MS
  return Math.min(2147483647, Math.max(TUNDA_MIN_MS, Math.ceil(t)))
}

// Saat timer berbunyi: status dibalik di layar (tanpa reload) sebagai PERKIRAAN, lalu server dipanggil sekali utk memastikan.
export function balikStatus(s: StatusGudang): StatusGudang {
  const terbuka = !s.terbuka
  return { ...s, terbuka, sebab: terbuka ? 'jadwal' : 'di luar jadwal', berubahPadaMs: null, perkiraan: true }
}

// "HH.MM" WIB dari epoch ms. 24.00 tidak pernah muncul (perubahan tepat tengah malam tampil 00.00 hari berikutnya).
export function jamWib(ms: number): string {
  const d = new Date(ms + WIB_MS)
  return `${String(d.getUTCHours()).padStart(2, '0')}.${String(d.getUTCMinutes()).padStart(2, '0')}`
}
// Hari ISO (1 = Senin ... 7 = Minggu) menurut kalender WIB.
export function hariIsoWib(ms: number): number {
  const d = new Date(ms + WIB_MS).getUTCDay()
  return d === 0 ? 7 : d
}
// "pukul 17.00" bila hari yang sama (WIB) dgn sekarang, "pukul 08.00 (Selasa)" bila hari lain.
function pukulDgnHari(ms: number, sekarangServerMs: number, selaluHari: boolean): string {
  const lain = tanggalWibDari(ms) !== tanggalWibDari(sekarangServerMs)
  return `pukul ${jamWib(ms)}${selaluHari || lain ? ` (${namaHari(hariIsoWib(ms))})` : ''}`
}
// Jam TUTUP (satu helper utk kartu operator & banner lembar): tutup tepat tengah malam akhir hari ini -> "pukul 24.00"
// (bukan "00.00 (Selasa)" yg bisa dibaca 00.00 hari ini).
function pukulTutup(ms: number, sekarangServerMs: number): string {
  if (jamWib(ms) === '00.00' && tanggalWibDari(ms - 1) === tanggalWibDari(sekarangServerMs)) return 'pukul 24.00'
  return pukulDgnHari(ms, sekarangServerMs, false)
}

// Teks tambahan di kartu operator (PermintaanView). null = tidak ada teks tambahan (mode manual: teks lama apa adanya).
//  otomatis + tutup: "Buka lagi pukul HH.MM (Hari)"; otomatis + buka: "Gudang tutup pukul HH.MM" (+ hari bila bukan hari ini).
export function teksOperator(s: StatusGudang | null, sekarangServerMs: number): string | null {
  if (!s || s.mode !== 'otomatis') return null
  if (s.berubahPadaMs == null) {
    if (s.perkiraan) return null // baru dibalik timer, menunggu server
    return s.terbuka ? 'Gudang buka terus sesuai jadwal.' : 'Belum ada jam buka dalam 8 hari ke depan.'
  }
  return s.terbuka
    ? `Gudang tutup ${pukulTutup(s.berubahPadaMs, sekarangServerMs)}`
    : `Buka lagi ${pukulDgnHari(s.berubahPadaMs, sekarangServerMs, true)}`
}

// Banner lembar pengaturan Gudang: "Sekarang: BUKA · tutup pukul 15.00" / "Sekarang: TUTUP · buka lagi pukul 17.00" /
// "Sekarang: BUKA (manual)".
export function teksBannerLembar(s: StatusGudang | null, sekarangServerMs: number): string {
  if (!s) return 'Status gudang belum termuat'
  const kata = s.terbuka ? 'BUKA' : 'TUTUP'
  if (s.mode !== 'otomatis') return `Sekarang: ${kata} (manual)`
  if (s.berubahPadaMs == null) return s.perkiraan ? `Sekarang: ${kata} · memastikan ke server…`
    : `Sekarang: ${kata} · ${s.terbuka ? 'buka terus' : 'tidak ada jam buka'} 8 hari ke depan`
  return `Sekarang: ${kata} · ${s.terbuka ? `tutup ${pukulTutup(s.berubahPadaMs, sekarangServerMs)}`
    : `buka lagi ${pukulDgnHari(s.berubahPadaMs, sekarangServerMs, false)}`}`
}

// Galat RPC yang berarti fungsi BELUM ada di server (SQL tahap 1 belum/dikembalikan, cache skema PostgREST) -> pakai is_locked.
export function rpcTidakAda(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const kode = String(err.code ?? '')
  // Hanya galat "fungsi tidak ada" - BUKAN galat lain yg kebetulan berbunyi "does not exist" (relasi/kolom), supaya galat
  // seperti itu tetap tampil sebagai pesan, tidak diam-diam memakai cadangan is_locked (temuan security-reviewer).
  return kode === 'PGRST202' || kode === '42883' || /could not find the function|function \S*status_gudang_efektif\S* does not exist/i.test(String(err.message ?? ''))
}

// ───────────────────────────── JADWAL (lembar pengaturan Gudang) ─────────────────────────────
// Rentang BUKA satu hari dalam menit sejak 00.00 WIB, [mulai, selesai), 0 <= mulai < selesai <= 1440 (cermin CHECK tabel).
export type Rentang = { mulai: number; selesai: number }
export type JadwalMinggu = Record<number, Rentang[]> // kunci hari ISO 1..7
export const MAKS_RENTANG_PER_HARI = 6 // cermin atur_jadwal_gudang
export const LANGKAH_MENIT = 30

export const jadwalKosong = (): JadwalMinggu => ({ 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] })
export const menitKeJam = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`

// Baris tabel gudang_jadwal -> JadwalMinggu (terurut per hari). Baris di luar aturan diabaikan (tabel sudah menjaganya).
export function dariBarisTabel(baris: { hari: number; mulai_menit: number; selesai_menit: number }[]): JadwalMinggu {
  const j = jadwalKosong()
  for (const b of baris) {
    const h = Number(b.hari)
    if (h >= 1 && h <= 7) j[h].push({ mulai: Number(b.mulai_menit), selesai: Number(b.selesai_menit) })
  }
  for (let h = 1; h <= 7; h++) j[h].sort((a, b) => a.mulai - b.mulai || a.selesai - b.selesai)
  return j
}
// JadwalMinggu -> argumen p_jadwal atur_jadwal_gudang: [{hari, mulai, selesai}, ...]
export function keArgumenRpc(j: JadwalMinggu): { hari: number; mulai: number; selesai: number }[] {
  const out: { hari: number; mulai: number; selesai: number }[] = []
  for (let h = 1; h <= 7; h++) for (const r of [...(j[h] ?? [])].sort((a, b) => a.mulai - b.mulai)) out.push({ hari: h, mulai: r.mulai, selesai: r.selesai })
  return out
}
// Kunci pembanding (urutan tidak berpengaruh) - dipakai utk "ada perubahan belum disimpan" & "diubah perangkat lain".
export const kunciJadwal = (j: JadwalMinggu): string => keArgumenRpc(j).map(x => `${x.hari}:${x.mulai}-${x.selesai}`).join(',')

// Validasi sisi klien = cermin atur_jadwal_gudang (pesan Indonesia). Kosong = lolos. Server tetap memeriksa ulang.
export function validasiJadwal(j: JadwalMinggu): string[] {
  const pesan: string[] = []
  let total = 0
  for (let h = 1; h <= 7; h++) {
    const daftar = j[h] ?? []
    total += daftar.length
    if (daftar.length > MAKS_RENTANG_PER_HARI) pesan.push(`${namaHari(h)}: maksimal ${MAKS_RENTANG_PER_HARI} rentang buka per hari.`)
    for (const r of daftar) {
      if (!Number.isInteger(r.mulai) || !Number.isInteger(r.selesai) || r.mulai < 0 || r.selesai > 1440)
        pesan.push(`${namaHari(h)}: jam harus di antara 00.00 dan 24.00.`)
      else if (r.selesai <= r.mulai)
        pesan.push(`${namaHari(h)} ${menitKeJam(r.mulai)}–${menitKeJam(r.selesai)}: jam selesai harus setelah jam mulai.`)
    }
    const urut = [...daftar].sort((a, b) => a.mulai - b.mulai)
    for (let i = 1; i < urut.length; i++) {
      const a = urut[i - 1], b = urut[i]
      if (b.mulai < a.selesai && a.mulai < b.selesai)
        pesan.push(`${namaHari(h)}: ${menitKeJam(a.mulai)}–${menitKeJam(a.selesai)} bertumpuk dengan ${menitKeJam(b.mulai)}–${menitKeJam(b.selesai)}.`)
    }
  }
  if (total === 0) pesan.push('Jadwal minimal berisi 1 rentang buka. Untuk menutup gudang terus-menerus, pakai mode Manual.')
  return pesan
}

// Gabung rentang yang bertumpuk/bersentuhan dalam satu hari (utk garis waktu & ringkasan).
export function gabungRentang(daftar: Rentang[]): Rentang[] {
  const urut = [...daftar].filter(r => r.selesai > r.mulai).sort((a, b) => a.mulai - b.mulai)
  const out: Rentang[] = []
  for (const r of urut) {
    const akhir = out[out.length - 1]
    if (akhir && r.mulai <= akhir.selesai) akhir.selesai = Math.max(akhir.selesai, r.selesai)
    else out.push({ ...r })
  }
  return out
}
// Segmen garis waktu 24 jam satu hari: BUKA & TUTUP bergantian menutup 0..1440.
export function segmenHari(daftar: Rentang[]): { mulai: number; selesai: number; buka: boolean }[] {
  const seg: { mulai: number; selesai: number; buka: boolean }[] = []
  let t = 0
  for (const r of gabungRentang(daftar)) {
    const m = Math.max(0, Math.min(1440, r.mulai)), s = Math.max(0, Math.min(1440, r.selesai))
    if (m > t) seg.push({ mulai: t, selesai: m, buka: false })
    if (s > m) seg.push({ mulai: m, selesai: s, buka: true })
    t = Math.max(t, s)
  }
  if (t < 1440) seg.push({ mulai: t, selesai: 1440, buka: false })
  return seg
}
// Baris ringkas: { buka: "00.00–08.00, 10.00–15.00", tutup: "08.00–10.00" } ("—" bila tidak ada).
export function ringkasHari(daftar: Rentang[]): { buka: string; tutup: string } {
  const seg = segmenHari(daftar)
  const teks = (b: boolean) => seg.filter(x => x.buka === b).map(x => `${menitKeJam(x.mulai)}–${menitKeJam(x.selesai)}`).join(', ') || '—'
  return { buka: teks(true), tutup: teks(false) }
}
// Rentang baru utk "Tambah rentang buka": celah TUTUP pertama sesudah rentang terakhir (atau celah mana pun), 60 menit
// (atau sisa celah bila lebih pendek). null = hari sudah penuh / sudah 6 rentang.
export function rentangBaru(daftar: Rentang[]): Rentang | null {
  if (daftar.length >= MAKS_RENTANG_PER_HARI) return null
  const celah = segmenHari(daftar).filter(s => !s.buka && s.selesai - s.mulai >= LANGKAH_MENIT)
  if (!celah.length) return null
  const terakhir = Math.max(0, ...gabungRentang(daftar).map(r => r.selesai))
  const c = celah.find(s => s.mulai >= terakhir) ?? celah[0]
  const mulai = Math.ceil(c.mulai / LANGKAH_MENIT) * LANGKAH_MENIT
  const selesai = Math.min(c.selesai, mulai + 60)
  return selesai > mulai ? { mulai, selesai } : null
}
// Salin rentang hari sumber ke daftar hari tujuan (salinan baru, tidak berbagi objek).
export function salinHari(j: JadwalMinggu, sumber: number, tujuan: number[]): JadwalMinggu {
  const out: JadwalMinggu = { ...j }
  for (const h of tujuan) out[h] = (j[sumber] ?? []).map(r => ({ ...r }))
  return out
}
// Pilihan jam (menit) langkah 30: mulai 00.00..23.30, selesai 00.30..24.00; nilai yang sedang dipakai (mis. 11.40 dari data
// lama) selalu ikut supaya pilihan tidak "melompat".
export function opsiMenit(jenis: 'mulai' | 'selesai', nilaiSekarang?: number): number[] {
  const out: number[] = []
  for (let m = jenis === 'mulai' ? 0 : LANGKAH_MENIT; m <= (jenis === 'mulai' ? 1440 - LANGKAH_MENIT : 1440); m += LANGKAH_MENIT) out.push(m)
  if (nilaiSekarang != null && !out.includes(nilaiSekarang)) { out.push(nilaiSekarang); out.sort((a, b) => a - b) }
  return out
}

// PRATINJAU (hanya utk kalimat konfirmasi "Sekarang gudang akan BUKA/TUTUP" sebelum mode otomatis diaktifkan): apakah jam WIB
// `ms` berada di dalam rentang buka jadwal TERSIMPAN. Keputusan sebenarnya tetap dari server (status_gudang_efektif) begitu mode
// berpindah - layar langsung memakai hasil RPC atur_mode_gudang, bukan nilai ini.
export function terbukaMenurutJadwal(j: JadwalMinggu, ms: number): boolean {
  const d = new Date(ms + WIB_MS)
  const menit = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60
  return (j[hariIsoWib(ms)] ?? []).some(r => r.mulai <= menit && menit < r.selesai)
}
// Perubahan status berikutnya menurut jadwal (menit penuh WIB, maks 192 jam - cermin batas server). null = tidak ada.
// Dipakai CADANGAN saat RPC status gagal tapi mode server Otomatis (status dihitung dari tabel gudang_jadwal).
export function perubahanBerikut(j: JadwalMinggu, ms: number): number | null {
  const buka = terbukaMenurutJadwal(j, ms)
  for (let m = Math.floor(ms / 60e3) * 60e3 + 60e3; m <= ms + 192 * 3600e3; m += 60e3)
    if (terbukaMenurutJadwal(j, m) !== buka) return m
  return null
}
