// PEMUAT KOMPONEN DIKECUALIKAN - SALINAN dari vista-teknik src/lib/muatKodeDikecualikan.ts; JAGA SAMA.
// (Rilis B1, 30 Des 2026) Beda yang disengaja dari vista-teknik:
//   - varian panelIds SAJA (panel dari renhar hari itu), bukan seluruh tabel; daftar dipecah maks 1000 per panggilan.
//   - klien supabase WAJIB diberikan pemanggil (berkas ini tidak mengimpor lib/supabase supaya bisa diuji di Node dgn
//     klien tiruan - scripts/uji-tanda-operator.mjs).
// Aturan (CLAUDE.md A.1/A.2): paginasi .range() 1000 baris dgn urutan tetap (status_id); setiap galat ditangani.
// GAGAL-AMAN: muat PERTAMA gagal = dianggap TIDAK ADA pengecualian (kartu tampil seperti biasa); muat ULANG gagal = data
// terakhir yang berhasil TETAP dipakai. Pesan ke operator urusan pemanggil (pemuatPernahBerhasil).
import { bangunPetaDikecualikan, setPetaDikecualikanGlobal, type BarisDikecualikan } from './kodeDikecualikan'

const VIEW = 'v_komponen_dikecualikan_aktif'
const HALAMAN = 1000
export const MAKS_PANEL_PER_PANGGILAN = 1000

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function bacaKomponenDikecualikan(db: any, panelIds: (number | string)[]): Promise<BarisDikecualikan[]> {
  const unik = [...new Set((panelIds || []).map(Number).filter((n) => Number.isFinite(n)))]
  if (unik.length === 0) return []
  const semua: BarisDikecualikan[] = []
  for (let i = 0; i < unik.length; i += MAKS_PANEL_PER_PANGGILAN) {
    const ids = unik.slice(i, i + MAKS_PANEL_PER_PANGGILAN)
    for (let dari = 0; ; dari += HALAMAN) {
      const { data, error } = await db.from(VIEW).select('panel_id,kode_komponen,proses,status').in('panel_id', ids)
        .order('status_id').range(dari, dari + HALAMAN - 1)
      if (error) throw new Error(`${VIEW} (baris ${dari}+): ${error.message || error}`)
      semua.push(...(data || []))
      if (!data || data.length < HALAMAN) break
    }
  }
  return semua
}

let PERNAH_BERHASIL = false
export const pemuatPernahBerhasil = (): boolean => PERNAH_BERHASIL
// opsi.bolehPasang: false = hasil panggilan ini sudah usang (ada muat yang lebih baru) -> peta tidak diubah.
export async function muatKodeDikecualikanGlobal(db: any, panelIds: (number | string)[], opsi: { bolehPasang?: () => boolean } = {}): Promise<boolean> {
  const boleh = () => opsi.bolehPasang?.() ?? true
  // (B1.1 K2) tanpa panel = tanpa query: peta dikosongkan, tetapi TIDAK dihitung "pernah berhasil" (muat sungguhan berikutnya
  // yang gagal tetap memunculkan pesan "tanda admin belum termuat").
  if (![...new Set((panelIds || []).map(Number).filter((n) => Number.isFinite(n)))].length) {
    if (boleh()) setPetaDikecualikanGlobal(new Map())
    return true
  }
  try {
    const baris = await bacaKomponenDikecualikan(db, panelIds)
    if (!boleh()) return true
    setPetaDikecualikanGlobal(bangunPetaDikecualikan(baris))
    PERNAH_BERHASIL = true
    return true
  } catch (err) {
    if (PERNAH_BERHASIL) {
      console.error('[Komponen dikecualikan] gagal memuat ulang - data terakhir yang berhasil tetap dipakai:', err)
    } else {
      console.error('[Komponen dikecualikan] gagal memuat - dianggap TIDAK ADA pengecualian (kartu tampil seperti biasa):', err)
      if (boleh()) setPetaDikecualikanGlobal(new Map())
    }
    return false
  }
}

// PENJAGA URUTAN - semua pemuat (loadData, HP dibuka kembali, event timer) WAJIB lewat sini: hanya panggilan TERAKHIR yang
// boleh memasang peta, jadi hasil muat lama yang terlambat tidak menimpa hasil yang lebih baru.
// terbaru=false: ada muat yang lebih baru; pemanggil mengabaikan hasil (termasuk pesan gagal).
let URUTAN_MUAT = 0
export async function muatKodeDikecualikanTerurut(db: any, panelIds: (number | string)[]): Promise<{ ok: boolean; terbaru: boolean }> {
  const ke = ++URUTAN_MUAT
  const ok = await muatKodeDikecualikanGlobal(db, panelIds, { bolehPasang: () => ke === URUTAN_MUAT })
  return { ok, terbaru: ke === URUTAN_MUAT }
}
