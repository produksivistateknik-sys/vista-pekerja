// CHIP MERK DI BARIS PERMINTAAN GUDANG (2 Des 2026) - merk yang dikeluarkan dipilih di BARIS barang SEBELUM ✓ (dulu di modal
// sesudahnya). Ketuk chip "X ▾" -> modal pilihan di tengah layar (tidak terpotong di 360px): merk diminta (tanda "diminta") + merk lain
// barang bernama sama & kategori sama dari komponen_master (dimuat saat diketuk, disimpan per barang). Pilihan tampil sbg modal di tengah layar. Diganti -> chip kuning
// "diganti dari X" + chip alasan wajib (✓ nonaktif sampai dipilih). Permintaan TANPA merk -> boleh pilih tanpa alasan (alasan otomatis
// ALASAN_TANPA_MERK, tampil "Merk dipilih Gudang"). Server memeriksa ulang semua aturan (RPC proses_pemenuhan_permintaan 7 argumen).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WARNA } from "../lib/warnaTema";
import {
  merkTampil, labelMerkGanti, MIN_ALASAN_MERK, MAKS_ALASAN_MERK, TEKS_MERK_KOSONG,
  merkBelumDipilih, LABEL_MERK_BELUM_DIPILIH, JUDUL_MERK_BELUM_DIPILIH,
} from "../lib/merkPermintaan";
import { alasanPilihan, muatOpsiMerk, type PilihanMerk, type ItemChipMerk, type OpsiMerk } from "../lib/pilihanMerkGudang";

const LABEL_ALASAN = ["Stok merk diminta kosong", "Pengganti setara"];

export function ChipMerkGudang({ item, pilihan, onUbah, disabled }: {
  item: ItemChipMerk; pilihan: PilihanMerk | null | undefined; onUbah: (p: PilihanMerk | null) => void; disabled?: boolean;
}) {
  const [buka, setBuka] = useState(false);
  const [opsi, setOpsi] = useState<OpsiMerk[] | null>(null);
  const [galat, setGalat] = useState("");
  const chipRef = useRef<HTMLButtonElement | null>(null);
  const lembarRef = useRef<HTMLDivElement | null>(null);
  const tutupLembar = () => { setBuka(false); setTimeout(() => chipRef.current?.focus(), 0); }; // fokus kembali ke chip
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
  useEffect(() => { // Esc menutup; Tab berputar di dalam lembar (aria-modal)
    if (!buka) return;
    const tombol = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); tutupLembar(); return; }
      if (e.key !== "Tab" || !lembarRef.current) return;
      const f = Array.from(lembarRef.current.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled])"));
      if (f.length === 0) return;
      const pertama = f[0], akhir = f[f.length - 1], aktif = document.activeElement;
      if (e.shiftKey && (aktif === pertama || !lembarRef.current.contains(aktif))) { e.preventDefault(); akhir.focus(); }
      else if (!e.shiftKey && (aktif === akhir || !lembarRef.current.contains(aktif))) { e.preventDefault(); pertama.focus(); }
    };
    window.addEventListener("keydown", tombol);
    return () => window.removeEventListener("keydown", tombol);
  }, [buka]);

  const pilihMerk = (o: OpsiMerk | null) => {
    onUbah(o ? { masterId: o.id, merk: o.merk, alasanJenis: pilihan?.alasanJenis ?? "", alasanLain: pilihan?.alasanLain ?? "" } : null);
    tutupLembar();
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
        <button ref={chipRef} type="button" disabled={disabled} onClick={() => { setGalat(""); setBuka(true); }} aria-haspopup="dialog" aria-expanded={buka}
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
          style={{ display: "block", width: "100%", minHeight: 40, marginTop: 6, padding: "9px 12px", borderRadius: 10, border: "1.5px solid #cbd5e1", fontSize: 16, color: "#0f172a", background: "#fff", fontFamily: "inherit", boxSizing: "border-box" }} />
      )}
      {alasanWajib && !alasan && (
        <span aria-live="polite" style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#b91c1c", marginTop: 4 }}>
          {pilihan!.alasanJenis === "lain" ? `Tulis alasan minimal ${MIN_ALASAN_MERK} huruf - ✓ aktif setelah itu.` : "Pilih alasan penggantian merk - ✓ aktif setelah itu."}
        </span>
      )}

      {buka && createPortal( // portal ke body: tidak terpengaruh overflow/transform leluhur baris
        // (2 Des 2026) modal di TENGAH layar (dulu menempel di bawah & tertutup bar navigasi): lebar 90% maks 420px, tinggi maks 80%;
        // hanya daftar merk yang bergulir - judul & Tutup selalu terlihat. Gaya = modal lain aplikasi (QtyEditModal / Alasan Reject).
        // z-index di atas spanduk (10000/10001) & bar navigasi. Tanpa kelas CSS ber-kata "modal"/"card" (jebakan mode gelap).
        <div role="dialog" aria-modal="true" aria-label="Pilih merk yang dikeluarkan" onClick={tutupLembar}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 10050, display: "flex", alignItems: "center", justifyContent: "center",
            padding: "16px 16px calc(16px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
          <div ref={lembarRef} onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", width: "100%", maxWidth: "min(90vw, 420px)", maxHeight: "min(80vh, 80dvh)", borderRadius: 16,
              display: "flex", flexDirection: "column", overflow: "hidden", boxSizing: "border-box", colorScheme: "light", boxShadow: "0 12px 32px rgba(15,23,42,0.25)" }}>
            <div style={{ padding: "16px 18px 10px", flexShrink: 0, borderBottom: "1px solid #eef2f7" }}>
              <div style={{ fontWeight: 800, fontSize: 15, color: "#1e293b" }}>Merk yang dikeluarkan</div>
              <div style={{ fontSize: 12.5, color: "#5a6a89", marginTop: 2, overflowWrap: "anywhere" }}>{item.nama_komponen}</div>
            </div>
            <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", padding: "12px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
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
            <div style={{ padding: "10px 18px 16px", flexShrink: 0, borderTop: "1px solid #eef2f7" }}>
              <button type="button" onClick={tutupLembar}
                style={{ width: "100%", minHeight: 44, borderRadius: 10, border: "1px solid #e2e8f0", background: "#f8fafc", color: "#475569", fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" }}>
                Tutup
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}
