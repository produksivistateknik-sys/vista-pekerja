// TANDA "TIDAK DIPERLUKAN" DI APLIKASI OPERATOR (Rilis B1, 30 Des 2026) - satu sumber aturan utk OperatorView:
//   - keadaanBarisTugas / kodeBertandaOperator: baris kartu kerja & SATU predikat bertanda (loop kartu, chip statistik, popup
//     pilih komponen - CLAUDE.md B.1). Flag nyala TANPA tanda = identik dgn flag mati (kartu & chip).
//   - adaTimerBerjalanKode: kartu bertanda yang masih punya timer berjalan tetap tampil (hanya tombol Selesai);
//   - periksaMulaiTanda: penjaga tombol Mulai (cek SERVER saat klik, termasuk BUSBAR dgn tahap);
//   - pesanTandaDitolak: pesan penolakan dibatasi frekuensinya (Mulai massal memanggil berulang).
// Semua di balik flag Vite VITE_FITUR_TIDAK_DIPERLUKAN === '1' (default MATI). Flag mati -> keadaanBarisTugas sama persis
// dgn aturan lama loop kartu (BOM, qty > 0, selesai sebelum tanggal kartu) dan tidak ada query tambahan.
// Proses: BUSBAR / WIRING CONTROL / WIRING POWER + (T4, 30 Des 2026) 7 proses mekanik POTONG..RAKIT per kode (PROSES_MEKANIK_TANDA,
// server _pks_cek migrasi 20261230010000). PASANG KOMPONEN TIDAK (server belum menerima); tahap "WIRING" milik PASANG KOMPONEN
// (KomponenPasangView) BUKAN proses WIRING dan tidak tersentuh.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { selesaiSebelumTanggal } from './panelHelpers'
import { bangunPetaDikecualikan, kodeDikecualikan, petaDikecualikanGlobal, PROSES_BOLEH_SEMUA, PROSES_MEKANIK_TANDA, type PetaDikecualikan } from './kodeDikecualikan'

// import.meta.env tidak ada di Node (uji) -> optional chaining; Vite mengganti nilainya saat build.
export const FITUR_TIDAK_DIPERLUKAN: boolean = (import.meta as any).env?.VITE_FITUR_TIDAK_DIPERLUKAN === '1'

// (T4) = proses yang bisa ditandai server: BUSBAR/WIRING (PROSES_BOLEH_SEMUA) + 7 proses mekanik (PROSES_MEKANIK_TANDA). Tidak disalin ulang.
export const PROSES_TANDA_OPERATOR: readonly string[] = [...PROSES_BOLEH_SEMUA, ...PROSES_MEKANIK_TANDA]
export const PROSES_TANDA_WIRING: readonly string[] = ['WIRING CONTROL', 'WIRING POWER']
export const LABEL_KARTU_BERTANDA = 'Tidak diperlukan (admin) - hentikan timer'
// (T4) toolbar aksi massal saat SEMUA kartu terkumpul bertanda (hanya kartu hentikan timer yang tersisa)
export const PESAN_SEMUA_BERTANDA = 'Komponen yang tersisa ditandai TIDAK DIPERLUKAN oleh admin - tidak ada yang perlu dimulai. Hentikan timernya lewat tombol Selesai di kartu masing-masing.'
export const PESAN_TANDA_BELUM_TERMUAT = 'Tanda admin belum termuat - kartu ditampilkan seperti biasa.'

const CL_KOSONG = { qty: 0, qtyProses: {}, progress: {}, progressByDate: {}, qtyProsesByDate: {} }

export type KeadaanBaris = 'buang' | 'tampil' | 'bertanda'
// Aturan baris kartu kerja. 'buang' = bukan kartu; 'tampil' = kartu kerja biasa; 'bertanda' = ditandai admin (kartu hanya
// tampil bila masih ada timer berjalan - keputusan pemanggil lewat adaTimerBerjalanKode).
// Tiga syarat pertama = aturan lama loop kartu OperatorView PERSIS (urutan & default checklist sama).
export function keadaanBarisTugas(a: { panel: any; panelId: unknown; kode: string; proses: string; viewDate: string; adaItem: boolean; fitur: boolean; peta?: PetaDikecualikan }): KeadaanBaris {
  const busbar = a.proses === 'BUSBAR'
  if (!a.adaItem && !busbar) return 'buang'
  const cl = a.panel?.checklist?.[a.kode] || CL_KOSONG
  if (!busbar && (cl.qty || 0) <= 0) return 'buang'
  if (!busbar && selesaiSebelumTanggal(cl, a.proses, a.viewDate)) return 'buang'
  if (kodeBertandaOperator(a.panelId, a.proses, a.kode, a.fitur, a.peta)) return 'bertanda'
  return 'tampil'
}

// SATU predikat "bertanda utk operator" (B1.1): flag nyala + proses PROSES_TANDA_OPERATOR + kode bertanda (per kode atau '*').
// Dipakai loop kartu (lewat keadaanBarisTugas), chip statistik, dan popup pilih komponen. Flag mati / tanpa tanda -> false.
export function kodeBertandaOperator(panelId: unknown, proses: string, kode: string, fitur: boolean, peta?: PetaDikecualikan): boolean {
  return fitur && PROSES_TANDA_OPERATOR.includes(proses) && kodeDikecualikan(panelId, proses, kode, peta ?? petaDikecualikanGlobal())
}

// Ada timer BERJALAN (milik siapa pun, tahap apa pun) utk panel+kode+proses ini - dari daftar timer kartu (timerHariIni).
export function adaTimerBerjalanKode(timers: any[] | null | undefined, panelId: unknown, kode: string, proses: string): boolean {
  return (timers || []).some((t: any) => !t?.selesai && Number(t?.panel_id) === Number(panelId) && t?.kode_komponen === kode && t?.proses === proses)
}
// Tahap timer yang masih berjalan (null = tanpa tahap) - tombol Selesai kartu bertanda menutup SEMUA tahap.
export function tahapTimerBerjalan(timers: any[] | null | undefined, panelId: unknown, kode: string, proses: string): (string | null)[] {
  const s = new Set<string | null>()
  for (const t of timers || []) if (!t?.selesai && Number(t?.panel_id) === Number(panelId) && t?.kode_komponen === kode && t?.proses === proses) s.add(t?.tahap || null)
  return [...s]
}

// ── penjaga tombol Mulai ──────────────────────────────────────────────────────────────────────────────
export type HasilCekTanda = 'boleh' | 'bertanda' | 'gagal'
// (B1.1 M1) batas waktu cek server: lewat -> 'gagal' (WIRING ditolak dgn pesan koneksi, BUSBAR & 7 proses mekanik boleh). Pola sama dgn
// withTimeout lib/koneksi.ts (fungsi itu tidak diekspor); timer dibersihkan supaya tidak menahan apa pun.
export const BATAS_CEK_TANDA_MS = 4000
function denganBatasWaktu<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined
  const habis = new Promise<never>((_, tolak) => { t = setTimeout(() => tolak(new Error(`cek tanda melewati ${ms} ms`)), ms) })
  return Promise.race([Promise.resolve(p), habis]).finally(() => { if (t) clearTimeout(t) })
}
// Cek SERVER satu panel+proses (fungsi komponen_dikecualikan_aktif, SELECT saja, anon boleh EXECUTE).
export async function cekTandaServer(db: any, panelId: number, kode: string, proses: string, batasMs: number = BATAS_CEK_TANDA_MS): Promise<HasilCekTanda> {
  try {
    const { data, error } = await denganBatasWaktu<any>(db.rpc('komponen_dikecualikan_aktif', { p_panel_ids: [Number(panelId)], p_proses: proses }).range(0, 999), batasMs)
    if (error) { console.error(`[tandaOperator] cek tanda ${proses} ${kode} panel ${panelId} gagal:`, error); return 'gagal' }
    return kodeDikecualikan(panelId, proses, kode, bangunPetaDikecualikan(data || [])) ? 'bertanda' : 'boleh'
  } catch (e) {
    console.error(`[tandaOperator] cek tanda ${proses} ${kode} panel ${panelId} gagal:`, e)
    return 'gagal'
  }
}

// Satu pemeriksaan server per panel+kode+proses dalam 3 dtk (Mulai tim memanggil startTimer per operator). Hasil 'gagal'
// TIDAK disimpan: tekan Mulai lagi = periksa ulang.
const cacheCek = new Map<string, { t: number; p: Promise<HasilCekTanda> }>()
export function _resetCacheTanda(): void { cacheCek.clear(); terakhirPesan.clear() }

export type PutusanMulai = { boleh: true } | { boleh: false; alasan: 'bertanda' | 'koneksi' }
// Proses di luar PROSES_TANDA_OPERATOR (mis. PASANG KOMPONEN, QC TEST) -> boleh tanpa query. Peta lokal sudah bertanda -> tolak
// tanpa query. Selain itu cek server (1 RPC per panel+kode+proses, disimpan 3 dtk): bertanda -> tolak; gagal -> WIRING ditolak
// (pesan koneksi), proses lain (BUSBAR, T4: 7 proses mekanik) tetap boleh dimulai.
export async function periksaMulaiTanda(db: any, panelId: number, kode: string, proses: string, o: { peta?: PetaDikecualikan; sekarang?: () => number; batasMs?: number } = {}): Promise<PutusanMulai> {
  if (!PROSES_TANDA_OPERATOR.includes(proses)) return { boleh: true }
  if (kodeDikecualikan(panelId, proses, kode, o.peta ?? petaDikecualikanGlobal())) return { boleh: false, alasan: 'bertanda' }
  const now = (o.sekarang || Date.now)()
  const k = `${Number(panelId)}|${kode}|${proses}`
  let ada = cacheCek.get(k)
  if (!ada || now - ada.t >= 3000) {
    const p = cekTandaServer(db, panelId, kode, proses, o.batasMs)
    ada = { t: now, p }
    cacheCek.set(k, ada)
    p.then((h) => { if (h === 'gagal' && cacheCek.get(k)?.p === p) cacheCek.delete(k) })
  }
  const h = await ada.p
  if (h === 'bertanda') return { boleh: false, alasan: 'bertanda' }
  if (h === 'gagal' && PROSES_TANDA_WIRING.includes(proses)) return { boleh: false, alasan: 'koneksi' }
  return { boleh: true }
}

// Pesan paling banyak sekali per panel+komponen+proses+alasan per 5 dtk.
const terakhirPesan = new Map<string, number>()
export function teksTandaDitolak(kode: string, proses: string, alasan: 'bertanda' | 'koneksi'): string {
  return alasan === 'bertanda'
    ? `${proses} ${kode}\nKomponen ini ditandai TIDAK DIPERLUKAN oleh admin - tidak perlu dikerjakan. Timer tidak dimulai.`
    : `Tidak bisa memeriksa tanda admin untuk ${proses} ${kode} karena koneksi bermasalah. Timer belum dimulai - coba tekan Mulai lagi.`
}
export function pesanTandaDitolak(panelId: number, kode: string, proses: string, alasan: 'bertanda' | 'koneksi', o: { tampil?: (s: string) => void; sekarang?: () => number } = {}): boolean {
  const now = (o.sekarang || Date.now)()
  const k = `${Number(panelId)}|${kode}|${proses}|${alasan}`
  if (now - (terakhirPesan.get(k) ?? -Infinity) < 5000) return false
  terakhirPesan.set(k, now)
  try { (o.tampil || ((s: string) => window.alert(s)))(teksTandaDitolak(kode, proses, alasan)) } catch { /* tanpa window */ }
  return true
}
