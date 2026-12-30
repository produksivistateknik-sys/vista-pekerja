// KARTU KOMPONEN BERTANDA "TIDAK DIPERLUKAN" YANG MASIH PUNYA TIMER BERJALAN (Rilis B1, 30 Des 2026, flag
// VITE_FITUR_TIDAK_DIPERLUKAN). Admin menandai komponen ini tidak diperlukan, tetapi timer-nya masih berjalan (dimulai
// sebelum tanda termuat di HP / setelah snapshot penutupan server). Kartu tetap tampil supaya timer bisa dihentikan:
// HANYA tombol Selesai - tidak ada Mulai, tidak ada Simpan/input progres. Pola sama dgn pengecualian rowHasActiveTimer.
import { memo } from "react";
import { LABEL_KARTU_BERTANDA } from "../lib/tandaOperator";
import { WARNA } from "../lib/warnaTema";
// (B1.2) warna dari token tema bila ada (tombol Selesai = WARNA.bahaya, latar kartu = WARNA.latar). Label oranye = warna
// status "tidak diperlukan" (tidak ada tokennya di warnaTema; warna status punya sumber sendiri). Glyph ⏹ sama dgn tombol Selesai lain.

type Props = { namaKomponen: string; kode: string; namaPanel: string; proses: string; sibuk: boolean; onSelesai: () => void; baris?: boolean };

const gayaLabel = { fontSize: 12, fontWeight: 800, color: "#9a3412", background: "#fff7ed", border: "1px solid #fdba74", borderRadius: 8, padding: "6px 10px" } as const;
const gayaTombol = (sibuk: boolean) => ({ minHeight: 44, minWidth: 120, padding: "10px 14px", borderRadius: 10, border: "none", fontSize: 13, fontWeight: 700,
  background: sibuk ? "#94a3b8" : WARNA.bahaya, color: "#fff", cursor: sibuk ? "not-allowed" : "pointer" }) as const;

export const KartuTidakDiperlukan = memo(function KartuTidakDiperlukan({ namaKomponen, kode, namaPanel, proses, sibuk, onSelesai, baris }: Props) {
  const tombol = (
    <button type="button" disabled={sibuk} onClick={onSelesai} style={gayaTombol(sibuk)}
      aria-label={`Selesai - hentikan timer ${proses} ${kode} panel ${namaPanel}`}>
      {sibuk ? "..." : "⏹ Selesai"}
    </button>
  );
  if (baris) return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <span style={gayaLabel}>{LABEL_KARTU_BERTANDA}</span>
      <span style={{ fontSize: 12, color: "#334155" }}>{[namaPanel, kode, namaKomponen !== kode ? namaKomponen : null].filter(Boolean).join(" · ")}</span>
      {tombol}
    </div>
  );
  return (
    <div data-kartu-bertanda="1" style={{ background: WARNA.latar, border: "1.5px dashed #64748b", borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 800, color: "#1e293b" }}>{namaPanel}</div>
        <div style={{ fontSize: 12, color: "#475569" }}>{proses} · {kode}{namaKomponen !== kode ? ` · ${namaKomponen}` : ""}</div>
      </div>
      <div style={gayaLabel}>{LABEL_KARTU_BERTANDA}</div>
      {tombol}
    </div>
  );
});
