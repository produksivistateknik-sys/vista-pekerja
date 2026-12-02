// KALIMAT BERFOTO - ENTRI HARI PROYEK LUAR di HP operator (2 Des 2026, Tahap 3, keputusan user). Menggantikan kotak catatan
// satu teks (CatatanProyekLuarOtomatis) utk entri milik operator selama proyek Berlangsung.
//  - Tiap kalimat: nomor + teks, foto miliknya (× hapus), tombol + Foto (kamera/galeri, maks 20 per unggahan), Ubah, Hapus.
//  - Hapus kalimat berfoto: Pindahkan foto ke "Foto lainnya" [bawaan] / Hapus semua / Batal.
//  - (diganti 2 Des: form "Pekerjaan baru" satu langkah dgn foto wajib - lihat di bawah)
//  - Tulisan langsung tersimpan di HP (lib/drafKalimatProyekLuar): kotak ketik, kiriman tertunda (teks beku, kunci tetap - tidak
//    dobel), ubah dgn cek bentrok. Ditolak server -> tulisan TIDAK dibuang: tampil di "Tulisan belum tersimpan" (Coba lagi /
//    Salin ke kotak / Buang). Kalimat yang sedang diubah lalu dihapus orang lain -> kotak ubah tetap tampil (Buang / Jadikan baru).
//  - Foto tertunda (antrean offline) membawa kalimat_id-nya; foto lama / antrean aplikasi lama tanpa kalimat_id = "Foto lainnya".
//  - Bukan pemilik / proyek Selesai: hanya baca (kalimat + foto) + tulisan milik sendiri yang belum tersimpan (bisa dibuang).
// (2 Des 2026, Tahap 5) PINDAHKAN FOTO: mode pilih banyak (ketuk foto = pilih), tujuan kalimat mana pun di entri ini atau
//  "Foto lainnya" -> RPC pindahkan_foto_proyek_luar (pemilik entri, proyek Berlangsung; kalimat tujuan dihapus orang lain -> PT409).
// (2 Des 2026, PEKERJAAN SATU LANGKAH - permintaan user) form "Pekerjaan baru" = teks + "Dokumentasi (wajib minimal 1 foto)" +
//  "Tambahkan pekerjaan": pekerjaan & fotonya disimpan BERSAMAAN (lib/pekerjaanFotoPL -> RPC tambah_pekerjaan_proyek_luar). Foto yang
//  dipilih tersimpan di HP (antrean foto, ditahan) sampai ditambahkan; banyak baris = isi SATU pekerjaan. Pekerjaan tanpa foto tidak
//  pernah dibuat. Foto terakhir sebuah pekerjaan tidak bisa dihapus / dipindah (server juga menolak). "Foto lainnya" hanya utk foto
//  lama tanpa pekerjaan (tanpa tombol unggah). Draf "tambah" teks saja dari versi sebelumnya dipindah ke kotak form.
// Aturan kalimat & kelompok foto: lib/proyekLuarKalimat (IDENTIK dgn vista-teknik).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { WARNA } from "../lib/warnaTema";
import { supabase } from "../lib/supabase";
import { alertGagalSimpan } from "../lib/koneksi";
import { isVideoFoto } from "../lib/mediaThumb";
import { ThumbMedia } from "./ui/ThumbMedia";
import { MediaPickerSheet } from "./ui/MediaPickerSheet";
import { kelompokFotoPL, teksKalimatTampil, galatPL, type KalimatPL, type FotoKalimatPL } from "../lib/proyekLuarKalimat";
import { drafKalimatMilik, simpanDrafKalimat, hapusDrafKalimat, kirimDrafKalimat, kirimanTambah, drafUbahEntri, bersihkanKirimanTersimpan,
  kunciKetik, kunciUbah, EVENT_DRAF_KALIMAT_PL, type DrafUbahKalimat } from "../lib/drafKalimatProyekLuar";
import { drafFotoPL, pekerjaanTertundaPL, simpanDrafFotoPL, hapusDrafFotoPL, buangDrafFotoPL, tambahkanPekerjaanPL, MAKS_FOTO_PEKERJAAN_BARU } from "../lib/pekerjaanFotoPL";
import { dengarJumlahAntreanFoto } from "../lib/antreanFoto";

export const EVENT_SIMPAN_KALIMAT_PL = "simpan-kalimat-pl"; // tombol Simpan proyek -> form pekerjaan baru & kotak ubah dikirim; detail {proyekId, ada}
export const MAKS_FOTO_PER_KALIMAT = 20;
const EVENT_PINDAH_PL = "pindah-foto-pl-mulai"; // hanya satu entri dalam mode pindah foto

type Props = {
  p: any; e: any; kalimat: KalimatPL[]; user: any; bisaUbah: boolean
  onBerubah: () => void
  onLihatFoto: (fotos: FotoKalimatPL[], idx: number, label: string) => void
  onUnggah: (kalimatId: number | null, files: File[]) => void
  onHapusFoto: (f: FotoKalimatPL) => void
  mengunggah: number | null | undefined   // kalimatId yg sedang diunggah (null = foto lainnya), undefined = tidak ada
  progres: string
  gagal: { kalimatId: number | null; n: number } | null
  onUlangi: () => void
};
// diserahkan = sudah ditekan Simpan (draf menunggu kirim) -> boleh ditutup saat pengiriman latar menghapus drafnya
type Edit = { id: number; teks: string; dasar: string; bentrok?: boolean; server?: string | null; ditolak?: string | null; diserahkan?: boolean; gagalMuat?: boolean };

const tombolAksi = (warna: string, latar = "#fff", garis = "#e2e8f0", mati = false) => ({
  flex: "1 1 0", minWidth: 0, minHeight: 44, whiteSpace: "nowrap" as const, padding: "8px 6px", borderRadius: 10, border: `1.5px solid ${garis}`, background: latar, color: warna,
  fontSize: 12.5, fontWeight: 700, cursor: mati ? "default" : "pointer", fontFamily: "inherit", opacity: mati ? .55 : 1,
  display: "flex", alignItems: "center", justifyContent: "center", gap: 4 });
const tglLokal = (t: string) => { const d = new Date(`${t}T00:00:00`); return isNaN(d.getTime()) ? t : d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }); };
const tombolBungkus = (...a: Parameters<typeof tombolAksi>) => ({ ...tombolAksi(...a), whiteSpace: "normal" as const, lineHeight: 1.2, textAlign: "center" as const });
const PESAN_FOTO_TERAKHIR = "Dokumentasi terakhir sebuah pekerjaan tidak bisa dihapus. Tambahkan dokumentasi lain dulu, atau hapus pekerjaannya.";
type DrafFotoTampil = { id: string; src: string; video: boolean };
const KOTAK_TEKS = { width: "100%", boxSizing: "border-box" as const, padding: 10, borderRadius: 10, fontSize: 16, lineHeight: 1.45, fontFamily: "inherit",
  resize: "vertical" as const, background: "#fff", color: "#1e293b" };

export function KalimatProyekLuarEntri({ p, e, kalimat, user, bisaUbah, onBerubah, onLihatFoto, onUnggah, onHapusFoto, mengunggah, progres, gagal, onUlangi }: Props) {
  const entriId = Number(e.id);
  const pid = Number(user?.id);
  const oleh = String(user?.nama || user?.name || "Operator");
  const kK = kunciKetik(entriId);
  const [teksBaru, setTeksBaru] = useState<string>(() => (bisaUbah ? drafKalimatMilik(kK, pid)?.teks || "" : ""));
  const [edit, setEdit] = useState<Edit | null>(() => {
    const d = bisaUbah ? drafUbahEntri(pid, entriId)[0]?.[1] : undefined;
    return d ? { id: d.kalimatId, teks: d.teks, dasar: d.dasar, bentrok: d.bentrok, ditolak: d.ditolak } : null;
  });
  const [, setTik] = useState(0);              // render ulang saat draf HP berubah (kiriman tertunda / ditolak)
  const [drafFoto, setDrafFoto] = useState<DrafFotoTampil[]>([]);                       // foto form "Pekerjaan baru" (tersimpan di HP)
  const [tertunda, setTertunda] = useState<{ kunci: string; teks: string; n: number; alasan?: string }[]>([]);
  const [menyiapkan, setMenyiapkan] = useState("");                                   // "2/5" saat foto dikompres & disimpan
  const [progresTambah, setProgresTambah] = useState("");
  const [proses, setProses] = useState(false);
  const [hapus, setHapus] = useState<{ k: KalimatPL; nFoto: number } | null>(null);
  const [pindahState, setPindah] = useState<{ pilih: Set<string>; tujuan: string } | null>(null); // mode pindah foto
  const pindah = bisaUbah ? pindahState : null;   // proyek jadi Selesai / bukan pemilik -> mode otomatis mati
  const prosesRef = useRef(false);
  const onBerubahRef = useRef(onBerubah); useEffect(() => { onBerubahRef.current = onBerubah; });
  const editRef = useRef(edit); useEffect(() => { editRef.current = edit; });
  const { perKalimat, lainnya } = kelompokFotoPL(e.foto, kalimat);
  const label = `${p.nama_lokasi} ${e.tanggal}`;
  const kunciServer = new Set(kalimat.map((k: any) => String(k.kunci_klien || "")).filter(Boolean));
  const kiriman = kirimanTambah(pid, entriId).filter(([, d]) => !kunciServer.has(d.kunci));
  const jmlTersimpan = kirimanTambah(pid, entriId).length - kiriman.length;
  useEffect(() => { if (jmlTersimpan > 0) bersihkanKirimanTersimpan(entriId, kunciServer, pid); });
  const sisaLain = bisaUbah ? [] : [...drafUbahEntri(pid, entriId), ...(drafKalimatMilik(kK, pid)?.teks?.trim() ? [[kK, drafKalimatMilik(kK, pid)!] as [string, any]] : [])];
  const urlCache = useRef(new Map<string, string>());   // id draf -> object URL (dibuat sekali per foto, dilepas saat hilang / unmount)
  const nomorMuat = useRef(0);
  const terpasang = useRef(true);
  const teksBaruRef = useRef(teksBaru); useEffect(() => { teksBaruRef.current = teksBaru; });
  const muatFotoForm = async () => {
    const nomor = ++nomorMuat.current;
    const [items, td] = await Promise.all([drafFotoPL(entriId, pid), pekerjaanTertundaPL(entriId, pid)]);
    if (!terpasang.current || nomor !== nomorMuat.current) return;   // muat terakhir yang menang; tidak membuat URL sesudah unmount
    const ada = new Set(items.map((i) => i.id));
    for (const [id, u] of urlCache.current) if (!ada.has(id)) { URL.revokeObjectURL(u); urlCache.current.delete(id); }
    const baru = items.map((i) => {
      const video = String(i.foto?.mime || "").startsWith("video/");
      let src = urlCache.current.get(i.id) || "";
      if (!src && (!video || i.thumbBlob)) { src = URL.createObjectURL(i.thumbBlob || i.blob); urlCache.current.set(i.id, src); }
      return { id: i.id, src, video };
    });
    setDrafFoto(baru); setTertunda(td);
    // aplikasi tertutup tepat sesudah foto dilepas tapi sebelum kotak dikosongkan -> teks yang sama sudah jadi kiriman: kosongkan kotak
    const kini = teksBaruRef.current.trim();
    if (kini && td.some((t) => t.teks.trim() === kini) && !prosesRef.current) { hapusDrafKalimat(kK); setTeksBaru(""); }
  };
  const muatFotoFormRef = useRef(muatFotoForm); useEffect(() => { muatFotoFormRef.current = muatFotoForm; });
  useEffect(() => {   // muat sekali + tiap jumlah antrean foto berubah (terkirim / diantrekan)
    terpasang.current = true;
    const cache = urlCache.current;
    const lepas = dengarJumlahAntreanFoto(() => { muatFotoFormRef.current(); });
    return () => { terpasang.current = false; lepas(); cache.forEach((u) => URL.revokeObjectURL(u)); cache.clear(); };
  }, [entriId, pid]);
  const buangSemuaDraf = async () => {
    if (!confirm(`Buang ${drafFoto.length} foto dokumentasi yang belum ditambahkan dari HP ini?`)) return;
    await buangDrafFotoPL((id) => id === entriId, pid); await muatFotoForm();
  };
  // draf "tambah" teks saja dari versi sebelumnya (belum ada di server) -> dipindah ke kotak form, tidak dikirim tanpa foto
  const pindahLegacy = kiriman.length > 0 && bisaUbah;
  useEffect(() => {
    if (!pindahLegacy) return;
    const tambahan = kiriman.map(([, d]) => d.teks.trim()).filter(Boolean);
    kiriman.forEach(([k]) => hapusDrafKalimat(k));
    const v = [drafKalimatMilik(kK, pid)?.teks?.trim() || "", ...tambahan].filter(Boolean).join("\n");
    if (v) simpanDrafKalimat(kK, { jenis: "ketik", entriId, teks: v, pekerjaId: pid, oleh });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sekali: draf lama di localStorage dipindah ke kotak form
    setTeksBaru(v);
  }, [pindahLegacy]); // eslint-disable-line react-hooks/exhaustive-deps
  const mulai = () => { prosesRef.current = true; setProses(true); };
  const akhir = () => { prosesRef.current = false; setProses(false); };

  // ── tambah kalimat ──
  const ubahTeksBaru = (v: string) => {
    setTeksBaru(v);
    if (v.trim()) simpanDrafKalimat(kK, { jenis: "ketik", entriId, teks: v, pekerjaId: pid, oleh }); else hapusDrafKalimat(kK);
  };
  // ── form pekerjaan baru (teks + foto wajib) ──
  const pilihFotoForm = async (files: File[]) => {
    if (!files.length) return;
    if (drafFoto.length + files.length > MAKS_FOTO_PEKERJAAN_BARU) { alert(`Maksimal ${MAKS_FOTO_PEKERJAAN_BARU} foto per pekerjaan baru (sekarang ${drafFoto.length}, dipilih ${files.length}). Pilih sebagian dulu - sisanya bisa ditambah lewat "+ Foto" sesudah pekerjaan ditambahkan.`); return; }
    const gagalSiap: string[] = [];
    for (let i = 0; i < files.length; i++) {
      setMenyiapkan(`${i + 1}/${files.length}`);
      const r = await simpanDrafFotoPL({ proyekId: Number(p.id), entriId, pekerjaId: pid, oleh }, files[i]);
      if (!r.ok) gagalSiap.push(`${files[i].name}: ${r.pesan}`);
    }
    setMenyiapkan("");
    await muatFotoForm();
    if (gagalSiap.length) alert(`${gagalSiap.length} foto belum bisa dipakai:\n${gagalSiap.map((g) => "• " + g).join("\n")}`);
  };
  const hapusFotoForm = async (id: string) => { if (await hapusDrafFotoPL(id)) await muatFotoForm(); else alert("Foto belum terhapus dari HP - coba lagi."); };
  const tambahkan = async (): Promise<boolean> => {
    if (prosesRef.current) return false;
    const teks = teksBaru.trim();
    if (!teks) { alert("Tulis pekerjaannya dulu."); return false; }
    if (menyiapkan) { alert("Tunggu foto selesai disiapkan."); return false; }
    if (!drafFoto.length) { alert("Tambahkan minimal 1 foto dokumentasi."); return false; }
    mulai(); setProgresTambah("");
    const r = await tambahkanPekerjaanPL({ entriId, pekerjaId: pid, oleh, teks, ids: drafFoto.map((d) => d.id),
      onDitetapkan: () => { hapusDrafKalimat(kK); setTeksBaru(""); },             // teks & foto sudah aman di antrean HP
      onProgres: (n, t) => setProgresTambah(`${n}/${t}`) });
    akhir(); setProgresTambah("");
    await muatFotoForm();
    if (r.status === "ok") { onBerubah(); return true; }
    if (r.status === "antre") { alert("Sinyal putus - pekerjaan & fotonya disimpan di HP dan dikirim otomatis saat sinyal kembali."); return true; }
    if (r.status === "ditolak") {
      const kini = teksBaruRef.current.trim();   // ketikan terbaru (bisa kosong krn dikosongkan sesudah foto dilepas)
      const v = kini && kini !== r.teks.trim() ? `${r.teks}\n${kini}` : r.teks;
      setTeksBaru(v); if (v) simpanDrafKalimat(kK, { jenis: "ketik", entriId, teks: v, pekerjaId: pid, oleh });
      alertGagalSimpan(galatPL(r.error), `Tambah pekerjaan Proyek Luar entri ${entriId}`, { aksi: "tambah pekerjaan proyek luar",
        catatanServer: "Pekerjaan belum tersimpan. Tulisan & foto tetap di form.", catatanKoneksi: "Pekerjaan BELUM tersimpan - tulisan & foto tetap di form." });
    }
    return false;
  };
  const tambahkanRef = useRef(tambahkan); useEffect(() => { tambahkanRef.current = tambahkan; });
  const adaIsiFormRef = useRef(false); useEffect(() => { adaIsiFormRef.current = !!teksBaru.trim() || drafFoto.length > 0; });

  // ── ubah kalimat ──
  const tulisDrafUbah = (ed: Edit, menunggu: boolean) => simpanDrafKalimat(kunciUbah(ed.id), { jenis: "ubah", kalimatId: ed.id, entriId, teks: ed.teks, dasar: ed.dasar,
    menunggu, bentrok: !!ed.bentrok, ditolak: ed.ditolak ?? null, pekerjaId: pid, oleh });
  const PENUH = "Memori HP penuh - perubahan belum bisa disimpan di HP. Tulisan tetap di kotak; kosongkan memori HP lalu coba lagi.";
  const mulaiUbah = (k: KalimatPL) => { const ed = { id: k.id, teks: k.teks, dasar: k.teks }; setEdit(ed); tulisDrafUbah(ed, false); };
  const ubahTeksEdit = (v: string) => { if (!edit) return; const ed = { ...edit, teks: v, ditolak: null }; setEdit(ed); tulisDrafUbah(ed, false); };
  const batalUbah = () => { if (edit) hapusDrafKalimat(kunciUbah(edit.id)); setEdit(null); };
  const muatVersiServer = async (id: number) => {
    const { data, error } = await supabase.from("proyek_luar_kalimat" as any).select("teks,dihapus_pada").eq("id", id).range(0, 0);
    if (error) { alertGagalSimpan(error, "Muat pekerjaan terbaru", { aksi: "muat pekerjaan proyek luar" }); return undefined; }
    const k: any = (data as any[])?.[0];
    return k && !k.dihapus_pada ? String(k.teks) : null;
  };
  const simpanUbah = async (dasarBaru?: string) => {
    const ed0 = editRef.current;
    if (!ed0 || prosesRef.current) return;
    const teks = ed0.teks.replace(/[\r\n]+/g, " ").trim();
    if (!teks) { alert("Pekerjaan kosong - pakai Hapus untuk menghapus pekerjaan."); return; }
    const ed: Edit = { id: ed0.id, teks, dasar: dasarBaru ?? ed0.dasar, bentrok: false, ditolak: null, diserahkan: true };
    if (!tulisDrafUbah(ed, true)) { alert(PENUH); return; }
    setEdit(ed);
    mulai();
    const r = await kirimDrafKalimat(kunciUbah(ed.id), pid);
    akhir();
    if (r?.status === "ok") { setEdit(null); onBerubah(); }
    else if (!r) alert(PENUH);
    else if (r.status === "koneksi") alert("Sinyal putus - pekerjaan disimpan di HP dan dikirim otomatis saat sinyal kembali.");
    else if (r.status === "bentrok") { const sv = await muatVersiServer(ed.id); setEdit({ ...ed, diserahkan: false, bentrok: true, server: sv, gagalMuat: sv === undefined }); }
    else {
      const d = drafKalimatMilik(kunciUbah(ed.id), pid) as DrafUbahKalimat | null;
      setEdit({ ...ed, diserahkan: false, ditolak: d?.ditolak || "ditolak server" });
      alertGagalSimpan(galatPL(r.error), `Ubah pekerjaan Proyek Luar ${ed.id}`, { aksi: "ubah pekerjaan proyek luar", catatanServer: "Pekerjaan belum berubah, tulisan Anda tetap di kotak ubah." });
    }
  };
  const simpanUbahRef = useRef(simpanUbah); useEffect(() => { simpanUbahRef.current = simpanUbah; });
  // bentrok dari pengiriman latar / dipulihkan dari HP: versi server belum diketahui -> muat sekali
  const idMuat = edit?.bentrok && edit.server === undefined && !edit.gagalMuat ? edit.id : null;
  useEffect(() => {
    if (idMuat == null) return;
    let batal = false;
    muatVersiServer(idMuat).then((sv) => { if (!batal) setEdit((e0) => (e0 && e0.id === idMuat ? (sv === undefined ? { ...e0, gagalMuat: true } : { ...e0, server: sv, gagalMuat: false }) : e0)); });
    return () => { batal = true; };
  }, [idMuat]); // muatVersiServer hanya memakai supabase (stabil)
  const pakaiTerbaru = () => { if (edit) { hapusDrafKalimat(kunciUbah(edit.id)); setEdit(null); onBerubah(); } };
  const jadikanBaru = () => { // pekerjaan sudah dihapus orang lain -> tulisan pindah ke form "Pekerjaan baru" (perlu foto dulu)
    const ed0 = editRef.current;
    if (!ed0 || prosesRef.current) return;
    const v = [teksBaru.trim(), ed0.teks.replace(/[\r\n]+/g, " ").trim()].filter(Boolean).join("\n");
    ubahTeksBaru(v); hapusDrafKalimat(kunciUbah(ed0.id)); setEdit(null);
    alert('Tulisan dipindah ke form "Pekerjaan baru" di bawah. Tambahkan foto dokumentasi lalu tekan "Tambahkan pekerjaan".');
  };

  // ── tulisan belum tersimpan ──
  const salinKeKotak = (k: string, teks: string) => { const v = [teksBaru.trim(), teks].filter(Boolean).join("\n"); ubahTeksBaru(v); hapusDrafKalimat(k); };
  const buang = (k: string, teks: string) => { if (confirm(`Buang tulisan ini dari HP?\n\n"${teks.slice(0, 300)}"`)) { hapusDrafKalimat(k); if (edit && k === kunciUbah(edit.id)) setEdit(null); } };

  // ── pindahkan foto (pilih banyak) ──
  const urlAda = new Set((Array.isArray(e.foto) ? e.foto : []).map((f: any) => String(f?.url || "")));
  const pilihSah = pindah ? [...pindah.pilih].filter((u) => urlAda.has(u)) : [];          // foto yang sudah tidak ada tidak ikut
  const tujuanSah = !!pindah && (pindah.tujuan === "lainnya" || kalimat.some((k) => String(k.id) === pindah.tujuan));
  const mulaiPindah = () => { try { window.dispatchEvent(new CustomEvent(EVENT_PINDAH_PL, { detail: entriId })); } catch { /* tanpa window */ } setPindah({ pilih: new Set(), tujuan: "" }); };
  useEffect(() => {   // entri lain masuk mode pindah -> mode di entri ini ditutup (hanya satu bilah bawah)
    const lain = (ev: Event) => { if (Number((ev as CustomEvent).detail) !== entriId) setPindah(null); };
    window.addEventListener(EVENT_PINDAH_PL, lain); return () => window.removeEventListener(EVENT_PINDAH_PL, lain);
  }, [entriId]);
  const togglePilih = (url: string) => setPindah((x) => { if (!x) return x; const n = new Set(x.pilih); if (n.has(url)) n.delete(url); else n.add(url); return { ...x, pilih: n }; });
  const jalankanPindah = async () => {
    if (!pindah || prosesRef.current || !pilihSah.length || !tujuanSah) return;
    const kalimatId = pindah.tujuan === "lainnya" ? null : Number(pindah.tujuan);
    const pilih = new Set(pilihSah);
    const habis = kalimat.find((k) => k.id !== kalimatId && (perKalimat.get(k.id) || []).length > 0 && (perKalimat.get(k.id) || []).every((f) => pilih.has(f.url)));
    if (habis) { alert(`Pekerjaan "${teksKalimatTampil(habis.teks).slice(0, 60)}" akan kehilangan dokumentasi terakhirnya - sisakan minimal 1 dokumentasi di pekerjaan itu.`); return; }
    mulai();
    const { data, error } = await supabase.rpc("pindahkan_foto_proyek_luar" as any, { p_entri_id: entriId, p_urls: pilihSah, p_kalimat_id: kalimatId, p_oleh: oleh, p_pekerja_id: pid, p_admin: false } as any);
    akhir();
    if (error) {
      if (String((error as any).code || "") === "PT409") { setPindah((x) => (x ? { ...x, tujuan: "" } : x)); alert("Pekerjaan tujuan sudah dihapus orang lain - pilih tujuan lain."); onBerubah(); return; }
      alertGagalSimpan(galatPL(error), `Pindahkan foto Proyek Luar entri ${entriId}`, { aksi: "pindahkan foto proyek luar", catatanServer: "Dokumentasi belum dipindah. Proyek yang sudah Selesai tidak bisa diubah dari aplikasi ini.", catatanKoneksi: "Dokumentasi BELUM dipindah - coba lagi saat sinyal ada." });
      return;
    }
    const n = Number((data as any)?.dipindah) || 0;
    setPindah(null); onBerubah();
    if (!n) alert("Dokumentasi sudah berada di tujuan itu - tidak ada yang berubah.");
  };

  // ── hapus kalimat ──
  const jalankanHapus = async (mode: "pindahkan" | "hapus_semua") => {
    if (!hapus || prosesRef.current) return;
    mulai();
    const { error } = await supabase.rpc("hapus_kalimat_proyek_luar" as any, { p_kalimat_id: hapus.k.id, p_mode: mode, p_oleh: oleh, p_pekerja_id: pid, p_admin: false } as any);
    akhir();
    if (error) { alertGagalSimpan(galatPL(error), `Hapus pekerjaan Proyek Luar ${hapus.k.id}`, { aksi: "hapus pekerjaan proyek luar", catatanKoneksi: "Pekerjaan BELUM terhapus - coba lagi saat sinyal ada." }); return; }
    setHapus(null); onBerubah();
  };

  // Simpan proyek (tombol bawah) -> kirim kotak ubah yang berubah & kotak ketik; draf berubah dari luar (latar) -> ikuti
  useEffect(() => {
    const simpan = async (ev: Event) => {
      const det = (ev as CustomEvent).detail || {};
      if (!((det.proyekId == null || Number(det.proyekId) === Number(p.id)) && bisaUbah)) return;
      const ed0 = editRef.current;
      const ubahIsi = !!ed0 && !ed0.bentrok && ed0.teks.trim() !== ed0.dasar.trim();
      if (ubahIsi || adaIsiFormRef.current) det.ada = true;   // dibaca pemanggil (sinkron) -> tidak menampilkan "sudah tersimpan"
      if (ubahIsi) await simpanUbahRef.current();
      if (adaIsiFormRef.current) await tambahkanRef.current();
    };
    const luar = () => {
      setTik((t) => t + 1);
      const ed0 = editRef.current;
      if (!ed0 || prosesRef.current) return;
      const du = drafKalimatMilik(kunciUbah(ed0.id), pid) as DrafUbahKalimat | null;
      if (!du) { if (ed0.diserahkan) { setEdit(null); onBerubahRef.current(); } }   // terkirim oleh pengiriman latar (bukan: gagal tulis HP)
      else if (du.dasar !== ed0.dasar && !du.bentrok) setEdit({ ...ed0, dasar: du.dasar, diserahkan: du.menunggu });
      else if (du.bentrok && !ed0.bentrok) setEdit({ ...ed0, teks: du.teks, dasar: du.dasar, bentrok: true, server: undefined });
      else if (du.ditolak && !ed0.ditolak) setEdit({ ...ed0, ditolak: du.ditolak });
    };
    window.addEventListener(EVENT_SIMPAN_KALIMAT_PL, simpan); window.addEventListener(EVENT_DRAF_KALIMAT_PL, luar);
    return () => { window.removeEventListener(EVENT_SIMPAN_KALIMAT_PL, simpan); window.removeEventListener(EVENT_DRAF_KALIMAT_PL, luar); };
  }, [p.id, bisaUbah, pid]);

  const sibukUnggah = mengunggah !== undefined;
  const gridFoto = (fotos: FotoKalimatPL[], lbl: string, milikPekerjaan = false) => fotos.length > 0 && (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6, marginTop: 8 }}>
      {fotos.map((f, fi) => {
        const dipilih = !!pindah && pindah.pilih.has(f.url);
        return (
        <div key={`${f.url}#${fi}`} style={{ position: "relative", aspectRatio: "1", borderRadius: 8, overflow: "hidden", background: "#f1f5f9",
          outline: dipilih ? `3px solid ${WARNA.aksen}` : "none", outlineOffset: -3 }}>
          <button type="button" onClick={() => (pindah ? togglePilih(f.url) : onLihatFoto(fotos, fi, lbl))} aria-pressed={pindah ? dipilih : undefined}
            aria-label={pindah ? `Foto ${fi + 1}${dipilih ? ", terpilih" : ""} - ketuk untuk ${dipilih ? "lepas" : "pilih"}` : `Lihat foto ${fi + 1}`}
            style={{ width: "100%", height: "100%", padding: 0, border: 0, background: "none", cursor: "pointer", opacity: pindah && !dipilih ? .7 : 1 }}>
            <ThumbMedia url={f.url} thumb={f.thumb} video={isVideoFoto(f as any)} />
          </button>
          {pindah && <span aria-hidden="true" style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26, borderRadius: 99, pointerEvents: "none", display: "flex", alignItems: "center", justifyContent: "center",
            background: dipilih ? WARNA.aksen : "rgba(255,255,255,.92)", border: `2px solid ${WARNA.aksen}`, color: "#fff", fontSize: 15, fontWeight: 900 }}>{dipilih ? "✓" : ""}</span>}
          {bisaUbah && !pindah && <button type="button" onClick={() => (milikPekerjaan && fotos.length <= 1 ? alert(PESAN_FOTO_TERAKHIR) : onHapusFoto(f))} aria-label={`Hapus foto ${fi + 1}`} style={{ position: "absolute", top: 0, right: 0, width: 40, height: 40, borderRadius: 99,
            background: "rgba(15,23,42,0.7)", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <i className="ti ti-x" style={{ fontSize: 16 }} /></button>}
        </div>
        );
      })}
    </div>
  );
  const tombolFoto = (kalimatId: number | null, teks: string) => (
    <MediaPickerSheet allowVideo disabled={sibukUnggah} onFiles={(files) => onUnggah(kalimatId, Array.from(files))}
      triggerStyle={{ ...tombolAksi(WARNA.aksenTeks, "#eff6ff", "#bfdbfe", sibukUnggah) }}>
      <i className="ti ti-camera-plus" style={{ fontSize: 15 }} /> {mengunggah === kalimatId ? (progres || "...") : teks}
    </MediaPickerSheet>
  );
  const gagalBaris = (kalimatId: number | null) => gagal && gagal.kalimatId === kalimatId && (
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
      <span style={{ fontSize: 11.5, color: "#b91c1c" }}>{gagal.n} foto gagal diunggah</span>
      <button type="button" onClick={onUlangi} disabled={sibukUnggah} style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: WARNA.aksen, border: "none", borderRadius: 8, padding: "8px 12px", minHeight: 40, cursor: "pointer" }}>Ulangi unggah</button>
    </div>
  );
  const kotakUbah = (ed: Edit, nomor: string, yatim: boolean) => {
    const dihapus = yatim || (ed.bentrok && ed.server === null);
    return (
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <textarea value={ed.teks} onChange={(ev) => ubahTeksEdit(ev.target.value)} disabled={proses} rows={3} autoFocus aria-label={`Ubah ${nomor}`}
          style={{ ...KOTAK_TEKS, borderRadius: 8, border: `1.5px solid ${ed.bentrok || yatim || ed.ditolak ? "#f59e0b" : "#cbd5e1"}` }} />
        {ed.ditolak && !dihapus && <div style={{ fontSize: 12, color: "#991b1b", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: 8, overflowWrap: "anywhere" }}>⚠ Ditolak server: {ed.ditolak}. Tulisan Anda tetap di sini.</div>}
        {(ed.bentrok || yatim) ? (
          <div style={{ fontSize: 12, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: 8, lineHeight: 1.45 }}>
            {dihapus ? <>Pekerjaan ini sudah dihapus orang lain. Tulisan Anda belum hilang.</>
              : ed.server === undefined ? <>{ed.gagalMuat ? "Versi terbaru belum bisa dimuat (sinyal?)." : "Memuat versi terbaru..."} Tulisan Anda belum menimpa apa pun.</>
              : <>Pekerjaan ini baru saja diubah orang lain menjadi: <b>"{teksKalimatTampil(String(ed.server))}"</b>. Tulisan Anda belum menimpa apa pun.</>}
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              {dihapus ? (<>
                <button type="button" onClick={batalUbah} disabled={proses} style={tombolBungkus("#475569", "#fff", "#e2e8f0", proses)}>Buang</button>
                <button type="button" onClick={jadikanBaru} disabled={proses} style={tombolBungkus("#fff", WARNA.aksen, WARNA.aksen, proses)}>Jadikan pekerjaan baru</button>
              </>) : ed.server === undefined ? (<>
                <button type="button" onClick={batalUbah} disabled={proses} style={tombolBungkus("#475569", "#fff", "#e2e8f0", proses)}>Buang</button>
                <button type="button" onClick={() => setEdit({ ...ed, gagalMuat: false })} disabled={proses || !ed.gagalMuat} style={tombolBungkus("#fff", WARNA.aksen, WARNA.aksen, proses || !ed.gagalMuat)}>Muat ulang</button>
              </>) : (<>
                <button type="button" onClick={pakaiTerbaru} disabled={proses} style={tombolBungkus("#475569", "#fff", "#e2e8f0", proses)}>Pakai versi terbaru</button>
                <button type="button" onClick={() => simpanUbah(String(ed.server))} disabled={proses} style={tombolBungkus("#fff", WARNA.aksen, WARNA.aksen, proses)}>Pakai tulisan saya</button>
              </>)}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={batalUbah} disabled={proses} style={tombolAksi("#475569", "#fff", "#e2e8f0", proses)}>Batal</button>
            <button type="button" onClick={() => simpanUbah()} disabled={proses} style={tombolAksi("#fff", WARNA.aksen, WARNA.aksen, proses)}>{proses ? "Menyimpan..." : ed.ditolak ? "Coba lagi" : "Simpan"}</button>
          </div>
        )}
      </div>
    );
  };
  const editYatim = bisaUbah && !!edit && !kalimat.some((k) => k.id === edit.id);
  const adaSisa = kiriman.length > 0 || sisaLain.length > 0;

  return (
    <div style={{ colorScheme: "light", color: "#1e293b" }}>
      {kalimat.length === 0 && !kiriman.length ? <div style={{ fontSize: 12.5, color: WARNA.redup, marginBottom: 8 }}>Belum ada pekerjaan yang ditambahkan.</div> : kalimat.length > 0 && (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {kalimat.map((k, i) => {
            const fotos = perKalimat.get(k.id) || [];
            const sedangUbah = edit?.id === k.id;
            return (
              <li key={k.id} style={{ borderBottom: "1px solid #f1f5f9", paddingBottom: 10 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <span aria-hidden="true" style={{ flexShrink: 0, minWidth: 24, height: 24, borderRadius: 7, background: "#eff6ff", color: WARNA.aksenTeks, fontSize: 12, fontWeight: 800,
                    display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                  {sedangUbah && edit && bisaUbah ? kotakUbah(edit, `pekerjaan ${i + 1}`, false) : (
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.5, color: "#1e293b", overflowWrap: "anywhere", paddingTop: 2 }}>{teksKalimatTampil(k.teks)}</span>
                  )}
                </div>
                {gridFoto(fotos, `${label} · pekerjaan ${i + 1}`, true)}
                {fotos.length === 0 && !sedangUbah && <div style={{ fontSize: 12, color: WARNA.redup, marginTop: 4 }}>Belum ada dokumentasi</div>}
                {bisaUbah && !sedangUbah && !pindah && (
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    {tombolFoto(k.id, "+ Foto")}
                    <button type="button" onClick={() => mulaiUbah(k)} disabled={!!edit || proses} aria-label={`Ubah pekerjaan ${i + 1}`} style={tombolAksi("#334155", "#fff", "#cbd5e1", !!edit || proses)}>Ubah</button>
                    <button type="button" onClick={() => setHapus({ k, nFoto: fotos.length })} disabled={!!edit || proses || sibukUnggah} aria-label={`Hapus pekerjaan ${i + 1}`}
                      style={tombolAksi("#b91c1c", "#fff", "#fecaca", !!edit || proses || sibukUnggah)}>Hapus</button>
                  </div>
                )}
                {gagalBaris(k.id)}
              </li>
            );
          })}
        </ol>
      )}

      {editYatim && edit && <div style={{ marginTop: 10, display: "flex" }}>{kotakUbah(edit, "pekerjaan yang dihapus", true)}</div>}

      {adaSisa && (
        <div role="status" style={{ marginTop: 10, padding: 10, borderRadius: 10, background: "#fffbeb", border: "1px solid #fde68a", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#92400e" }}>Tulisan belum tersimpan (aman di HP ini)</div>
          {kiriman.map(([k, d]) => (
            <div key={k} style={{ borderTop: "1px dashed #fde68a", paddingTop: 6 }}>
              <div style={{ fontSize: 13, color: "#1e293b", whiteSpace: "pre-wrap", overflowWrap: "anywhere", userSelect: "text" }}>{d.teks}</div>
              <div style={{ fontSize: 11.5, color: d.ditolak ? "#991b1b" : "#92400e", marginTop: 4, overflowWrap: "anywhere" }}>
                {d.ditolak ? `⚠ Ditolak server: ${d.ditolak}` : "⏳ Belum terkirim - dikirim otomatis saat sinyal kembali (atau tekan Simpan)."}</div>
              {d.ditolak && (
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  {bisaUbah && <button type="button" onClick={() => salinKeKotak(k, d.teks)} disabled={proses} style={tombolAksi("#334155", "#fff", "#cbd5e1", proses)}>Salin ke kotak</button>}
                  <button type="button" onClick={() => buang(k, d.teks)} disabled={proses} style={tombolAksi("#b91c1c", "#fff", "#fecaca", proses)}>Buang</button>
                </div>
              )}
            </div>
          ))}
          {sisaLain.map(([k, d]) => (
            <div key={k} style={{ borderTop: "1px dashed #fde68a", paddingTop: 6 }}>
              <div style={{ fontSize: 13, color: "#1e293b", whiteSpace: "pre-wrap", overflowWrap: "anywhere", userSelect: "text" }}>{d.teks}</div>
              <div style={{ fontSize: 11.5, color: "#92400e", marginTop: 4 }}>Proyek tidak bisa diubah lagi - salin tulisan ini bila perlu, lalu buang.</div>
              <div style={{ display: "flex", marginTop: 6 }}><button type="button" onClick={() => buang(k, d.teks)} style={tombolAksi("#b91c1c", "#fff", "#fecaca")}>Buang</button></div>
            </div>
          ))}
        </div>
      )}

      {tertunda.length > 0 && (
        <div role="status" style={{ marginTop: 10, padding: 10, borderRadius: 10, background: "#fffbeb", border: "1px solid #fde68a", display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#92400e" }}>Pekerjaan menunggu terkirim (aman di HP ini)</div>
          {tertunda.map((t) => (
            <div key={t.kunci} style={{ borderTop: "1px dashed #fde68a", paddingTop: 6 }}>
              <div style={{ fontSize: 13, color: "#1e293b", overflowWrap: "anywhere" }}>{t.teks}</div>
              <div style={{ fontSize: 11.5, color: "#92400e", marginTop: 2 }}>{kunciServer.has(t.kunci) ? `⏳ Sudah tersimpan - ${t.n} dokumentasi lagi menyusul.` : `⏳ ${t.n} dokumentasi - dikirim otomatis saat sinyal kembali.`}</div>
            </div>
          ))}
        </div>
      )}

      {!bisaUbah && drafFoto.length > 0 && (
        <div role="status" style={{ marginTop: 10, padding: 10, borderRadius: 10, background: "#fffbeb", border: "1px solid #fde68a" }}>
          <div style={{ fontSize: 12.5, color: "#92400e", lineHeight: 1.45 }}>{drafFoto.length} foto dokumentasi di HP ini belum ditambahkan, dan proyek ini tidak bisa diubah lagi.</div>
          <div style={{ display: "flex", marginTop: 8 }}><button type="button" onClick={buangSemuaDraf} style={tombolAksi("#b91c1c", "#fff", "#fecaca")}>Buang foto dari HP</button></div>
        </div>
      )}

      {bisaUbah && !pindah && (
        <section aria-labelledby={`pl-baru-${entriId}`} style={{ marginTop: 14, padding: 12, borderRadius: 12, border: `1.5px solid ${WARNA.aksen}`, background: "#f8fbff", display: "flex", flexDirection: "column", gap: 8 }}>
          <div id={`pl-baru-${entriId}`} style={{ fontSize: 13.5, fontWeight: 800, color: "#1e293b" }}>Pekerjaan baru</div>
          <textarea value={teksBaru} onChange={(ev) => ubahTeksBaru(ev.target.value)} disabled={proses} rows={2} aria-label="Tulis pekerjaan" placeholder="Tulis pekerjaan yang dikerjakan"
            style={{ ...KOTAK_TEKS, border: "1.5px solid #cbd5e1" }} />
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#334155" }}>Dokumentasi <span style={{ fontWeight: 600, color: WARNA.redup }}>(wajib minimal 1 foto)</span></div>
          {drafFoto.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6 }}>
              {drafFoto.map((d, i) => (
                <div key={d.id} style={{ position: "relative", aspectRatio: "1", borderRadius: 8, overflow: "hidden", background: "#e2e8f0" }}>
                  {d.video ? <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#334155" }}><i className="ti ti-video" style={{ fontSize: 28 }} /></div>
                    : <img src={d.src} alt={`Foto dokumentasi ${i + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
                  <button type="button" onClick={() => hapusFotoForm(d.id)} disabled={proses} aria-label={`Buang foto dokumentasi ${i + 1}`} style={{ position: "absolute", top: 0, right: 0, width: 40, height: 40, borderRadius: 99,
                    background: "rgba(15,23,42,0.7)", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <i className="ti ti-x" style={{ fontSize: 16 }} /></button>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: "flex" }}>
            <MediaPickerSheet allowVideo disabled={proses || !!menyiapkan} onFiles={(files) => pilihFotoForm(Array.from(files))}
              triggerStyle={{ ...tombolAksi(WARNA.aksenTeks, "#eff6ff", "#bfdbfe", proses || !!menyiapkan) }}>
              <i className="ti ti-camera-plus" style={{ fontSize: 15 }} /> {menyiapkan ? `Menyiapkan ${menyiapkan}` : drafFoto.length ? `+ Foto (${drafFoto.length})` : "+ Foto"}
            </MediaPickerSheet>
          </div>
          <button type="button" onClick={() => { tambahkan(); }} aria-busy={proses}
            style={{ ...tombolAksi("#fff", WARNA.aksen, WARNA.aksen), flex: "none", minHeight: 46, fontSize: 13.5, opacity: proses ? .85 : 1 }}>
            {proses ? (progresTambah ? `Mengunggah dokumentasi ${progresTambah}...` : "Menyimpan...") : "Tambahkan pekerjaan"}
          </button>
        </section>
      )}

      {lainnya.length > 0 && (
        <div style={{ marginTop: 12, padding: "10px", borderRadius: 10, background: "#f8fafc", border: "1px dashed #cbd5e1" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>{lainnya.length} dokumentasi belum dikaitkan ke pekerjaan</div>
          {gridFoto(lainnya, `${label} · belum dikaitkan`)}
          {pindah && lainnya.length > 0 && <div style={{ display: "flex", marginTop: 8 }}>
            <button type="button" onClick={() => setPindah({ ...pindah, pilih: new Set([...pindah.pilih, ...lainnya.map((f) => f.url)]) })} disabled={proses}
              style={tombolAksi(WARNA.aksenTeks, "#eff6ff", "#bfdbfe", proses)}>Pilih semua yang belum dikaitkan ({lainnya.length})</button></div>}
          {gagalBaris(null)}
        </div>
      )}

      {bisaUbah && !pindah && kalimat.length > 0 && (Array.isArray(e.foto) ? e.foto.length : 0) > 0 && (
        <div style={{ display: "flex", marginTop: 8 }}>
          <button type="button" onClick={mulaiPindah} disabled={proses || !!edit || sibukUnggah}
            style={{ ...tombolAksi("#334155", "#fff", "#cbd5e1", proses || !!edit || sibukUnggah), whiteSpace: "normal", textAlign: "center" }}><i className="ti ti-arrows-exchange" style={{ fontSize: 15 }} /> Pindahkan dokumentasi</button>
        </div>
      )}

      {pindah && (
        <div role="region" aria-label="Pindahkan dokumentasi" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 9990, background: "#fff", color: "#1e293b", colorScheme: "light",
          borderTop: `3px solid ${WARNA.aksen}`, boxShadow: "0 -6px 18px rgba(15,23,42,.18)", padding: "10px 12px calc(10px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
          <div style={{ maxWidth: 520, margin: "0 auto", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 800 }}>Pindahkan dokumentasi · {pilihSah.length} dipilih</div>
            <div style={{ fontSize: 11.5, color: WARNA.redup, marginTop: -6 }}>Laporan {tglLokal(e.tanggal)} - ketuk dokumentasi untuk memilih</div>
            <select value={tujuanSah ? pindah.tujuan : ""} onChange={(ev) => setPindah({ ...pindah, tujuan: ev.target.value })} disabled={proses} aria-label="Pindahkan ke"
              style={{ width: "100%", minHeight: 44, padding: "8px 10px", borderRadius: 10, border: "1.5px solid #cbd5e1", fontSize: 16, background: "#fff", color: "#1e293b", boxSizing: "border-box" }}>
              <option value="">Pindahkan ke... (pilih tujuan)</option>
              {kalimat.map((k, i) => { const t = teksKalimatTampil(k.teks); return <option key={k.id} value={String(k.id)}>{`Pekerjaan ${i + 1}: ${t.slice(0, 50)}${t.length > 50 ? "…" : ""}`}</option>; })}
              <option value="lainnya">Belum dikaitkan ke pekerjaan</option>
            </select>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => setPindah(null)} disabled={proses} style={tombolAksi("#475569", "#fff", "#e2e8f0", proses)}>Batal</button>
              <button type="button" onClick={jalankanPindah} disabled={proses || !pilihSah.length || !tujuanSah}
                style={tombolAksi("#fff", WARNA.aksen, WARNA.aksen, proses || !pilihSah.length || !tujuanSah)}>{proses ? "Memindah..." : `Pindahkan ${pilihSah.length || ""} dokumentasi`}</button>
            </div>
          </div>
        </div>
      )}
      {pindah && <div aria-hidden="true" style={{ height: "calc(200px + env(safe-area-inset-bottom))" }} />}

      {hapus && (
        <div onClick={() => { if (!proses) setHapus(null); }} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div role="dialog" aria-modal="true" aria-labelledby="pl-hapus-k" onClick={(ev) => ev.stopPropagation()}
            style={{ width: "100%", maxWidth: 440, background: "#fff", borderRadius: "18px 18px 0 0", padding: "18px 16px calc(18px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
            <div id="pl-hapus-k" style={{ fontWeight: 800, fontSize: 15, color: "#1e293b" }}>Hapus pekerjaan?</div>
            <div style={{ fontSize: 13, color: "#334155", margin: "8px 0 14px", lineHeight: 1.5, overflowWrap: "anywhere" }}>
              "{teksKalimatTampil(hapus.k.teks)}"
              {hapus.nFoto > 0 && <><br /><br />Pekerjaan ini punya <b>{hapus.nFoto} dokumentasi</b>. Pilih yang terjadi pada dokumentasinya:</>}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {hapus.nFoto > 0 ? (<>
                <button type="button" autoFocus onClick={() => jalankanHapus("pindahkan")} disabled={proses} style={{ ...tombolAksi("#fff", WARNA.aksen, WARNA.aksen, proses), flex: "none", minHeight: 46 }}>
                  {proses ? "Memproses..." : 'Simpan dokumentasi sebagai "belum dikaitkan"'}</button>
                <button type="button" onClick={() => jalankanHapus("hapus_semua")} disabled={proses} style={{ ...tombolAksi("#b91c1c", "#fff", "#fecaca", proses), flex: "none", minHeight: 46 }}>Hapus pekerjaan & {hapus.nFoto} dokumentasi</button>
              </>) : (
                <button type="button" onClick={() => jalankanHapus("pindahkan")} disabled={proses} style={{ ...tombolAksi("#fff", "#b91c1c", "#b91c1c", proses), flex: "none", minHeight: 46 }}>{proses ? "Memproses..." : "Hapus pekerjaan"}</button>
              )}
              <button type="button" autoFocus={hapus.nFoto === 0} onClick={() => setHapus(null)} disabled={proses} style={{ ...tombolAksi("#475569"), flex: "none", minHeight: 46 }}>Batal</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
