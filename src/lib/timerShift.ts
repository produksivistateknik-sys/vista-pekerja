// SHIFT LOGIN DISIMPAN KE TIMER (12 Nov 2026, tahap D, keputusan user) - SATU sumber utk semua insert fcs_timer_kerja
// (OperatorView.startTimer, KomponenPasangView). Shift = pilihan operator di gerbang "Pilih shift kerja Anda hari ini";
// admin (vista-teknik lib/shiftSesi langkah 1) membacanya sehingga Aktivitas Panel tidak perlu menebak. Tanpa aturan jam.
// Aman terhadap urutan rilis: bila kolom shift BELUM ada di server (SQL tahap D belum dijalankan / cache skema PostgREST
// belum dimuat ulang) insert diulang SEKALI tanpa shift - mulai timer tidak pernah gagal karena kolom ini. Versi lama
// aplikasi yang insert tanpa shift tetap jalan (kolom nullable tanpa default).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react'
import { hariKerjaWib } from './tanggalWib'
import { laporError } from './laporError'

// TANGGAL SESI SHIFT (12 Nov 2026, keputusan user opsi A): localStorage sesi {tanggal, shift, shiftSet} memakai HARI
// KERJA WIB (00.00-06.59 = hari sebelumnya) - aturan yang SAMA dgn pembanding bacaShiftSesi. Ditetapkan saat operator
// memilih shift; TIDAK distempel ulang otomatis saat hari berganti (dulu efek OperatorView menulis ulang tanggal baru
// + shift lama -> shift kemarin ikut tersimpan di timer hari ini).
export const tanggalSesiKerja = (): string => hariKerjaWib()

// "11 Nov" dari "YYYY-MM-DD" (label hari kerja di gerbang/banner/chip - keputusan user 12 Nov butir 3).
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
export const labelHariKerja = (tgl: string): string => {
  const [, m, d] = (tgl || '').split('-').map(Number)
  return m && d ? `${d} ${BULAN[m - 1]}` : tgl
}

// Simpan pilihan shift sesi (gerbang awal App, setup OperatorView, banner pilih ulang) + kabari App & Tugas Saya di tab
// yang sama (event "storage" bawaan hanya untuk tab lain).
export const EVENT_SESI_SHIFT = 'vp-sesi-shift'
// (1 Des 2026) juga menulis SHIFT TERKONFIRMASI hari kerja ini (kunciShiftAktif) - SEBELUM event dikirim - dan
// mengembalikan shift terkonfirmasi sebelumnya utk hari kerja yang sama (null = belum ada / hari kerja baru).
export function simpanSesiShift(wsKey: string, shift: string): string | null {
  const hk = tanggalSesiKerja()
  const lama = shiftAktifHariIni(wsKey, hk)
  try { localStorage.setItem(wsKey, JSON.stringify({ tanggal: hk, shift, shiftSet: true })) } catch { /* mode privat: tetap jalan */ }
  try { localStorage.setItem(kunciShiftAktif(wsKey), JSON.stringify({ tanggal: hk, shift: String(shift) })) } catch { /* mode privat */ }
  try { window.dispatchEvent(new Event(EVENT_SESI_SHIFT)) } catch { /* lingkungan tanpa window */ }
  return lama
}

// SHIFT TERKONFIRMASI (1 Des 2026, tinjauan bug-detector ganti shift): kunci terpisah yang HANYA ditulis saat operator
// benar-benar memilih (simpanSesiShift). Kunci sesi utama ikut ditulis layar setup Tugas Saya selama pilihan masih
// di-toggle (shiftSet:false) - tidak bisa dipakai sbg "shift sebelum diganti" maupun label chip.
const kunciShiftAktif = (wsKey: string) => `${wsKey}_shift_aktif`
/** Shift yang sudah DIKONFIRMASI utk hari kerja ini di HP ini; null = belum memilih utk hari kerja ini. */
export function shiftAktifHariIni(wsKey: string, hariKerja: string = tanggalSesiKerja()): string | null {
  if (!wsKey) return null
  try {
    const a = JSON.parse(localStorage.getItem(kunciShiftAktif(wsKey)) || '{}')
    if (a?.tanggal === hariKerja && a?.shift) return String(a.shift)
    // HP yang memilih shift sebelum fitur ini ada: kunci sesi utama yg sudah dikonfirmasi hari ini.
    const s = JSON.parse(localStorage.getItem(wsKey) || '{}')
    if (s?.shiftSet === true && s?.tanggal === hariKerja && s?.shift) {
      // migrasi pelan: simpan sbg shift terkonfirmasi supaya tidak hilang saat setup Tugas Saya menulis shiftSet:false
      try { localStorage.setItem(kunciShiftAktif(wsKey), JSON.stringify({ tanggal: hariKerja, shift: String(s.shift) })) } catch { /* abaikan */ }
      return String(s.shift)
    }
    return null
  } catch { return null }
}

// PERLU PILIH ULANG (keputusan user 12 Nov butir 1-2): sesi PERNAH memilih shift tapi hari kerjanya sudah berganti
// (aplikasi dibiarkan terbuka melewati 07.00). Yang ditahan HANYA pembuatan timer baru (banner di atas konten, bukan
// gerbang layar penuh) - timer berjalan & Simpan Progress tidak tertahan, konten tidak di-unmount.
// localStorage tidak terbaca / belum pernah memilih -> false (tidak menahan; gerbang awal yang menangani).
export function perluPilihUlangShift(wsKey: string, hariKerja: string = tanggalSesiKerja()): boolean {
  if (!wsKey) return false
  try {
    const saved = JSON.parse(localStorage.getItem(wsKey) || '{}')
    return saved?.shiftSet === true && !!saved?.tanggal && saved.tanggal !== hariKerja
  } catch { return false }
}

// Dicek ulang tiap menit, saat aplikasi kembali ke layar/fokus, dan saat pilihan shift berubah (tab ini / tab lain).
export function usePerluPilihShift(wsKey: string, aktif: boolean): boolean {
  const [perlu, setPerlu] = useState(() => perluPilihUlangShift(wsKey))
  useEffect(() => {
    if (!aktif) return
    const cek = () => setPerlu(perluPilihUlangShift(wsKey))
    cek()
    const id = setInterval(cek, 60000)
    const saatTampil = () => { if (document.visibilityState === 'visible') cek() }
    document.addEventListener('visibilitychange', saatTampil)
    window.addEventListener('focus', cek)
    window.addEventListener('storage', cek)
    window.addEventListener(EVENT_SESI_SHIFT, cek)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', saatTampil)
      window.removeEventListener('focus', cek)
      window.removeEventListener('storage', cek)
      window.removeEventListener(EVENT_SESI_SHIFT, cek)
    }
  }, [wsKey, aktif])
  return aktif && perlu
}

export const PESAN_PILIH_ULANG = 'Hari kerja baru dimulai (07.00). Pilih shift untuk hari ini.'

// Penahan mulai timer baru: true = DITAHAN (peringatan muncul paling banyak sekali per 5 dtk - startTimer dipanggil
// berulang dalam loop tim/bulk).
let terakhirPeringatan = 0
export function tahanTimerBaru(wsKey: string): boolean {
  if (!perluPilihUlangShift(wsKey)) return false
  // Banner langsung dimunculkan (tidak menunggu pengecekan 60 dtk) - tinjauan bug-detector 12 Nov.
  try { window.dispatchEvent(new Event(EVENT_SESI_SHIFT)) } catch { /* tanpa window */ }
  if (Date.now() - terakhirPeringatan > 5000) {
    try { window.alert(`${PESAN_PILIH_ULANG} Pilih shift di bagian atas layar, lalu mulai timer lagi.`) } catch { /* tanpa window */ }
    // dicatat SETELAH alert ditutup (alert menahan eksekusi; loop tim forEach tidak memunculkan alert berulang)
    terakhirPeringatan = Date.now()
  }
  return true
}

export type ShiftSesi = '1' | '2'

// Kunci localStorage sesi kerja (gerbang "Pilih shift") - format SAMA dgn App.tsx & OperatorView.tsx (wsKey).
export const kunciSesiKerja = (user: any): string =>
  user ? `vista_pekerja_ws_${user.divisi}_${user.sub_bagian || ''}_${user.id || user.username || user.nama || ''}` : ''

// Shift sesi yang BERLAKU saat ini, dibaca dari localStorage SAAT timer dimulai (tinjauan bug-detector 12 Nov):
// - bukan state React: "Ganti Shift" di Tugas Saya hanya mengubah state OperatorView + localStorage, state App basi;
// - hanya bila sesi sudah memilih shift (shiftSet) DAN tanggal sesi = hari kerja sekarang (aplikasi dibiarkan terbuka
//   sejak kemarin -> shift kemarin TIDAK dikirim). Tidak pasti -> null (admin memakai Simpan Progress / sesi lain).
export function bacaShiftSesi(wsKey: string, hariKerja: string = hariKerjaWib()): ShiftSesi | null {
  if (!wsKey) return null
  try {
    const saved = JSON.parse(localStorage.getItem(wsKey) || '{}')
    if (saved?.shiftSet && saved?.tanggal === hariKerja) return shiftSah(saved.shift)
    // (1 Des 2026) layar setup Tugas Saya dibuka ("Ganti Shift") lalu ditinggal: shiftSet:false di kunci sesi, padahal
    // shift hari ini sudah dikonfirmasi -> pakai shift terkonfirmasi (dulu timer saat itu tersimpan shift NULL).
    return shiftSah(shiftAktifHariIni(wsKey, hariKerja))
  } catch { return null }
}

// Hanya '1'/'2' yang dikirim; selain itu (belum pilih shift / divisi tanpa gerbang shift) -> tidak dikirim (NULL di DB).
export const shiftSah = (s: any): ShiftSesi | null => (s === '1' || s === 1 ? '1' : s === '2' || s === 2 ? '2' : null)

// Galat "kolom shift tidak dikenal" (PostgREST PGRST204 schema cache / Postgres 42703 undefined_column).
export function galatKolomShift(error: any): boolean {
  if (!error) return false
  const teks = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase()
  return (error.code === 'PGRST204' || error.code === '42703') && teks.includes('shift')
}

// Sekali server menjawab "kolom shift tidak ada", sisa sesi aplikasi langsung insert tanpa shift (hemat 1 round-trip
// di dalam withTimeout). Direset saat aplikasi dimuat ulang (setelah SQL tahap D dijalankan).
let kolomShiftTidakAda = false

// Insert satu baris timer (+ .select().single()) dgn shift bila sah; jatuh balik tanpa shift bila kolom belum ada.
export async function insertTimerKerja(supabase: any, baris: Record<string, any>, shift: any): Promise<{ data: any; error: any }> {
  const s = kolomShiftTidakAda ? null : shiftSah(shift)
  if (!s) return await supabase.from('fcs_timer_kerja').insert(baris).select().single()
  const hasil = await supabase.from('fcs_timer_kerja').insert({ ...baris, shift: s }).select().single()
  if (hasil.error && galatKolomShift(hasil.error)) {
    kolomShiftTidakAda = true
    console.warn('[timer] kolom shift belum ada di server - timer dimulai tanpa shift:', hasil.error.message)
    return await supabase.from('fcs_timer_kerja').insert(baris).select().single()
  }
  return hasil
}

// ── GANTI SHIFT DI TENGAH HARI (1 Des 2026, keputusan user) ─────────────────────────────────────────────────────────
// Operator boleh mengganti shift KAPAN SAJA (chip Shift di header Beranda / "Ganti Shift" Tugas Saya), dengan peringatan
// bila ada timer berjalan. Shift tetap PER HP (localStorage, tanpa SQL) - HP lain milik operator yang sama tidak ikut
// berubah. Timer yang SUDAH berjalan tetap tercatat shift lama (kolom shift distempel saat mulai); timer & Simpan
// Progress berikutnya memakai shift baru. Setiap perubahan dicatat di activity_log (action "GANTI SHIFT").

/** Jumlah timer berjalan atas nama operator ini (null = tidak bisa dicek, mis. sinyal putus). */
export async function hitungTimerBerjalan(supabase: any, pekerjaId: any): Promise<number | null> {
  if (pekerjaId == null || pekerjaId === '') return null
  // batas 5 dtk: sinyal lemah yang menggantung tidak boleh menahan layar ganti shift
  const batas = new Promise<{ count: null; error: { message: string } }>(res => setTimeout(() => res({ count: null, error: { message: 'batas waktu 5 dtk' } }), 5000))
  const { count, error } = await Promise.race([
    supabase.from('fcs_timer_kerja').select('id', { count: 'exact', head: true }).eq('pekerja_id', pekerjaId).is('selesai', null),
    batas,
  ])
  if (error) { console.error('[ganti shift] gagal menghitung timer berjalan:', error); return null }
  return count ?? 0
}

// "Android 13 · Chrome 131" dari userAgent (jejak perangkat tanpa data pribadi).
export function ringkasPerangkat(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (!ua) return '-'
  const os = /Android\s[\d.]+/.exec(ua)?.[0] || (/iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'lain')
  const br = /SamsungBrowser\/\d+/.exec(ua)?.[0]?.replace('/', ' ') || /Edg\/\d+/.exec(ua)?.[0]?.replace('Edg/', 'Edge ') ||
    /Chrome\/\d+/.exec(ua)?.[0]?.replace('/', ' ') || /Firefox\/\d+/.exec(ua)?.[0]?.replace('/', ' ') || (/Safari/.test(ua) ? 'Safari' : 'lain')
  return `${os} · ${br}`
}

/** Catat satu perubahan shift ke activity_log. Gagal mencatat TIDAK membatalkan perubahan (shift sudah tersimpan di HP). */
export async function catatGantiShift(supabase: any, p: {
  nama: string; dari: string | null; ke: string; jalur: string; hariKerja: string; timerBerjalan: number | null
}): Promise<boolean> {
  const { error } = await supabase.from('activity_log').insert({
    user_name: p.nama, action: 'GANTI SHIFT', module: 'operator', halaman: 'Vista Pekerja',
    description: `Shift ${p.dari ?? '-'} -> Shift ${p.ke} · hari kerja ${p.hariKerja} · jalur ${p.jalur}`
      + ` · timer berjalan ${p.timerBerjalan ?? 'tidak terbaca'} · perangkat ${ringkasPerangkat()}`,
  })
  if (error) {
    console.error('[ganti shift] gagal mencatat ke activity_log:', error)
    laporError('supabase_error', error, { aksi: 'catat GANTI SHIFT', dari: p.dari, ke: p.ke, jalur: p.jalur })
    return false
  }
  return true
}

/**
 * SATU-SATUNYA jalur menetapkan shift (layar setup App & Tugas Saya, banner hari kerja baru, chip Beranda).
 * Jejak "GANTI SHIFT" dicatat bila & hanya bila hari kerja ini SUDAH punya shift terkonfirmasi lain (pilihan pertama /
 * hari kerja baru / memilih shift yang sama = bukan pergantian). Pencatatan berjalan di latar - tidak menahan layar.
 */
export function tetapkanShift(supabase: any, p: { wsKey: string; shift: string; jalur: string; user: any }): void {
  const hk = tanggalSesiKerja()
  const lama = simpanSesiShift(p.wsKey, p.shift)
  if (!lama || lama === String(p.shift)) return
  void hitungTimerBerjalan(supabase, p.user?.id)
    .then(n => catatGantiShift(supabase, { nama: p.user?.nama || p.user?.name || 'Operator', dari: lama, ke: String(p.shift), jalur: p.jalur, hariKerja: hk, timerBerjalan: n }))
    .catch(e => console.error('[ganti shift] gagal mencatat:', e))
}
