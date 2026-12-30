// KOMPONEN DIKECUALIKAN PER PANEL - SALINAN dari vista-teknik src/lib/kodeDikecualikan.ts (SUBSET); JAGA SAMA.
// (Rilis B1, 30 Des 2026) Aplikasi operator menghormati tanda "tidak diperlukan / tidak dipakai" dari admin
// (tabel panel_komponen_status lewat view v_komponen_dikecualikan_aktif / fungsi komponen_dikecualikan_aktif).
// Subset yang disalin: bangunPetaDikecualikan, kodeDikecualikan, prosesDikecualikan, setPetaDikecualikanGlobal,
// petaDikecualikanGlobal, versiDikecualikanGlobal, dengarDikecualikan. Isi fungsi SAMA dgn vista-teknik (status/label
// tampilan admin tidak disalin - operator tidak membutuhkannya). Ubah aturan di vista-teknik -> ubah juga di sini.
// Aturan: TIDAK ADA baris = dipakai. Kode '*' = SELURUH PROSES (hanya PROSES_BOLEH_SEMUA; sama dgn _pks_boleh_semua di RPC
// & CHECK vista-teknik). '*' MENANG atas tanda per kode. Baris '*' utk proses lain DIABAIKAN.
// Berkas ini MURNI (tanpa supabase/React) - diuji di Node (scripts/uji-tanda-operator.mjs).

export type BarisDikecualikan = { panel_id: number | string; kode_komponen: string; proses: string; status?: string | null }
// kunci `${panelId}|${proses}` -> himpunan kode yang dikecualikan ('*' = seluruh proses)
export type PetaDikecualikan = Map<string, Set<string>>

export const KODE_SELURUH_PROSES = '*'
export const PROSES_BOLEH_SEMUA: readonly string[] = ['BUSBAR', 'WIRING CONTROL', 'WIRING POWER']
// (T2, 30 Des 2026) 7 proses mekanik yang bisa ditandai PER KODE - SALINAN vista-teknik PROSES_MEKANIK_TANDA (= c_mekanik di
// _pks_cek & trigger panels_validate_urutan_progres migrasi 20261230010000). Ubah bersamaan.
export const PROSES_MEKANIK_TANDA: readonly string[] = ['POTONG', 'BENDING', 'STEL', 'FINISHING', 'RENDAM', 'PAINTING', 'RAKIT']

const kunci = (panelId: unknown, proses: string) => `${Number(panelId)}|${proses}`

let PETA_GLOBAL: PetaDikecualikan = new Map()
let VERSI_GLOBAL = 0
const PENDENGAR = new Set<() => void>()

export function bangunPetaDikecualikan(rows: BarisDikecualikan[] | null | undefined): PetaDikecualikan {
  const peta: PetaDikecualikan = new Map()
  for (const r of rows || []) {
    const id = Number(r?.panel_id)
    if (!Number.isFinite(id) || !r?.kode_komponen || !r?.proses) continue
    if (r.kode_komponen === KODE_SELURUH_PROSES && !PROSES_BOLEH_SEMUA.includes(r.proses)) continue
    const k = kunci(id, r.proses)
    let s = peta.get(k)
    if (!s) { s = new Set(); peta.set(k, s) }
    s.add(r.kode_komponen)
  }
  return peta
}

// Versi hanya naik bila ISI peta berubah - muat ulang yang hasilnya sama (mis. tabel tetap kosong) tidak memicu render ulang.
const sidik = (peta: PetaDikecualikan) => [...peta].map(([k, s]) => k + ':' + [...s].sort().join(',')).sort().join(';')
export function setPetaDikecualikanGlobal(peta: PetaDikecualikan): void {
  const berubah = sidik(peta) !== sidik(PETA_GLOBAL)
  PETA_GLOBAL = peta
  if (berubah) { VERSI_GLOBAL++; PENDENGAR.forEach((f) => { try { f() } catch (e) { console.error('[Komponen dikecualikan] pendengar gagal:', e) } }) }
}
export const petaDikecualikanGlobal = (): PetaDikecualikan => PETA_GLOBAL
export const versiDikecualikanGlobal = (): number => VERSI_GLOBAL
// Langganan perubahan versi (dipakai lib/useVersiDikecualikan lewat useSyncExternalStore). Mengembalikan fungsi berhenti.
export function dengarDikecualikan(f: () => void): () => void {
  PENDENGAR.add(f)
  return () => { PENDENGAR.delete(f) }
}

// SELURUH proses ini dikecualikan utk panel ini (ada tanda '*').
export function prosesDikecualikan(panelId: unknown, proses: string, peta: PetaDikecualikan = PETA_GLOBAL): boolean {
  return !!peta.get(kunci(panelId, proses))?.has(KODE_SELURUH_PROSES)
}

// Kode ini dikecualikan (bertanda sendiri ATAU seluruh prosesnya bertanda '*').
export function kodeDikecualikan(panelId: unknown, proses: string, kode: string, peta: PetaDikecualikan = PETA_GLOBAL): boolean {
  const s = peta.get(kunci(panelId, proses))
  return !!s && (s.has(kode) || s.has(KODE_SELURUH_PROSES))
}
