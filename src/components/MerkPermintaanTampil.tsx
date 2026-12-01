// TAMPILAN MERK ITEM PERMINTAAN (Gudang, 1 Des 2026): satu baris "Merk: ..." di bawah nama barang & qty. Aturan isi dari
// lib/merkPermintaan (satu sumber, salinan identik di vista-teknik). "-" redup bila kosong; penanda kuning hanya item
// LAMA yang merknya belum tentu pilihan operator. Teks panjang wrap (tidak terpotong).
import type { CSSProperties } from "react";
import {
  merkTampil, TEKS_MERK_KOSONG, merkBelumDipilih, LABEL_MERK_BELUM_DIPILIH, JUDUL_MERK_BELUM_DIPILIH,
} from "../lib/merkPermintaan";
import { WARNA } from "../lib/warnaTema";

export type ItemMerk = { merk?: string | null; merk_belum_dipilih?: boolean | null };

export function BarisMerk({ it, style }: { it: ItemMerk | null | undefined; style?: CSSProperties }) {
  const m = merkTampil(it?.merk);
  return (
    <span style={{ display: "block", fontSize: 11.5, fontWeight: 500, color: WARNA.redup, whiteSpace: "normal", overflowWrap: "anywhere", marginTop: 2, ...style }}>
      Merk: {m ? <b style={{ fontWeight: 800, color: WARNA.tinta }}>{m}</b> : <span>{TEKS_MERK_KOSONG}</span>}
      {merkBelumDipilih(it) && (
        <span title={JUDUL_MERK_BELUM_DIPILIH}
          style={{ display: "inline-block", marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "#fef3c7", color: "#92400e" }}>
          ⚠ {LABEL_MERK_BELUM_DIPILIH}
        </span>
      )}
    </span>
  );
}
