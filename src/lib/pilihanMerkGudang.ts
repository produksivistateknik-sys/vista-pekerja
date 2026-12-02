// PILIHAN MERK GUDANG DI BARIS (2 Des 2026) - aturan pilihan merk + alasan sebelum ✓ (dipakai components/ChipMerkGudang &
// PermintaanGudangTab). Permintaan TANPA merk -> alasan otomatis ALASAN_TANPA_MERK (server tetap mewajibkan alasan).
import { supabase } from "./supabase";
import { merkTampil, merkSama, alasanCepatMerk, ALASAN_TANPA_MERK, MIN_ALASAN_MERK, MAKS_ALASAN_MERK } from "./merkPermintaan";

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


// OPSI MERK: master bernama sama & kategori sama (selain master asal, bermerk, unik per merk) - disimpan MENTAH per barang
// (master asal + nama) lalu disaring per item (merk diminta bisa beda antar item dgn master sama bila master diedit sesudahnya).
// Cache dikosongkan bila server menolak pilihan (22023: master dihapus/diganti nama) - lihat kosongkanCacheOpsiMerk.
export type OpsiMerk = { id: number; merk: string };
type BarisMaster = { id: number; nama: string | null; merk: string | null; kategori: string | null };
const escLike = (t: string) => t.replace(/[\\%_]/g, (c) => "\\" + c);
const cacheOpsi = new Map<string, Promise<OpsiMerk[]>>();
export const kosongkanCacheOpsiMerk = () => cacheOpsi.clear();
function muatMasterMerk(item: ItemChipMerk): Promise<OpsiMerk[]> {
  const nama = String(item.nama_komponen || "").trim();
  const kunci = `${item.komponen_master_id ?? "x"}|${nama.toLowerCase()}`;
  const ada = cacheOpsi.get(kunci);
  if (ada) return ada;
  const janji = (async () => {
    if (!nama) return [];
    let kategori: string | null = null;
    if (item.komponen_master_id) {
      const { data, error } = await supabase.from("komponen_master").select("kategori").eq("id", item.komponen_master_id).range(0, 0);
      if (error) throw error;
      kategori = (data as { kategori: string | null }[] | null)?.[0]?.kategori ?? null;
    }
    let q = supabase.from("komponen_master").select("id,nama,merk,kategori").ilike("nama", escLike(nama)).order("id").range(0, 199);
    if (item.komponen_master_id) q = kategori == null ? q.is("kategori", null) : q.eq("kategori", kategori); // = server (is distinct from)
    const { data, error } = await q;
    if (error) throw error;
    const lihat = new Set<string>();
    return ((data as BarisMaster[] | null) || [])
      .filter(m => String(m.nama || "").trim().toLowerCase() === nama.toLowerCase() && m.id !== item.komponen_master_id && merkTampil(m.merk))
      .filter(m => { const k = String(merkTampil(m.merk)).toLowerCase(); if (lihat.has(k)) return false; lihat.add(k); return true; })
      .map(m => ({ id: Number(m.id), merk: String(merkTampil(m.merk)) }));
  })();
  cacheOpsi.set(kunci, janji);
  janji.catch(() => cacheOpsi.delete(kunci));
  return janji;
}
/** Merk lain utk item ini (merk sama dgn yang diminta item ini disaring di sini, bukan di cache). */
export async function muatOpsiMerk(item: ItemChipMerk): Promise<OpsiMerk[]> {
  const diminta = merkTampil(item.merk);
  return (await muatMasterMerk(item)).filter(o => !merkSama(o.merk, diminta));
}
