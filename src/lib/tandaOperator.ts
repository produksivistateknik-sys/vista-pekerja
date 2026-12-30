// TANDA "TIDAK DIPERLUKAN" DI APLIKASI OPERATOR (Rilis B1, 30 Des 2026) - satu sumber aturan utk OperatorView:
//   - keadaanBarisTugas: baris kartu kerja (dipakai loop kartu DAN chip statistik - CLAUDE.md B.1);
//   - adaTimerBerjalanKode: kartu bertanda yang masih punya timer berjalan tetap tampil (hanya tombol Selesai);
//   - periksaMulaiTanda: penjaga tombol Mulai (cek SERVER saat klik, termasuk BUSBAR dgn tahap);
//   - pesanTandaDitolak: pesan penolakan dibatasi frekuensinya (Mulai massal memanggil berulang).
// Semua di balik flag Vite VITE_FITUR_TIDAK_DIPERLUKAN === '1' (default MATI). Flag mati -> keadaanBarisTugas sama persis
// dgn aturan lama loop kartu (BOM, qty > 0, selesai sebelum tanggal kartu) dan tidak ada query tambahan.
// Hanya proses BUSBAR / WIRING CONTROL / WIRING POWER (satu-satunya proses yang bisa ditandai server). Tahap "WIRING" milik
// PASANG KOMPONEN (KomponenPasangView) BUKAN proses WIRING dan tidak tersentuh.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { selesaiSebelumTanggal } from './panelHelpers'
import { bangunPetaDikecualikan, kodeDikecualikan, petaDikecualikanGlobal, type PetaDikecualikan } from './kodeDikecualikan'

// import.meta.env tidak ada di Node (uji) -> optional chaining; Vite mengganti nilainya saat build.
export const FITUR_TIDAK_DIPERLUKAN: boolean = (import.meta as any).env?.VITE_FITUR_TIDAK_DIPERLUKAN === '1'

export const PROSES_TANDA_OPERATOR: readonly string[] = ['BUSBAR', 'WIRING CONTROL', 'WIRING POWER']
export const PROSES_TANDA_WIRING: readonly string[] = ['WIRING CONTROL', 'WIRING POWER']
export const LABEL_KARTU_BERTANDA = 'Tidak diperlukan (admin) - hentikan timer'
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
  if (a.fitur && PROSES_TANDA_OPERATOR.includes(a.proses) && kodeDikecualikan(a.panelId, a.proses, a.kode, a.peta ?? petaDikecualikanGlobal())) return 'bertanda'
  return 'tampil'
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

// Chip statistik per proses: komponen unik (panel+kode) yang menjadi kartu kerja ('tampil') + yang sudah >= 100%.
// Kartu bertanda (hanya utk menghentikan timer) TIDAK dihitung - itu bukan pekerjaan.
export function hitungChipProses(o: { tasks: any[]; proses: string; panelsMap: Record<string, any>; getEffCfg: (tipe: string) => any; viewDate: string; fitur: boolean; peta?: PetaDikecualikan; progresTerkini: (cl: any, proses: string) => number }): { total: number; selesai: number } {
  const kunciDilihat = new Set<string>()
  let total = 0, selesai = 0
  for (const t of o.tasks || []) {
    const panelId = t?.panel_id || t?.panelId
    const panel = o.panelsMap[panelId]
    if (!panel) continue
    const cfg = o.getEffCfg(panel.tipe)
    if (!cfg) continue
    const items = (cfg.wps || []).flatMap((w: any) => w.items || [])
    for (const kode of (t.komponen || []) as string[]) {
      if (typeof kode !== 'string' || kode.startsWith('__wiring_')) continue
      const k = `${panelId}_${kode}`
      if (kunciDilihat.has(k)) continue
      kunciDilihat.add(k)
      const keadaan = keadaanBarisTugas({ panel, panelId, kode, proses: o.proses, viewDate: o.viewDate, adaItem: items.some((it: any) => it.kode === kode), fitur: o.fitur, peta: o.peta })
      if (keadaan !== 'tampil') continue
      total++
      if (o.progresTerkini(panel.checklist?.[kode], o.proses) >= 100) selesai++
    }
  }
  return { total, selesai }
}

// ── penjaga tombol Mulai ──────────────────────────────────────────────────────────────────────────────
export type HasilCekTanda = 'boleh' | 'bertanda' | 'gagal'
// Cek SERVER satu panel+proses (fungsi komponen_dikecualikan_aktif, SELECT saja, anon boleh EXECUTE).
export async function cekTandaServer(db: any, panelId: number, kode: string, proses: string): Promise<HasilCekTanda> {
  try {
    const { data, error } = await db.rpc('komponen_dikecualikan_aktif', { p_panel_ids: [Number(panelId)], p_proses: proses }).range(0, 999)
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
// Proses di luar BUSBAR/WIRING -> boleh tanpa query. Peta lokal sudah bertanda -> tolak tanpa query. Selain itu cek server:
// bertanda -> tolak; gagal -> WIRING ditolak (pesan koneksi), proses lain (BUSBAR) tetap boleh dimulai.
export async function periksaMulaiTanda(db: any, panelId: number, kode: string, proses: string, o: { peta?: PetaDikecualikan; sekarang?: () => number } = {}): Promise<PutusanMulai> {
  if (!PROSES_TANDA_OPERATOR.includes(proses)) return { boleh: true }
  if (kodeDikecualikan(panelId, proses, kode, o.peta ?? petaDikecualikanGlobal())) return { boleh: false, alasan: 'bertanda' }
  const now = (o.sekarang || Date.now)()
  const k = `${Number(panelId)}|${kode}|${proses}`
  let ada = cacheCek.get(k)
  if (!ada || now - ada.t >= 3000) {
    const p = cekTandaServer(db, panelId, kode, proses)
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
