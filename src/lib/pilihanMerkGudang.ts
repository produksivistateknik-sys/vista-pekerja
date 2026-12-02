// PILIHAN MERK GUDANG DI BARIS (2 Des 2026) - aturan pilihan merk + alasan sebelum ✓ (dipakai components/ChipMerkGudang &
// PermintaanGudangTab). Permintaan TANPA merk -> alasan otomatis ALASAN_TANPA_MERK (server tetap mewajibkan alasan).
import { merkTampil, alasanCepatMerk, ALASAN_TANPA_MERK, MIN_ALASAN_MERK, MAKS_ALASAN_MERK } from "./merkPermintaan";

export type GantiMerk = { merk: string | null; masterId: number | null; alasan: string };
export type PilihanMerk = { masterId: number; merk: string; alasanJenis: "" | "0" | "1" | "lain"; alasanLain: string };
export type ItemChipMerk = { id: number; komponen_master_id?: number | null; nama_komponen?: string | null; merk?: string | null; merk_belum_dipilih?: boolean | null };

/** Alasan yang akan dikirim (null = belum sah). Permintaan tanpa merk -> alasan otomatis. */
export function alasanPilihan(item: ItemChipMerk, p: PilihanMerk | null | undefined): string | null {
  if (!p) return null;
  const diminta = merkTampil(item.merk);
  if (!diminta) return ALASAN_TANPA_MERK;
  if (p.alasanJenis === "lain") { const t = p.alasanLain.trim(); return t.length >= MIN_ALASAN_MERK && t.length <= MAKS_ALASAN_MERK ? t : null; }
  if (p.alasanJenis !== "") return alasanCepatMerk(diminta)[Number(p.alasanJenis)] ?? null;
  return null;
}
/** ✓ boleh ditekan: merk tidak diganti, atau diganti dgn alasan sah. */
export const pilihanSah = (item: ItemChipMerk, p: PilihanMerk | null | undefined): boolean => !p || alasanPilihan(item, p) !== null;
/** Argumen penggantian utk RPC (null = tidak diganti / belum sah). */
export function gantiDariPilihan(item: ItemChipMerk, p: PilihanMerk | null | undefined): GantiMerk | null {
  const alasan = alasanPilihan(item, p);
  return p && alasan ? { merk: p.merk, masterId: p.masterId, alasan } : null;
}

