// PEMUAT KOMPONEN DIKECUALIKAN - SALINAN dari vista-teknik src/lib/muatKodeDikecualikan.ts; JAGA SAMA.
// (Rilis B1, 30 Des 2026) Beda yang disengaja dari vista-teknik:
//   - varian panelIds SAJA (panel dari renhar hari itu), bukan seluruh tabel; daftar dipecah maks 1000 per panggilan.
//   - klien supabase WAJIB diberikan pemanggil (berkas ini tidak mengimpor lib/supabase supaya bisa diuji di Node dgn
//     klien tiruan - scripts/uji-tanda-operator.mjs).
// Aturan (CLAUDE.md A.1/A.2): paginasi .range() 1000 baris dgn urutan tetap (status_id); setiap galat ditangani.
// GAGAL-AMAN: muat PERTAMA gagal = dianggap TIDAK ADA pengecualian (kartu tampil seperti biasa); muat ULANG gagal = data
// terakhir yang berhasil TETAP dipakai. Pesan ke operator urusan pemanggil (perluPesan dari muatKodeDikecualikanTerurut).
// (B1.2 M-1) Peta mengingat DAFTAR PANEL muat terakhir yang berhasil (KUNCI_BERHASIL). Muat gagal utk daftar panel yang BEDA
// = diperlakukan spt muat pertama gagal (peta dikosongkan + pesan): peta lama milik panel lain tidak dipakai diam-diam, dan
// urutan berhasil -> daftar kosong -> gagal tidak berakhir diam-diam dgn peta kosong. Galat dicatat SEKALI per rangkaian gagal.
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

/** Kunci daftar panel (unik, terurut) - pembanding "daftar yang sama dgn muat terakhir yang berhasil". */
export const kunciPanelTanda = (panelIds: (number | string)[]): string => [...new Set((panelIds || []).map(Number).filter((n) => Number.isFinite(n)))].sort((a, b) => a - b).join(',')
// null = peta tidak sah utk daftar mana pun (belum pernah berhasil / dikosongkan karena gagal); '' = sah utk daftar kosong.
let KUNCI_BERHASIL: string | null = null
let DALAM_RANGKAIAN_GAGAL = false
/** Pernah berhasil memuat tanda utk daftar panel BERISI dan peta masih sah. */
export const pemuatPernahBerhasil = (): boolean => KUNCI_BERHASIL !== null && KUNCI_BERHASIL !== ''
/** Peta yang terpasang adalah hasil muat BERHASIL utk daftar panel ini persis. */
export const petaSahUntuk = (panelIds: (number | string)[]): boolean => KUNCI_BERHASIL !== null && KUNCI_BERHASIL === kunciPanelTanda(panelIds)
export function _resetPemuatTanda(): void { KUNCI_BERHASIL = null; DALAM_RANGKAIAN_GAGAL = false }
// opsi.bolehPasang: false = hasil panggilan ini sudah usang (ada muat yang lebih baru) -> peta tidak diubah.
export async function muatKodeDikecualikanGlobal(db: any, panelIds: (number | string)[], opsi: { bolehPasang?: () => boolean } = {}): Promise<boolean> {
  const boleh = () => opsi.bolehPasang?.() ?? true
  const kunci = kunciPanelTanda(panelIds)
  // (B1.1 K2) tanpa panel = tanpa query: peta dikosongkan (sah utk daftar kosong), TIDAK dihitung "pernah berhasil" utk daftar
  // berisi - muat berikutnya yang gagal tetap memunculkan pesan "tanda admin belum termuat".
  if (!kunci) {
    if (boleh()) { setPetaDikecualikanGlobal(new Map()); KUNCI_BERHASIL = ''; DALAM_RANGKAIAN_GAGAL = false }
    return true
  }
  try {
    const baris = await bacaKomponenDikecualikan(db, panelIds)
    if (!boleh()) return true
    setPetaDikecualikanGlobal(bangunPetaDikecualikan(baris))
    KUNCI_BERHASIL = kunci
    DALAM_RANGKAIAN_GAGAL = false
    return true
  } catch (err) {
    // muat basi (boleh() false) tidak menyentuh status rangkaian - hasilnya memang dibuang
    const catat = !DALAM_RANGKAIAN_GAGAL && boleh()
    if (boleh()) DALAM_RANGKAIAN_GAGAL = true
    if (KUNCI_BERHASIL === kunci) {
      if (catat) console.error('[Komponen dikecualikan] gagal memuat ulang - data terakhir yang berhasil (daftar panel sama) tetap dipakai:', err)
    } else {
      if (catat) console.error('[Komponen dikecualikan] gagal memuat - dianggap TIDAK ADA pengecualian (kartu tampil seperti biasa):', err)
      if (boleh()) { setPetaDikecualikanGlobal(new Map()); KUNCI_BERHASIL = null }
    }
    return false
  }
}

// PENJAGA URUTAN - semua pemuat (loadData, HP dibuka kembali, event timer) WAJIB lewat sini: hanya panggilan TERAKHIR yang
// boleh memasang peta, jadi hasil muat lama yang terlambat tidak menimpa hasil yang lebih baru.
// terbaru=false: ada muat yang lebih baru; pemanggil mengabaikan hasil (termasuk pesan gagal).
// perluPesan (B1.2 M-1) = muat gagal DAN peta tidak sah utk daftar panel ini -> pemanggil menampilkan "tanda admin belum termuat".
let URUTAN_MUAT = 0
export async function muatKodeDikecualikanTerurut(db: any, panelIds: (number | string)[]): Promise<{ ok: boolean; terbaru: boolean; perluPesan: boolean }> {
  const ke = ++URUTAN_MUAT
  const ok = await muatKodeDikecualikanGlobal(db, panelIds, { bolehPasang: () => ke === URUTAN_MUAT })
  return { ok, terbaru: ke === URUTAN_MUAT, perluPesan: !ok && !petaSahUntuk(panelIds) }
}
