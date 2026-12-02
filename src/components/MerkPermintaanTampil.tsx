// TAMPILAN MERK ITEM PERMINTAAN (Gudang, 1 Des 2026): satu baris "Merk: ..." di bawah nama barang & qty. Aturan isi dari
// lib/merkPermintaan (satu sumber, salinan identik di vista-teknik). "-" redup bila kosong; penanda kuning hanya item
// LAMA yang merknya belum tentu pilihan operator. Teks panjang wrap (tidak terpotong).
// (3 Des 2026) merk diganti Gudang: merk diminta DICORET -> merk dikeluarkan tebal + tanda "Merk diganti Gudang" + alasan.
// `ringan` = baris kecil utk operator (hanya tampil bila merk diganti).
import type { CSSProperties } from "react";
import {
  merkTampil, TEKS_MERK_KOSONG, merkBelumDipilih, LABEL_MERK_BELUM_DIPILIH, JUDUL_MERK_BELUM_DIPILIH,
  merkDiganti, labelMerkGanti, alasanTampil, type ItemMerkGanti,
} from "../lib/merkPermintaan";
import { WARNA } from "../lib/warnaTema";

export type ItemMerk = ItemMerkGanti;

export function BarisMerk({ it, style, ringan }: { it: ItemMerk | null | undefined; style?: CSSProperties; ringan?: boolean }) {
  const m = merkTampil(it?.merk);
  const ganti = merkDiganti(it);
  const keluar = merkTampil(it?.merk_dikeluarkan);
  const alasan = alasanTampil(it?.alasan_revisi_merk);
  if (ringan) {
    if (!ganti) return null;
    return (
      <span style={{ display: "block", fontSize: 12, color: "#92400e", whiteSpace: "normal", overflowWrap: "anywhere", marginTop: 3, ...style }}>
        {m ? <>Merk dikeluarkan <b style={{ fontWeight: 800 }}>{keluar || TEKS_MERK_KOSONG}</b> (diminta <s>{m}</s>)</>
          : <>{labelMerkGanti(it?.merk)}: <b style={{ fontWeight: 800 }}>{keluar || TEKS_MERK_KOSONG}</b></>}{alasan ? ` - ${alasan}` : ""}
      </span>
    );
  }
  return (
    <span style={{ display: "block", fontSize: 11.5, fontWeight: 500, color: WARNA.redup, whiteSpace: "normal", overflowWrap: "anywhere", marginTop: 2, ...style }}>
      Merk: {ganti ? (<>
        {m && <><s style={{ color: WARNA.redup }}>{m}</s>{" → "}</>}<b style={{ fontWeight: 800, color: WARNA.tinta }}>{keluar || TEKS_MERK_KOSONG}</b>
        <span style={{ display: "inline-block", marginLeft: 6, fontSize: 12, fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "#ffedd5", color: "#9a3412" }}>{labelMerkGanti(it?.merk)}</span>
      </>) : m ? <b style={{ fontWeight: 800, color: WARNA.tinta }}>{m}</b> : <span>{TEKS_MERK_KOSONG}</span>}
      {!ganti && merkBelumDipilih(it) && (
        <span title={JUDUL_MERK_BELUM_DIPILIH}
          style={{ display: "inline-block", marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "#fef3c7", color: "#92400e" }}>
          ⚠ {LABEL_MERK_BELUM_DIPILIH}
        </span>
      )}
      {ganti && alasan && <span style={{ display: "block", fontSize: 12, color: "#9a3412", marginTop: 1 }}>Alasan: {alasan}{it?.merk_diganti_oleh ? ` (${it.merk_diganti_oleh})` : ""}</span>}
    </span>
  );
}
