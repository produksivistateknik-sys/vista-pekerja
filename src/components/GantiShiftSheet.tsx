// GANTI SHIFT DARI CHIP BERANDA (1 Des 2026, keputusan user): pilih Shift 1 / Shift 2 -> konfirmasi singkat -> simpan.
// Boleh kapan saja; bila ada timer berjalan, konfirmasi menyebut jumlahnya (timer itu tetap tercatat shift lama).
// Penyimpanan lewat simpanSesiShift (jalur sama dgn layar setup & "Ganti Shift" Tugas Saya - Tugas Saya, chip, dan banner
// ikut berubah seketika lewat EVENT_SESI_SHIFT). Jejak: catatGantiShift (activity_log "GANTI SHIFT"). Shift tetap per HP.
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { WARNA } from "../lib/warnaTema";
import {
  tetapkanShift, tanggalSesiKerja, labelHariKerja, hitungTimerBerjalan,
} from "../lib/timerShift";

const DAFTAR_SHIFT = ["1", "2"] as const;

// wajibPilih = hari kerja baru dimulai (chip "Pilih shift"): shift yang sama pun boleh dikonfirmasi untuk hari ini.
export function GantiShiftSheet({ user, wsKey, shiftKini, wajibPilih = false, onTutup }: {
  user: { id?: number | string | null; nama?: string; name?: string } | null; wsKey: string; shiftKini: string; wajibPilih?: boolean; onTutup: () => void;
}) {
  const samaDanTidakPerlu = (s: string) => s === shiftKini && !wajibPilih;
  const [pilih, setPilih] = useState<string>(shiftKini);
  const [langkah, setLangkah] = useState<"pilih" | "konfirmasi">("pilih");
  const [timerBerjalan, setTimerBerjalan] = useState<number | null | "memuat">("memuat");
  const [menyimpan, setMenyimpan] = useState(false);
  const hariKerja = tanggalSesiKerja();

  useEffect(() => {
    let batal = false;
    hitungTimerBerjalan(supabase, user?.id).then(n => { if (!batal) setTimerBerjalan(n); });
    return () => { batal = true; };
  }, [user?.id]);

  // Simpan langsung di HP lalu tutup; jejak activity_log dicatat di latar oleh tetapkanShift (sinyal buruk tidak menahan
  // layar). Penjaga ref: ketuk ganda tidak mencatat dua kali.
  const sudahRef = useRef(false);
  const simpan = () => {
    if (sudahRef.current) return;
    sudahRef.current = true;
    setMenyimpan(true);
    tetapkanShift(supabase, { wsKey, shift: pilih, jalur: "chip Beranda", user });
    onTutup();
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !sudahRef.current) onTutup(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onTutup]);

  const tombol = (aktif: boolean) => ({
    flex: 1, minHeight: 52, borderRadius: 12, border: `2px solid ${aktif ? WARNA.aksen : "#e2e8f0"}`,
    background: aktif ? WARNA.aksen + "18" : "#f8fafc", color: aktif ? WARNA.aksenTeks : "#475569",
    cursor: "pointer", fontWeight: 800, fontSize: 16, fontFamily: "inherit",
  });

  return (
    <div onClick={() => { if (!menyimpan) onTutup(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 9999, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label="Ganti shift" onClick={e => e.stopPropagation()}
        style={{ background: "#fff", width: "100%", maxWidth: 440, borderRadius: "18px 18px 0 0", padding: "18px 16px calc(18px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
        {langkah === "pilih" ? (
          <>
            <div style={{ fontWeight: 800, fontSize: 15, color: WARNA.tinta }}>Ganti shift</div>
            <div style={{ fontSize: 12, color: WARNA.redup, margin: "2px 0 14px" }}>
              {wajibPilih ? `Hari kerja baru ${labelHariKerja(hariKerja)} - pilih shift hari ini` : `Sekarang: Shift ${shiftKini} · Hari kerja ${labelHariKerja(hariKerja)}`}
            </div>
            <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
              {DAFTAR_SHIFT.map(s => (
                <button key={s} type="button" onClick={() => setPilih(s)} style={tombol(pilih === s)} aria-pressed={pilih === s}>Shift {s}</button>
              ))}
            </div>
            {samaDanTidakPerlu(pilih) && <div style={{ fontSize: 12, color: WARNA.redup, margin: "-6px 0 10px" }}>Pilih shift lain untuk mengganti.</div>}
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={onTutup}
                style={{ flex: 1, minHeight: 44, borderRadius: 10, border: "1.5px solid #cbd5e1", background: "#fff", color: "#475569", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>Batal</button>
              <button type="button" disabled={samaDanTidakPerlu(pilih)} onClick={() => setLangkah("konfirmasi")}
                style={{ flex: 1, minHeight: 44, borderRadius: 10, border: "none", background: samaDanTidakPerlu(pilih) ? "#cbd5e1" : WARNA.aksen, color: "#fff", fontWeight: 700, fontSize: 14, cursor: samaDanTidakPerlu(pilih) ? "not-allowed" : "pointer", fontFamily: "inherit" }}>Lanjut</button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontWeight: 800, fontSize: 15, color: WARNA.tinta }}>Ganti ke Shift {pilih}?</div>
            <div style={{ fontSize: 13, color: "#334155", lineHeight: 1.5, margin: "8px 0 14px" }}>
              {wajibPilih ? <>Shift hari ini: <b>Shift {pilih}</b></> : <>Dari Shift {shiftKini} ke <b>Shift {pilih}</b></>} · hari kerja {labelHariKerja(hariKerja)}.
              {timerBerjalan === "memuat" && <div style={{ color: WARNA.redup, marginTop: 6 }}>Memeriksa timer yang berjalan...</div>}
              {typeof timerBerjalan === "number" && timerBerjalan > 0 && (
                <div style={{ background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", borderRadius: 9, padding: "8px 10px", marginTop: 8, fontSize: 12.5 }}>
                  ⚠ {timerBerjalan} timer Anda masih berjalan dan tetap tercatat <b>Shift {shiftKini}</b>. Timer dan Simpan Progress berikutnya tercatat Shift {pilih}.
                </div>
              )}
              {timerBerjalan === null && (
                <div style={{ color: WARNA.redup, marginTop: 6, fontSize: 12.5 }}>Timer berjalan tidak bisa diperiksa (sinyal?). Timer yang sudah berjalan tetap tercatat shift lama.</div>
              )}
              {typeof timerBerjalan === "number" && timerBerjalan === 0 && (
                <div style={{ color: WARNA.redup, marginTop: 6, fontSize: 12.5 }}>Timer dan Simpan Progress berikutnya tercatat Shift {pilih}.</div>
              )}
              <div style={{ color: WARNA.redup, marginTop: 6, fontSize: 12 }}>Hanya berlaku di HP ini.</div>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" disabled={menyimpan} onClick={() => setLangkah("pilih")}
                style={{ flex: 1, minHeight: 44, borderRadius: 10, border: "1.5px solid #cbd5e1", background: "#fff", color: "#475569", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>Kembali</button>
              <button type="button" autoFocus disabled={menyimpan || timerBerjalan === "memuat"} onClick={simpan}
                style={{ flex: 1, minHeight: 44, borderRadius: 10, border: "none", background: WARNA.aksen, color: "#fff", fontWeight: 700, fontSize: 14, cursor: menyimpan ? "wait" : "pointer", fontFamily: "inherit", opacity: menyimpan || timerBerjalan === "memuat" ? 0.6 : 1 }}>
                {menyimpan ? "Menyimpan..." : `Ya, ganti ke Shift ${pilih}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
