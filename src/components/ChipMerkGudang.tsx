// CHIP MERK DI BARIS PERMINTAAN GUDANG (2 Des 2026) - merk yang dikeluarkan dipilih di BARIS barang SEBELUM ✓ (dulu di modal
// sesudahnya). Ketuk chip "X ▾" -> lembar pilihan dari bawah layar (tidak terpotong di 360px): merk diminta (tanda "diminta") + merk lain
// barang bernama sama & kategori sama dari komponen_master (dimuat saat diketuk, disimpan per barang). Diganti -> chip kuning
// "diganti dari X" + chip alasan wajib (✓ nonaktif sampai dipilih). Permintaan TANPA merk -> boleh pilih tanpa alasan (alasan otomatis
// ALASAN_TANPA_MERK, tampil "Merk dipilih Gudang"). Server memeriksa ulang semua aturan (RPC proses_pemenuhan_permintaan 7 argumen).
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { WARNA } from "../lib/warnaTema";
import {
  merkTampil, merkSama, labelMerkGanti, MIN_ALASAN_MERK, MAKS_ALASAN_MERK, TEKS_MERK_KOSONG,
  merkBelumDipilih, LABEL_MERK_BELUM_DIPILIH, JUDUL_MERK_BELUM_DIPILIH,
} from "../lib/merkPermintaan";
import { alasanPilihan, type PilihanMerk, type ItemChipMerk } from "../lib/pilihanMerkGudang";

type OpsiMerk = { id: number; merk: string };
type BarisMaster = { id: number; nama: string | null; merk: string | null; kategori: string | null };

const LABEL_ALASAN = ["Stok merk diminta kosong", "Pengganti setara"];
const escLike = (t: string) => t.replace(/[\\%_]/g, (c) => "\\" + c);

// Opsi merk per barang (master asal + nama) - satu query per barang per sesi; gagal = tidak disimpan (dicoba lagi saat diketuk).
const cacheOpsi = new Map<string, Promise<OpsiMerk[]>>();
function muatOpsiMerk(item: ItemChipMerk): Promise<OpsiMerk[]> {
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
    const diminta = merkTampil(item.merk), lihat = new Set<string>();
    return ((data as BarisMaster[] | null) || [])
      .filter(m => String(m.nama || "").trim().toLowerCase() === nama.toLowerCase() && m.id !== item.komponen_master_id && merkTampil(m.merk) && !merkSama(m.merk, diminta))
      .filter(m => { const k = String(merkTampil(m.merk)).toLowerCase(); if (lihat.has(k)) return false; lihat.add(k); return true; })
      .map(m => ({ id: Number(m.id), merk: String(merkTampil(m.merk)) }));
  })();
  cacheOpsi.set(kunci, janji);
  janji.catch(() => cacheOpsi.delete(kunci));
  return janji;
}

export function ChipMerkGudang({ item, pilihan, onUbah, disabled }: {
  item: ItemChipMerk; pilihan: PilihanMerk | null | undefined; onUbah: (p: PilihanMerk | null) => void; disabled?: boolean;
}) {
  const [buka, setBuka] = useState(false);
  const [opsi, setOpsi] = useState<OpsiMerk[] | null>(null);
  const [galat, setGalat] = useState("");
  const diminta = merkTampil(item.merk);
  const ganti = !!pilihan;
  const alasanWajib = ganti && !!diminta;
  const alasan = alasanPilihan(item, pilihan);

  useEffect(() => {
    if (!buka || opsi) return;
    let batal = false;
    muatOpsiMerk(item).then(o => { if (!batal) { setOpsi(o); setGalat(""); } }).catch(e => {
      console.error("[Gudang] muat merk lain gagal:", e);
      if (!batal) setGalat("Daftar merk lain gagal dimuat - tutup lalu ketuk chip lagi.");
    });
    return () => { batal = true; };
  }, [buka, opsi, item]);
  useEffect(() => {
    if (!buka) return;
    const tutup = (e: KeyboardEvent) => { if (e.key === "Escape") setBuka(false); };
    window.addEventListener("keydown", tutup);
    return () => window.removeEventListener("keydown", tutup);
  }, [buka]);

  const pilihMerk = (o: OpsiMerk | null) => {
    onUbah(o ? { masterId: o.id, merk: o.merk, alasanJenis: pilihan?.alasanJenis ?? "", alasanLain: pilihan?.alasanLain ?? "" } : null);
    setBuka(false);
  };
  const chipBtn = (aktif: boolean, kuning?: boolean) => ({
    minHeight: 40, padding: "6px 12px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
    border: `1.5px solid ${kuning ? "#f59e0b" : aktif ? WARNA.aksen : "#cbd5e1"}`,
    background: kuning ? "#fef3c7" : aktif ? "#eff6ff" : "#fff",
    color: kuning ? "#78350f" : aktif ? WARNA.aksenTeks : "#334155",
    whiteSpace: "normal" as const, overflowWrap: "anywhere" as const, textAlign: "left" as const, maxWidth: "100%",
  });
  const opsiBtn = (terpilih: boolean) => ({
    width: "100%", minHeight: 48, padding: "10px 14px", borderRadius: 12, textAlign: "left" as const, cursor: "pointer", fontFamily: "inherit",
    border: `1.5px solid ${terpilih ? WARNA.aksen : "#e2e8f0"}`, background: terpilih ? "#eff6ff" : "#fff",
    color: terpilih ? WARNA.aksenTeks : "#1e293b", fontSize: 14, fontWeight: 700, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10,
    overflowWrap: "anywhere" as const,
  });

  return (
    <span style={{ display: "block", whiteSpace: "normal", marginTop: 4 }}>
      <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <button type="button" disabled={disabled} onClick={() => { setGalat(""); setBuka(true); }} aria-haspopup="dialog"
          aria-label={`Merk yang dikeluarkan: ${(ganti ? pilihan!.merk : diminta) || "tanpa merk"}. Ketuk untuk memilih merk lain`}
          style={{ ...chipBtn(false, ganti), opacity: disabled ? 0.5 : 1 }}>
          {(ganti ? pilihan!.merk : diminta) || TEKS_MERK_KOSONG} <span aria-hidden="true">▾</span>
        </button>
        {ganti
          ? <span style={{ fontSize: 12, fontWeight: 700, color: "#92400e" }}>{diminta ? <>diganti dari <s>{diminta}</s></> : labelMerkGanti(null)}</span>
          : merkBelumDipilih(item) && <span title={JUDUL_MERK_BELUM_DIPILIH} style={{ fontSize: 12, fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "#fef3c7", color: "#92400e" }}>⚠ {LABEL_MERK_BELUM_DIPILIH}</span>}
      </span>
      {alasanWajib && (
        <span role="radiogroup" aria-label="Alasan penggantian merk" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
          {LABEL_ALASAN.map((t, i) => (
            <button key={i} type="button" role="radio" aria-checked={pilihan!.alasanJenis === String(i)} disabled={disabled}
              onClick={() => onUbah({ ...pilihan!, alasanJenis: String(i) as "0" | "1" })} style={chipBtn(pilihan!.alasanJenis === String(i))}>
              {pilihan!.alasanJenis === String(i) ? "✓ " : ""}{t}
            </button>
          ))}
          <button type="button" role="radio" aria-checked={pilihan!.alasanJenis === "lain"} disabled={disabled}
            onClick={() => onUbah({ ...pilihan!, alasanJenis: "lain" })} style={chipBtn(pilihan!.alasanJenis === "lain")}>
            {pilihan!.alasanJenis === "lain" ? "✓ " : ""}Lainnya
          </button>
        </span>
      )}
      {alasanWajib && pilihan!.alasanJenis === "lain" && (
        <input value={pilihan!.alasanLain} onChange={(e) => onUbah({ ...pilihan!, alasanLain: e.target.value })} maxLength={MAKS_ALASAN_MERK}
          placeholder="Tulis alasan penggantian merk" aria-label="Alasan lain penggantian merk" disabled={disabled}
          style={{ display: "block", width: "100%", marginTop: 6, padding: "9px 12px", borderRadius: 10, border: "1.5px solid #cbd5e1", fontSize: 16, color: "#0f172a", background: "#fff", fontFamily: "inherit", boxSizing: "border-box" }} />
      )}
      {alasanWajib && !alasan && (
        <span aria-live="polite" style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#b91c1c", marginTop: 4 }}>
          {pilihan!.alasanJenis === "lain" ? `Tulis alasan minimal ${MIN_ALASAN_MERK} huruf - ✓ aktif setelah itu.` : "Pilih alasan penggantian merk - ✓ aktif setelah itu."}
        </span>
      )}

      {buka && (
        <div role="dialog" aria-modal="true" aria-label="Pilih merk yang dikeluarkan" onClick={() => setBuka(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 10000, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", width: "100%", maxWidth: 480, maxHeight: "75vh", overflowY: "auto", borderRadius: "16px 16px 0 0",
              padding: "14px 16px calc(16px + env(safe-area-inset-bottom))", boxSizing: "border-box", colorScheme: "light" }}>
            <div style={{ fontWeight: 800, fontSize: 15, color: "#1e293b" }}>Merk yang dikeluarkan</div>
            <div style={{ fontSize: 12.5, color: "#5a6a89", margin: "2px 0 12px", overflowWrap: "anywhere" }}>{item.nama_komponen}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button type="button" autoFocus onClick={() => pilihMerk(null)} style={opsiBtn(!ganti)}>
                <span>{!ganti ? "✓ " : ""}{diminta || "Tanpa merk"}</span>
                <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#e0f2fe", color: "#075985", flexShrink: 0 }}>diminta</span>
              </button>
              {(opsi || []).map(o => (
                <button key={o.id} type="button" onClick={() => pilihMerk(o)} style={opsiBtn(pilihan?.masterId === o.id)}>
                  <span>{pilihan?.masterId === o.id ? "✓ " : ""}{o.merk}</span>
                </button>
              ))}
              {!opsi && !galat && <div role="status" style={{ fontSize: 13, color: "#5a6a89", padding: "6px 2px" }}>Memuat merk lain...</div>}
              {opsi && opsi.length === 0 && <div style={{ fontSize: 13, color: "#5a6a89", padding: "6px 2px" }}>Tidak ada merk lain untuk barang ini di master.</div>}
              {galat && <div role="alert" style={{ fontSize: 13, color: "#b45309", padding: "6px 2px" }}>{galat}</div>}
            </div>
            <button type="button" onClick={() => setBuka(false)}
              style={{ width: "100%", minHeight: 44, marginTop: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#f8fafc", color: "#475569", fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" }}>
              Tutup
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
