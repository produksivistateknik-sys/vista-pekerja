// DRAF KALIMAT PROYEK LUAR (2 Des 2026, kalimat berfoto Tahap 3 - keputusan user: pertahankan simpan otomatis, draf HP &
// penyelesaian bentrok). Pola dasar SAMA dgn lib/drafCatatanProyekLuar (catatan satu teks, 24 Okt), dipecah per kalimat:
//  - 'k<entriId>'  = KOTAK KETIK "Tulis kalimat berikutnya" - tiap ketikan langsung tersimpan di HP, TIDAK pernah dikirim sendiri.
//  - 'a<entriId>.<kunci>' = KIRIMAN TAMBAH yang sudah ditekan operator (Tambah/Simpan). Teks BEKU + kunci kirim ulang TETAP
//    (RPC tambah_kalimat_proyek_luar p_kunci_klien): kirim ulang sesudah server sempat menyimpan TIDAK dobel. Banyak Tambah saat
//    sinyal putus = banyak kiriman, dikirim URUT (urutan kalimat terjaga).
//  - 'u<kalimatId>' = UBAH satu kalimat {teks, dasar}; dikirim dgn p_dasar/p_cek_dasar - kalimat sudah diubah/dihapus orang lain
//    -> BENTROK (PT409), tidak ada yang ditimpa diam-diam; operator memilih versi.
// Semua pengiriman (layar & latar: sinyal kembali / aplikasi aktif / Simpan) lewat SATU RANTAI berurutan -> tidak ada kirim ganda
// bersamaan, urutan tidak tertukar. Ditolak server (proyek Selesai, terlalu panjang, dll) -> tulisan TIDAK dibuang: ditandai
// `ditolak` (pesan) dan tetap di HP sampai operator memilih Coba lagi / Salin ke kotak / Buang.
// Draf milik operator lain (HP dipakai bergantian) tidak tampil & tidak dikirim atas sesi operator yang sedang login.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from './supabase'
import { klasifikasiErrorSimpan } from './koneksi'
import { bentrokCatatanPL } from './proyekLuarPantau'
import { pecahKalimatPL, istilahPL } from './proyekLuarKalimat'

const KUNCI_LS = 'vista_pekerja_draf_kalimat_pl_v1'
export const EVENT_DRAF_KALIMAT_PL = 'draf-kalimat-pl'

type Dasar = { entriId: number; teks: string; pekerjaId: number; oleh: string; waktu: string }
export type DrafKetikKalimat = Dasar & { jenis: 'ketik' }
export type DrafTambahKalimat = Dasar & { jenis: 'tambah'; kunci: string; ditolak?: string | null }
export type DrafUbahKalimat = Dasar & { jenis: 'ubah'; kalimatId: number; dasar: string; menunggu: boolean; bentrok?: boolean; ditolak?: string | null }
export type DrafKalimat = DrafKetikKalimat | DrafTambahKalimat | DrafUbahKalimat
type TanpaWaktu<T> = T extends any ? Omit<T, 'waktu'> : never

export const kunciKetik = (entriId: number) => 'k' + entriId
export const kunciUbah = (kalimatId: number) => 'u' + kalimatId
export const kunciKirimBaru = () => `hp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
const kunciTambahItem = (entriId: number, kunci: string) => `a${entriId}.${kunci}`

export function bacaSemuaDrafKalimat(): Record<string, DrafKalimat> {
  try { const v = JSON.parse(localStorage.getItem(KUNCI_LS) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} }
}
let galatTulisDilaporkan = false
function tulisSemua(m: Record<string, DrafKalimat>): boolean {
  let ok = true
  try { if (Object.keys(m).length) localStorage.setItem(KUNCI_LS, JSON.stringify(m)); else localStorage.removeItem(KUNCI_LS) }
  catch (e) {
    ok = false
    console.error('[draf kalimat Proyek Luar] gagal menulis localStorage:', e)
    if (!galatTulisDilaporkan) { galatTulisDilaporkan = true; try { alert('Memori HP penuh - tulisan Proyek Luar tidak bisa disimpan sementara di HP. Kirim tulisan saat ada sinyal, atau kosongkan memori HP.') } catch { /* tanpa window */ } }
  }
  try { window.dispatchEvent(new Event(EVENT_DRAF_KALIMAT_PL)) } catch { /* tanpa window (uji) */ }
  return ok
}
const milik = (d: DrafKalimat | undefined | null, pekerjaId: number) => !!d && Number(d.pekerjaId) === Number(pekerjaId)
/** Draf milik operator yang sedang login saja. */
export const drafKalimatMilik = (kunci: string, pekerjaId: number): DrafKalimat | null => {
  const d = bacaSemuaDrafKalimat()[kunci]; return milik(d, pekerjaId) ? d : null
}
/** false = gagal tersimpan di HP (memori penuh) - pemanggil JANGAN mengosongkan kotak / menganggap tersimpan. */
export function simpanDrafKalimat(kunci: string, d: TanpaWaktu<DrafKalimat>): boolean {
  const m = bacaSemuaDrafKalimat(); m[kunci] = { ...d, waktu: new Date().toISOString() } as DrafKalimat; return tulisSemua(m)
}
export function hapusDrafKalimat(kunci: string, hanyaBilaTeks?: string) {
  const m = bacaSemuaDrafKalimat(), d = m[kunci]
  if (!d || (hanyaBilaTeks !== undefined && d.teks !== hanyaBilaTeks)) return   // operator sudah mengetik lagi -> draf baru dipertahankan
  delete m[kunci]; tulisSemua(m)
}
function ubahDraf(kunci: string, ubah: (d: any) => void) { const m = bacaSemuaDrafKalimat(); if (m[kunci]) { ubah(m[kunci]); tulisSemua(m) } }

/** Kiriman tambah (urut dibuat) milik operator, satu entri atau semua. */
export const kirimanTambah = (pekerjaId: number, entriId?: number): [string, DrafTambahKalimat][] =>
  Object.entries(bacaSemuaDrafKalimat()).filter(([, d]) => d.jenis === 'tambah' && milik(d, pekerjaId) && (entriId == null || Number(d.entriId) === Number(entriId))) as [string, DrafTambahKalimat][]
/** Draf ubah milik operator utk satu entri. */
export const drafUbahEntri = (pekerjaId: number, entriId: number): [string, DrafUbahKalimat][] =>
  Object.entries(bacaSemuaDrafKalimat()).filter(([, d]) => d.jenis === 'ubah' && milik(d, pekerjaId) && Number(d.entriId) === Number(entriId)) as [string, DrafUbahKalimat][]
/** Buat kiriman tambah baru (teks beku, kunci tetap). null = gagal tersimpan di HP (memori penuh). */
export function buatKirimanTambah(entriId: number, teks: string, pekerjaId: number, oleh: string): string | null {
  const kunci = kunciKirimBaru(), k = kunciTambahItem(entriId, kunci)
  return simpanDrafKalimat(k, { jenis: 'tambah', entriId, teks, kunci, pekerjaId, oleh, ditolak: null }) ? k : null
}
/** (K-2/M-1 tinjauan) kiriman yang kuncinya SUDAH ada di server (balasan sempat hilang) = sudah tersimpan -> dibuang dari HP. */
export function bersihkanKirimanTersimpan(entriId: number, kunciServer: Set<string>, pekerjaId: number): number {
  let n = 0
  for (const [k, d] of kirimanTambah(pekerjaId, entriId)) if (kunciServer.has(d.kunci)) { hapusDrafKalimat(k); n++ }
  return n
}
/** Jumlah tulisan operator yang belum sampai server (kiriman tambah + ubah yang sudah dikirim / ditolak / bentrok). */
export const jumlahDrafKalimatMenunggu = (pekerjaId: number) =>
  Object.values(bacaSemuaDrafKalimat()).filter((d) => milik(d, pekerjaId) && (d.jenis === 'tambah' || (d.jenis === 'ubah' && (d.menunggu || !!d.ditolak || !!d.bentrok)))).length

// Galat ber-kode yang sifatnya SEMENTARA (kunci sibuk, timeout, server 5xx) = seperti sinyal: dicoba lagi, bukan ditolak.
const KODE_SEMENTARA = new Set(['55P03', '57014', '40P01', '40001', '53300', '57P01', '08006', '08001', 'PGRST000', 'PGRST001', 'PGRST002', 'PGRST003'])
export type HasilKirimKalimat = { status: 'ok'; data: any } | { status: 'koneksi' | 'bentrok' | 'ditolak'; error: any }
const kelas = (error: any): HasilKirimKalimat => {
  const kode = String(error?.code || '').trim()
  if (KODE_SEMENTARA.has(kode) || /^5\d\d$/.test(kode)) return { status: 'koneksi', error }
  if (bentrokCatatanPL(error)) return { status: 'bentrok', error }
  return { status: klasifikasiErrorSimpan(error).jenis === 'koneksi' ? 'koneksi' : 'ditolak', error }
}
const pesanGalat = (e: any) => istilahPL(String(e?.message || e || 'ditolak server')).slice(0, 300)   // ditampilkan di "Tulisan belum tersimpan"

async function kirimSatu(d: DrafTambahKalimat | DrafUbahKalimat): Promise<HasilKirimKalimat> {
  try {
    const { data, error } = d.jenis === 'tambah'
      ? await supabase.rpc('tambah_kalimat_proyek_luar' as any, { p_entri_id: d.entriId, p_teks: d.teks, p_oleh: d.oleh, p_pekerja_id: d.pekerjaId, p_admin: false, p_kunci_klien: d.kunci } as any)
      : await supabase.rpc('ubah_kalimat_proyek_luar' as any, { p_kalimat_id: d.kalimatId, p_teks: d.teks, p_oleh: d.oleh, p_pekerja_id: d.pekerjaId, p_admin: false, p_dasar: d.dasar, p_cek_dasar: true } as any)
    return error ? kelas(error) : { status: 'ok', data }
  } catch (e) { return { status: 'koneksi', error: e } }
}

// SATU rantai pengiriman utk seluruh aplikasi.
let rantai: Promise<unknown> = Promise.resolve()
function antre<T>(fn: () => Promise<T>): Promise<T> { const p = rantai.then(fn, fn); rantai = p.catch(() => undefined); return p }

/** Kirim satu draf (tambah/ubah) menurut kuncinya; hasil dicatat di draf (hapus bila ok, tandai bentrok/ditolak). */
async function kirimKunci(k: string): Promise<HasilKirimKalimat | null> {
  const d = bacaSemuaDrafKalimat()[k]
  if (!d || d.jenis === 'ketik') return null
  const r = await kirimSatu(d)
  if (r.status === 'ditolak' && d.jenis === 'tambah') {
    // server memeriksa status proyek SEBELUM kunci kirim ulang: kiriman yang sebenarnya sudah tersimpan (balasan hilang) lalu
    // proyek Selesai/entri dihapus -> ditolak. Cek kuncinya: sudah ada = tersimpan, bukan ditolak (Salin/Coba lagi tidak dobel).
    const { data, error } = await supabase.from('proyek_luar_kalimat' as any).select('id').eq('entri_id', d.entriId).eq('kunci_klien', d.kunci).range(0, 0)
    if (!error && (data as any[])?.length) { hapusDrafKalimat(k); return { status: 'ok', data: null } }
  }
  if (r.status === 'ok') {
    const kini = bacaSemuaDrafKalimat()[k]
    if (kini && kini.teks !== d.teks && kini.jenis === 'ubah') ubahDraf(k, (x) => { x.dasar = d.teks; x.menunggu = false })   // operator mengetik lagi selama terkirim -> dasar = yang terkirim
    else hapusDrafKalimat(k, d.teks)
  }
  else if (r.status === 'bentrok') ubahDraf(k, (x) => { x.bentrok = true; x.menunggu = false })
  else if (r.status === 'ditolak') { console.error('[draf kalimat Proyek Luar] ditolak server:', k, r.error); ubahDraf(k, (x) => { x.ditolak = pesanGalat(r.error); if (x.jenis === 'ubah') x.menunggu = false }) }
  return r
}
/** Kirim satu draf lewat rantai (dipakai layar: Tambah / Simpan ubah / Coba lagi). Kiriman tambah lebih lama di entri yang sama
 *  dikirim dulu supaya urutan kalimat terjaga. */
export function kirimDrafKalimat(k: string, pekerjaId: number): Promise<HasilKirimKalimat | null> {
  return antre(async () => {
    const d = bacaSemuaDrafKalimat()[k]
    if (d?.jenis === 'tambah') {
      for (const [kk, dd] of kirimanTambah(pekerjaId, d.entriId)) {
        if (kk === k) break
        if (dd.ditolak) continue
        const r = await kirimKunci(kk)
        if (r?.status === 'koneksi') return r
      }
    }
    return kirimKunci(k)
  })
}
/** Hapus tanda ditolak lalu kirim lagi. */
export function cobaLagiDrafKalimat(k: string, pekerjaId: number) { ubahDraf(k, (x) => { x.ditolak = null; if (x.jenis === 'ubah') x.menunggu = true }); return kirimDrafKalimat(k, pekerjaId) }

/** Kirim semua draf operator yang menunggu (latar: sinyal kembali / aplikasi aktif / tombol). Berhenti di galat sinyal. */
export function kirimSemuaDrafKalimat(pekerjaId: number): Promise<{ terkirim: string[]; bentrok: string[]; ditolak: { kunci: string; error: any }[] }> {
  return antre(async () => {
    const hasil = { terkirim: [] as string[], bentrok: [] as string[], ditolak: [] as { kunci: string; error: any }[] }
    for (const k of Object.keys(bacaSemuaDrafKalimat())) {
      const d = bacaSemuaDrafKalimat()[k]   // dibaca ULANG tiap butir: operator bisa mengetik lagi selama butir sebelumnya terkirim
      // (2 Des 2026, pekerjaan satu langkah) draf 'tambah' teks saja TIDAK dikirim lagi (pekerjaan wajib berfoto) - dipindah ke form
      if (!d || !milik(d, pekerjaId) || d.jenis === 'ketik' || d.jenis === 'tambah' || d.ditolak || (d.jenis === 'ubah' && (!d.menunggu || d.bentrok))) continue
      const r = await kirimKunci(k)
      if (!r) continue
      if (r.status === 'ok') hasil.terkirim.push(k)
      else if (r.status === 'bentrok') hasil.bentrok.push(k)
      else if (r.status === 'ditolak') hasil.ditolak.push({ kunci: k, error: r.error })
      else break                                                   // masih tanpa sinyal -> berhenti, urutan tetap
    }
    return hasil
  })
}

/** (2 Des 2026) Draf catatan versi lama (satu teks utuh) yang ditolak server sesudah saklar dinyalakan, atau bentrok -> baris yang
 * BELUM ada sebagai kalimat aktif entri itu (dan belum ada di kiriman yang menunggu) dijadikan kiriman tambah - tidak dobel,
 * tulisan tidak hilang. Error baca -> {error}, draf lama dibiarkan (dicoba lagi nanti). */
export function alihkanDrafCatatanLama(entriId: number, teks: string, pekerjaId: number, oleh: string): Promise<{ n: number; error?: any }> {
  return antre(() => alihkanSatu(entriId, teks, pekerjaId, oleh))
}
async function alihkanSatu(entriId: number, teks: string, pekerjaId: number, oleh: string): Promise<{ n: number; error?: any }> {
  const ada = new Map<string, number>()   // hitungan per baris: kalimat yang memang ditulis dua kali tetap dua
  const tambahAda = (s: string) => ada.set(s, (ada.get(s) || 0) + 1)
  for (let dari = 0; ; dari += 1000) {
    const { data, error } = await supabase.from('proyek_luar_kalimat' as any).select('id,teks').eq('entri_id', entriId).is('dihapus_pada', null).order('id').range(dari, dari + 999)
    if (error) return { n: 0, error }
    for (const k of (data as any[]) || []) for (const s of pecahKalimatPL(k.teks)) tambahAda(s)
    if (!data || data.length < 1000) break
  }
  for (const [, d] of kirimanTambah(pekerjaId, entriId)) for (const s of pecahKalimatPL(d.teks)) tambahAda(s)
  const baris = pecahKalimatPL(teks).filter((s) => { const n = ada.get(s) || 0; if (n > 0) { ada.set(s, n - 1); return false } return true })
  if (!baris.length) return { n: 0 }
  if (!buatKirimanTambah(entriId, baris.join('\n'), pekerjaId, oleh)) return { n: 0, error: new Error('memori HP penuh') }
  return { n: baris.length }
}
