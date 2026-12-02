import { useState, useEffect, useLayoutEffect, useCallback, useRef, lazy, Suspense } from "react";
import { supabase } from "./lib/supabase";
import { isPushSupported, getPushPermissionState, subscribeToPush } from "./lib/pushNotif";
import { tanggalLokalDari } from "./lib/dateHelpers";
import { useDateRollover } from "./lib/dateRollover";
import { useVersionCheck, muatUlangBersih } from "./lib/versionCheck";
import { DIVISI_CONFIG } from "./lib/panelTypes";
import { BerandaOperator, HeaderOperator } from "./components/BerandaOperator";
import { BannerPengingat, LaciPengingat } from "./components/PengingatWiring";
import { usePengingatWiring } from "./lib/usePengingatWiring";
import { buatJedaGabung, namaKanalUnik, pantauStatusKanal } from "./lib/jedaGabung";
import type { KartuPengingat } from "./lib/pengingatWiring";
import { GCss } from "./lib/globalCss";
import { WARNA } from "./lib/warnaTema";
import { KoneksiBadge } from "./components/ui/Primitives";
import { AntreanBadge } from "./components/ui/AntreanBadge";
import { mulaiPengirimOtomatis } from "./lib/antreanSimpan";
import { mulaiPengirimFotoOtomatis } from "./lib/antreanFoto";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { Login } from "./components/Login";
import { WoEngineeringBanner } from "./components/WoEngineeringBanner";
import { ArsipSeksiView } from "./components/ArsipSeksiView";
import { ArsipQCView } from "./components/ArsipQCView";
import { NameplateView } from "./components/NameplateView";
import { QCChecklistTab } from "./components/QCChecklistTab";
import { KomponenProgressView } from "./components/KomponenProgressView";
import { KomponenPasangView, type KomponenPasangTugas } from "./components/KomponenPasangView";
import { PermintaanView } from "./components/PermintaanView";
import { GudangHome } from "./components/GudangHome";
import { OperatorView } from "./components/OperatorView";
import { ReviewPotongView } from "./components/ReviewPotongView";
import { ReviewPaintingView } from "./components/ReviewPaintingView";
import { RiwayatKerjaView } from "./components/RiwayatKerjaView";
import { KendalaOperator } from "./components/KendalaOperator";
import { KomponenTambahanView } from "./components/KomponenTambahanView";
import { JadwalPengirimanView } from "./components/JadwalPengirimanView";
import { ProsesAktifView } from "./components/ProsesAktifView";
// Lazy (30 Agu 2026) - MomFatView bawa tesseract.js+pdfjs-dist (~460KB), cuma dipakai QC.
// Kalau di-static-import kayak komponen lain, SEMUA divisi (mekanik/painting/dll yang gak
// pernah pakai fitur ini) ikut download library OCR ini di setiap page load - sia-sia.
const MomFatView = lazy(() => import("./components/MomFatView").then(m => ({ default: m.MomFatView })));
import { AkunView } from "./components/AkunView";
import { ProyekLuarView } from "./components/ProyekLuarView";
import { InventarisOperatorView } from "./components/InventarisOperatorView";
import { WoDigitalView } from "./components/WoDigitalView";
import { ProduksiStokView } from "./components/ProduksiStokView";
import { bacaSemuaPerPotongan } from "./lib/bacaSemua";
import { tanggalSesiKerja, tetapkanShift, shiftAktifHariIni, usePerluPilihShift, labelHariKerja, EVENT_SESI_SHIFT } from "./lib/timerShift";
import { hariIniWib } from "./lib/tanggalWib";
import { BannerPilihShift } from "./components/BannerPilihShift";
import { GantiShiftSheet } from "./components/GantiShiftSheet";
// Tahap yang mungkin dipakai Produksi Stok (sama dgn CHECK tabel produksi_stok_tahap) - dipakai
// nentuin sub-bagian mana yang dapat tile menu-nya.
const TAHAP_PRODUKSI_STOK=["POTONG","BENDING","STEL","FINISHING","RENDAM","PAINTING"];
// Sprint 5-7 (5 Agu 2026): seluruh komponen/const yang tadinya nempel di App.tsx dipindah
// keluar ke src/lib/ dan src/components/ - struktur/nama fungsi/isi PERSIS SAMA, cuma
// lokasinya pindah. App.tsx sekarang murni shell (routing halaman + header/nav).

// QS - gaya sama persis Nameplate/Yellowmark (Fabrikasi % + Pemasangan Foto per panel), cuma 1
// tugas (bukan sepasang) dan bucket foto sendiri. TUGAS_WAREHOUSE (pasangannya) dihapus 14 Agu
// 2026 bareng login komponen>Warehouse - fungsinya sudah full pindah ke tab "Progress" login
// "Gudang" (lihat TUGAS_WAREHOUSE_GUDANG di GudangHome.tsx, value-nya identik).
const TUGAS_QS={field:"qs",label:"QS",icon:"📋",color:"#7c3aed",progressField:"qs_progress" as const,fotoField:"qs_photos",historyField:"qs_history",updatedByField:"qs_updated_by",updatedAtField:"qs_updated_at",bucket:"qs-photos"};

// Tab "Komponen" (GANTI section "Kontribusi Pasang Komponen" yang dulu nempel di card
// OperatorView, 7 Agu 2026) - pola navigasi SAMA PERSIS Tab QS di atas, tapi per-komponen bukan
// per-panel (lihat KomponenPasangView.tsx).
const TUGAS_KOMPONEN_WIRING:KomponenPasangTugas={seksi:"wiring_control",label:"Komponen",icon:"🔌",color:"#6366f1",tahap:"WIRING",fotoBucket:"wiring-komponen-photos"};
const TUGAS_KOMPONEN_ASSEMBLING:KomponenPasangTugas={seksi:"assembling_luar",label:"Komponen",icon:"🔧",color:"#059669",tahap:"ASSEMBLING",fotoBucket:"pasang-komponen-photos"};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN APP
// ─────────────────────────────────────────────────────────────────────────────
export default function App(){
  const hasDateRolled=useDateRollover();
  const hasNewVersion=useVersionCheck();
  const [user,setUser]=useState<any>(()=>{
    try{
      const saved=localStorage.getItem("vista_pekerja_session");
      return saved?JSON.parse(saved):null;
    }catch{return null;}
  });
  const [,setPage]=useState<string>(()=>{ // nilai tidak lagi dibaca (LandingPage diganti AnimasiMasuk, 14 Nov 2026)
    try{
      return localStorage.getItem("vista_pekerja_session")?"app":"landing";
    }catch{return "landing";}
  });

  const cfg=user?DIVISI_CONFIG[user.divisi]:null;
  // Jam real-time di header profil (restyle 29 Agu 2026) - update tiap detik, dipasang di top
  // level (bukan di dalam blok "if(!user)" dkk di bawah) karena hooks React gak boleh kondisional.
  const [jamSekarang,setJamSekarang]=useState(()=>new Date());
  useEffect(()=>{
    const t=setInterval(()=>setJamSekarang(new Date()),1000);
    return()=>clearInterval(t);
  },[]);
  const [viewMode,setViewMode]=useState<"desktop"|"mobile">(()=>{
    try{return (localStorage.getItem("vista_pekerja_viewmode") as any)||"desktop";}catch{return "desktop";}
  });
  const toggleViewMode=()=>{
    const next=viewMode==="desktop"?"mobile":"desktop";
    setViewMode(next);
    try{localStorage.setItem("vista_pekerja_viewmode",next);}catch{}
  };
  // "gudang" (13 Agu 2026) - login baru full-mobile 5-tab, sengaja dikecualikan sama seperti
  // nameplate/qc/komponen (gak butuh/gak boleh toggle desktop-mobile, UI-nya sendiri sudah
  // punya bottom-nav 5-tab terpisah - lihat GudangHome.tsx).
  const isOperatorDivisi=user&&!["nameplate","qc","komponen","gudang"].includes(user.divisi);

  // Gate pilih shift SETELAH login SEBELUM grid (restyle 29 Agu 2026) - cuma buat divisi operator
  // biasa (isOperatorDivisi), nameplate/qc/komponen/gudang gak butuh konsep shift sama sekali.
  // SENGAJA baca/tulis localStorage pakai KEY & FORMAT YANG PERSIS SAMA dengan state internal
  // OperatorView.tsx (wsKey/hariKerjaAwal/shift/shiftSet, lihat OperatorView.tsx:34-138) - BUKAN
  // reimplementasi, cuma baca kontrak localStorage yang sama dari luar. Begitu gate ini nulis
  // shiftSet:true ke key itu, useState initializer OperatorView.tsx otomatis baca shiftSet:true
  // duluan pas dia mount, jadi gate INTERNAL-nya sendiri (baris 1498-1532 di sana) otomatis
  // ke-skip tanpa OperatorView.tsx perlu diubah SAMA SEKALI - zero risk ke logic shift-lewat-
  // tengah-malam yang sudah teruji di file itu. "Ganti Shift" pas lagi di dalam Tugas Saya TETAP
  // pakai tombol internal OperatorView.tsx yang sudah ada (gak disentuh) - badge Shift di header
  // di bawah cuma affordance tambahan buat reset ulang gate ini dari luar.
  const wsKey=user?`vista_pekerja_ws_${user.divisi}_${user.sub_bagian||""}_${user.id||user.username||user.nama||""}`:"";
  const [gateShift,setGateShift]=useState(()=>{
    if(!wsKey)return "1";
    try{
      const aktif=shiftAktifHariIni(wsKey); if(aktif)return aktif; // (1 Des 2026) shift terkonfirmasi didahulukan
      const saved=JSON.parse(localStorage.getItem(wsKey)||"{}");
      return saved.tanggal===tanggalSesiKerja()&&saved.shift?saved.shift:"1";
    }catch{return "1";}
  });
  // Tanggal sesi shift = hari kerja WIB (12 Nov 2026, lib/timerShift - opsi A): dicocokkan & ditulis dgn aturan yang sama
  // dgn pembaca shift timer. Gerbang App SENGAJA tidak direset otomatis saat hari kerja berganti: OperatorView/
  // KomponenPasangView dirender di cabang sesudah gerbang ini -> reset di sini meng-unmount keduanya dan isian yang
  // belum disimpan hilang (tinjauan ui-reviewer 12 Nov). Ganti hari kerja saat aplikasi terbuka -> BannerPilihShift di
  // atas konten (keputusan user butir 1-2): hanya mulai timer baru yang ditahan.
  const [gateShiftSet,setGateShiftSet]=useState(()=>{
    if(!wsKey)return false;
    try{
      if(shiftAktifHariIni(wsKey))return true; // (1 Des 2026) sudah dikonfirmasi hari ini (setup Tugas Saya ditinggal terbuka)
      const saved=JSON.parse(localStorage.getItem(wsKey)||"{}");
      return saved.tanggal===tanggalSesiKerja()?!!saved.shiftSet:false;
    }catch{return false;}
  });
  const mulaiKerja=()=>{
    setGateShiftSet(true);
    tetapkanShift(supabase,{wsKey,shift:gateShift,jalur:"layar setup",user}); // (1 Des 2026) jejak bila ganti shift hari ini
  };
  const perluPilihShift=usePerluPilihShift(wsKey,!!wsKey&&user?.divisi!=="gudang");
  // (1 Des 2026, keputusan user) chip Shift di header bisa ditekan -> GantiShiftSheet (boleh kapan saja, dicatat).
  const[gantiShiftBuka,setGantiShiftBuka]=useState(false);
  // Shift terkonfirmasi hari kerja ini (dibaca tiap render - header ikut dirender ulang tiap jam berdetak); null = belum memilih.
  const shiftAktif=wsKey?shiftAktifHariIni(wsKey):null;
  // Chip header ikut pilihan shift terbaru (banner / Ganti Shift di Tugas Saya / tab lain), hanya utk hari kerja ini.
  useEffect(()=>{
    if(!wsKey)return;
    // (1 Des 2026) shift TERKONFIRMASI (bukan pilihan yang masih di-toggle di layar setup Tugas Saya).
    const sinkron=()=>{const a=shiftAktifHariIni(wsKey);if(a)setGateShift(a);};
    window.addEventListener(EVENT_SESI_SHIFT,sinkron);window.addEventListener("storage",sinkron);
    return()=>{window.removeEventListener(EVENT_SESI_SHIFT,sinkron);window.removeEventListener("storage",sinkron);};
  },[wsKey]);
  const hariKerjaKini=tanggalSesiKerja();
  const ketHariKerja=hariKerjaKini!==hariIniWib()?` · Hari kerja ${labelHariKerja(hariKerjaKini)}`:"";

  // Tab bawah "Arsip" - cuma muncul buat divisi/sub_bagian yang punya seksi arsip otomatis
  // (QS/QC/Assembling Luar/Wiring Control/Nameplate - "Warehouse" DIHAPUS 14 Agu 2026 bareng
  // login komponen>Warehouse). Assembling Luar dan Wiring Control DIPISAH jadi 2 seksi arsip
  // independen (6 Agu 2026) - dua-duanya divisi terpisah, handle komponen sendiri (Assembling
  // Luar: pasang_komponen_photos per-panel; Wiring Control: fotoPemasangan per-kode), hasil
  // sendiri, gak saling nunggu buat diarsipkan. Sebelumnya dua-duanya baca seksi gabungan
  // 'pasang_komponen' - itu bikin kode yang salah satu sisinya gak pernah dapet task jadi stuck
  // selamanya nunggu sisi yang gak akan pernah diisi.
  // "nameplate" (17 Agu 2026) - trigger arsip-nya SENGAJA fungsi/trigger TERPISAH
  // (panels_auto_archive_nameplate(), bukan nempel di panels_auto_archive_seksi() yang lama)
  // biar nol risiko ke logic seksi lain yang sudah ada - lihat migration
  // 20260817020000_panel_seksi_archived_nameplate.sql. ArsipSeksiView.tsx gak perlu diubah sama
  // sekali - payload data-nya pakai key "photos" yang sama kayak QS, otomatis kebaca lewat
  // fallback generik yang sudah ada.
  const arsipSeksi:string|null=!user?null
    :user.divisi==="qc"?"qc"
    :user.divisi==="komponen"&&user.sub_bagian==="QS"?"qs"
    :user.divisi==="assembling"&&user.sub_bagian==="Assembling Luar"?"assembling_luar"
    :user.divisi==="wiring_ctrl"?"wiring_control"
    :user.divisi==="nameplate"?"nameplate"
    :null;
  // Tab "Komponen" (7 Agu 2026) - cuma Wiring Control dan Assembling Luar, GANTI section
  // "Kontribusi Pasang Komponen" yang dulu nempel di card OperatorView.
  const komponenPasangTugas:KomponenPasangTugas|null=!user?null
    :user.divisi==="wiring_ctrl"?TUGAS_KOMPONEN_WIRING
    :user.divisi==="assembling"&&user.sub_bagian==="Assembling Luar"?TUGAS_KOMPONEN_ASSEMBLING
    :null;

  // GRID MENU (restyle 29 Agu 2026, GANTI bottom-nav tab lama) - null = tampilkan grid, string =
  // halaman yang lagi dibuka (tombol "Kembali" reset ke null). Dipisah dari OperatorHome.tsx
  // (yang sebelumnya jadi tab-switcher SENDIRI di dalam tab "Tugas Saya") - sekarang App.tsx jadi
  // SATU-SATUNYA router, tiap sub-tab lama (Review/Riwayat/Tambahan) jadi tile grid tersendiri,
  // konsisten sama pola nameplate/qc/komponen yang sudah lebih dulu di-routing langsung dari sini.
  // OperatorHome.tsx TIDAK dihapus (masih ada filenya), cuma berhenti dipakai.
  // FIX (1 Sep 2026) - iOS standalone PWA (di-install ke home screen) sering RELOAD TOTAL
  // halaman ini begitu user balik dari Safari (window.open buat lihat PDF WO Digital, misalnya)
  // - manajemen memori background OS, bukan sesuatu yang bisa dicegah dari kode. Tanpa
  // persist, selectedMenu reset ke null (Beranda) tiap kali itu kejadian, padahal user cuma
  // mau balik ke menu yang lagi dibuka. Simpan ke localStorage, restore pas mount - divalidasi
  // ulang begitu menuTiles ke-hitung (efek di bawah) biar gak nyangkut di tile yang gak valid
  // buat divisi user ini. Dibersihkan pas logout (lihat doLogout) biar user lain di device yang
  // sama gak mulai di tile milik user sebelumnya.
  const [selectedMenu,setSelectedMenu]=useState<string|null>(()=>{
    try{return localStorage.getItem("vista_pekerja_selected_menu")||null;}catch{return null;}
  });
  // NAVIGASI KEMBALI PER-LEVEL (7 Sep 2026) - dulu header "Kembali" ini SELALU setSelectedMenu(null)
  // gak peduli view di dalamnya lagi di level berapa (banyak view punya level sendiri, misal
  // Daftar Proyek -> Detail Panel) - user yang lagi 2-3 level dalam langsung ke-lempar balik ke
  // grid menu, skip semua level di antaranya. View yang punya level internal "lapor" cara mundur
  // 1 langkahnya sendiri ke sini lewat registerBackHandler (dipanggil dari useEffect view itu) -
  // header cuma jalanin handler itu DULU, baru fallback ke exit grid kalau viewnya bilang "gak ada
  // level lagi buat dimundurin" (return false / handler-nya null).
  const backHandlerRef=useRef<(()=>boolean)|null>(null);
  const registerBackHandler=(fn:(()=>boolean)|null)=>{backHandlerRef.current=fn;};
  // Jaga-jaga (safety net) - kalau view ganti (selectedMenu berubah) tapi handler lama entah
  // kenapa gak sempat unregister sendiri (harusnya sudah via cleanup useEffect di tiap view),
  // reset paksa di sini biar gak ada handler basi milik view LAMA nyangkut kepakai buat view BARU.
  // FIX (8 Okt 2026): useLayoutEffect, BUKAN useEffect - efek pasif induk jalan SETELAH efek pasif
  // anak, jadi reset ini dulu menghapus handler yang BARU SAJA didaftarkan view baru. Gak kelihatan
  // selama view selalu mulai di level 0, tapi Arsip QC memulihkan WO terpilih dari sessionStorage
  // (mulai di level 2) -> "Kembali" langsung keluar ke menu. Layout effect jalan sebelum efek pasif.
  useLayoutEffect(()=>{backHandlerRef.current=null;},[selectedMenu]);
  // FIX (21 Sep 2026, restrukturisasi navigasi MEKANIK) - dulu deteksi "operator Potong" cek
  // nama sub_bagian PERSIS "Potong". Sejak Potong/Bending/Stel/Finishing digabung jadi 1 login
  // "Mekanik", sub_bagian operator Potong sekarang bernilai "Mekanik" - kalau tetap dicek string
  // literal lama, fitur Review/Tambahan HILANG DIAM-DIAM buat operator ini. Sekarang dicek dari
  // ISI proses-nya (myProses/subBagianProses), bukan nama sub-bagian - tahan terhadap perubahan
  // struktur login serupa ke depan.
  const bisaReviewPotong=user?.divisi==="mekanik"&&!!cfg?.subBagianProses?.[user?.sub_bagian]?.includes("POTONG");
  const bisaReviewPainting=user?.divisi==="painting";
  const prosesRiwayat:string[]=cfg?.subBagianProses?.[user?.sub_bagian]||cfg?.proses||[];

  // Ikon tile grid pakai Tabler Icons (polish 29 Agu 2026, GANTI emoji) - konsisten sama font
  // ikon yang SUDAH dipakai luas di komponen lain (QCChecklistTab/NameplateView/dll, className
  // "ti ti-*"). CATATAN: field ini terpisah dari `cfg.icon`/`komponenPasangTugas.icon` (tetap
  // emoji, JANGAN diubah - dipakai literal sbg teks di badge header & KomponenPasangView.tsx:431).
  type MenuTile={key:string,label:string,icon:string};
  const menuTiles:MenuTile[]=!user?[]:(()=>{
    if(user.divisi==="nameplate")return[
      {key:"tugas",label:"Nameplate",icon:"tag"},
      {key:"kendala",label:"Kendala",icon:"alert-triangle"},
      // Inventaris & Maintenance (30 Okt 2026) - pengganti scan QR mesin; barang lokasi divisi sendiri (InventarisOperatorView).
      {key:"inventaris",label:"Inventaris & Maintenance",icon:"tool"},
      ...(arsipSeksi?[{key:"arsip",label:"Arsip",icon:"archive"}]:[]),
      {key:"permintaan",label:"Permintaan",icon:"clipboard-text"},
      {key:"wodigital",label:"WO Digital",icon:"file-type-pdf"},
    ];
    if(user.divisi==="qc")return[
      {key:"tugas",label:"QC",icon:"search"},
      {key:"kendala",label:"Kendala",icon:"alert-triangle"},
      {key:"inventaris",label:"Inventaris & Maintenance",icon:"tool"},
      ...(arsipSeksi?[{key:"arsip",label:"Arsip",icon:"archive"}]:[]),
      {key:"permintaan",label:"Permintaan",icon:"clipboard-text"},
      {key:"proyekluar",label:"Proyek Luar",icon:"building"},
      // MOM FAT (30 Agu 2026) - OCR checklist dokumen FAT, cuma QC (lihat MomFatView.tsx).
      {key:"momfat",label:"MOM FAT",icon:"file-text"},
      {key:"wodigital",label:"WO Digital",icon:"file-type-pdf"},
    ];
    if(user.divisi==="komponen"&&user.sub_bagian==="QS")return[
      {key:"tugas",label:"QS",icon:"clipboard-list"},
      {key:"kendala",label:"Kendala",icon:"alert-triangle"},
      ...(arsipSeksi?[{key:"arsip",label:"Arsip",icon:"archive"}]:[]),
      {key:"permintaan",label:"Permintaan",icon:"clipboard-text"},
      {key:"wodigital",label:"WO Digital",icon:"file-type-pdf"},
    ];
    // "komponen" non-QS (dulu TrackingKomponenView) - fitur dikonfirmasi tidak terpakai, tile
    // dihapus dari grid (29 Agu 2026). Cuma sisa Permintaan buat tipe login ini.
    if(user.divisi==="komponen")return[{key:"permintaan",label:"Permintaan",icon:"clipboard-text"}];
    // Operator biasa: mekanik/painting/assembling/wiring_ctrl/wiring_pwr - arsipSeksi &
    // komponenPasangTugas otomatis cuma keisi buat wiring_ctrl/assembling-Luar (lihat definisi di
    // atas), jadi 2 sub-grup itu otomatis dapet tile Komponen+Arsip tanpa perlu cabang terpisah.
    return[
      {key:"tugas",label:"Tugas Saya",icon:"clipboard-list"},
      ...(bisaReviewPotong||bisaReviewPainting?[{key:"review",label:"Review",icon:"folder-check"}]:[]),
      {key:"riwayat",label:"Riwayat",icon:"history"},
      // Kendala (23 Okt 2026) - catat kendala per proyek > panel/Umum (TabKendala, sama dgn admin vista-teknik).
      {key:"kendala",label:"Kendala",icon:"alert-triangle"},
      {key:"inventaris",label:"Inventaris & Maintenance",icon:"tool"},
      ...(bisaReviewPotong?[{key:"tambahan",label:"Tambahan",icon:"plus"}]:[]),
      ...(komponenPasangTugas?[{key:"komponen",label:"Komponen",icon:komponenPasangTugas.seksi==="wiring_control"?"plug":"tool"}]:[]),
      ...(arsipSeksi?[{key:"arsip",label:"Arsip",icon:"archive"}]:[]),
      {key:"permintaan",label:"Permintaan",icon:"clipboard-text"},
      // Proyek Luar (30 Agu 2026) - fitur laporan proyek eksternal, BERDIRI SENDIRI dari WO/
      // panel manapun. Cuma qc/wiring_ctrl/wiring_pwr/assembling (mekanik/painting TIDAK).
      ...(["wiring_ctrl","wiring_pwr","assembling"].includes(user.divisi)?[{key:"proyekluar",label:"Proyek Luar",icon:"building"}]:[]),
      // Produksi Stok (2 Okt 2026) - produksi komponen setengah jadi utk stok, TERPISAH dari WO
      // (lihat ProduksiStokView.tsx). Cuma sub-bagian yang pegang salah satu tahapnya (Mekanik/Painting).
      ...(prosesRiwayat.some(p=>TAHAP_PRODUKSI_STOK.includes(p))?[{key:"produksistok",label:"Produksi Stok",icon:"building-factory-2"}]:[]),
      // "Gunakan Stok" operator DICABUT (7 Okt 2026, keputusan user): pemakaian/pengambilan stok
      // komponen cukup dicatat ADMIN di Vista Teknik (Stok Komponen > Keluar). HP yang masih ingat
      // menu "gunakanstok" otomatis kembali ke grid (efek reset tile tidak valid di bawah).
      {key:"wodigital",label:"WO Digital",icon:"file-type-pdf"},
    ];
  })();
  const selectedTile=menuTiles.find(t=>t.key===selectedMenu);

  // Validasi selectedMenu yang di-restore dari localStorage (lihat komentar deklarasi state di
  // atas) - baru bisa dicek setelah menuTiles ke-hitung (butuh `user`). Kalau ternyata gak valid
  // buat divisi user ini (mis. tile lama dari sesi user lain), balik ke Beranda alih-alih
  // nyangkut di halaman kosong.
  useEffect(()=>{
    if(user&&selectedMenu&&!menuTiles.some(t=>t.key===selectedMenu))setSelectedMenu(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[user?.id]);

  // (16 Okt 2026) antrean simpan lokal - progres yang gagal terkirim karena sinyal dikirim ulang otomatis selama login
  // (saat online kembali, tiap 20 dtk, dan saat aplikasi dibuka). Lihat lib/antreanSimpan.ts.
  useEffect(()=>{
    if(!user)return;
    return mulaiPengirimOtomatis();
  },[user?.id]);
  // (18 Okt 2026) antrean foto lokal - foto/video yang gagal terkirim karena sinyal (IndexedDB) dikirim & ditempel
  // otomatis (online kembali, tiap 30 dtk, saat aplikasi dibuka). Lihat lib/antreanFoto.ts.
  useEffect(()=>{
    if(!user)return;
    return mulaiPengirimFotoOtomatis();
  },[user?.id]);

  useEffect(()=>{
    try{
      if(selectedMenu)localStorage.setItem("vista_pekerja_selected_menu",selectedMenu);
      else localStorage.removeItem("vista_pekerja_selected_menu");
    }catch{/* localStorage gak tersedia (private mode dll) - abaikan, gak fatal */}
  },[selectedMenu]);

  // BOTTOM NAV (29 Agu 2026) - Beranda/Proses Aktif/Jadwal Pengiriman/Akun, TERPISAH dari grid
  // menu di atas (selectedMenu). Pola in-page state switch (konsisten sama grid menu, bukan
  // routing baru) - "beranda" nampilin apa yang SUDAH ada (gate shift/grid/halaman ke-buka),
  // 3 tab lain nampilin halaman baru penuh yang GANTI area itu sepenuhnya. Ganti tab manapun
  // SELAIN tetap di beranda otomatis nutup tile grid yang lagi kebuka (setSelectedMenu(null)) -
  // biar pas balik ke Beranda selalu mulai dari grid root, bukan nyangkut di halaman lama.
  // "Proses Aktif" cuma relevan buat divisi timer (isOperatorDivisi - reuse, set-nya PERSIS
  // sama) - disembunyikan total buat qc/nameplate/komponen sesuai keputusan investigasi.
  const [activeBottomTab,setActiveBottomTab]=useState<"beranda"|"proses"|"jadwal"|"akun">("beranda");
  const gantiBottomTab=(tab:typeof activeBottomTab)=>{
    setActiveBottomTab(tab);
    setSelectedMenu(null);
  };
  // Target banner Beranda (stabil: BannerBeranda memakai memo, App dirender ulang tiap detik oleh jam header).
  const bukaJadwalPengiriman=useCallback(()=>{setActiveBottomTab("jadwal");setSelectedMenu(null);},[]);
  const bukaMenuPermintaan=useCallback(()=>{setActiveBottomTab("beranda");setSelectedMenu("permintaan");},[]);

  // Badge notif di header (17 Agu 2026) = jumlah permintaan (BBMB+BBMU) SE-DIVISI (bukan cuma
  // milik operator yang sedang login - Riwayat sekarang juga se-divisi, lihat PermintaanView.tsx)
  // yang butuh perhatian: STATUSNYA BARU DIUBAH Gudang dan belum dilihat (dilihat_operator), ATAU
  // sudah disiapkan tapi belum dikonfirmasi diambil fisik (sudah_diambil). Gudang gak ikut sini -
  // dia punya badge sendiri (jumlah pending) di GudangHeader.
  //
  // PENYATUAN PENUH (3 Sep 2026) - dulu 2 cabang beda logic: BBMU baca `permintaan.status` (kolom
  // header dari desain "BBMU 1-row" Agustus yang SUDAH DIREVISI BALIK 2 Sep - kolom itu gak pernah
  // ditulis lagi sejak itu, jadi bbmuUnread SELALU 0, bug laten yang gak sengaja ketemu pas
  // penyatuan ini), BBMB baca permintaan_item per-item. Sekarang BBMB & BBMU PERSIS SAMA
  // strukturnya, jadi 1 logic item-based generik buat keduanya (gak ada split bbmuIds/bbmbIds lagi).
  const [notifCount,setNotifCount]=useState(0);
  // Pengingat Wiring (6 Nov 2026): operator Wiring saja; lonceng divisi lain tetap langsung ke Permintaan.
  const pengingat=usePengingatWiring(user);
  const [laciPengingat,setLaciPengingat]=useState(false);
  const {tandai:tandaiPengingat}=pengingat;
  const bukaLaciPengingat=useCallback(()=>setLaciPengingat(true),[]);
  const tutupLaciPengingat=useCallback(()=>setLaciPengingat(false),[]);
  const bukaKartuPengingat=useCallback((k:KartuPengingat)=>{setLaciPengingat(false);tandaiPengingat(k.ids);bukaMenuPermintaan();},[tandaiPengingat,bukaMenuPermintaan]);
  // Target navigasi spesifik (7 Sep 2026) - dulu tap kartu notifikasi cuma pindah tab Permintaan
  // secara umum, gak bawa info permintaan mana yang jadi alasan notifikasi. Sekarang sekalian
  // simpan {id,jenis,tanggal} tiap permintaan yang "butuh perhatian" (bukan cuma count-nya) - jenis
  // & tanggal dibutuhkan PermintaanView buat auto-pindah tab BBMB/BBMU + filter tanggal yang benar
  // sebelum bisa highlight, karena Riwayat Permintaan di sana di-scope ke situ.
  const [notifTargets,setNotifTargets]=useState<{id:number,jenis:string,tanggal:string}[]>([]);
  const [permintaanNavTarget,setPermintaanNavTarget]=useState<{id:number,jenis:string,tanggal:string}[]|null>(null);
  useEffect(()=>{
    if(!user||user.divisi==="gudang")return;
    let cancelled=false;
    let seqNotif=0; // (2 Des 2026) hanya hasil muat TERBARU yang dipakai (muat paksa 5 dtk bisa tumpang tindih)
    const fetchNotifCount=async()=>{
      const seq=++seqNotif;
      // (18 Okt 2026, audit K5) error dicek - gagal baca = angka badge LAMA dipertahankan (bukan jadi 0
      // diam-diam), item lewat helper bersama: urut stabil + per potongan 200 id.
      const{data:perms,error:permErr}=await supabase.from("permintaan").select("id,dilihat_operator,jenis,created_at")
        .eq("divisi",user.divisi)
        .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
      if(permErr){console.error("[notif permintaan] gagal baca permintaan:",permErr);return;}
      if(!perms||perms.length===0){if(!cancelled&&seq===seqNotif){setNotifCount(0);setNotifTargets([]);}return;}
      const permIds=perms.map((p:any)=>p.id);
      const permMap:Record<number,any>={};
      perms.forEach((p:any)=>{permMap[p.id]=p;});
      // Paginasi (2 Sep 2026, ketemu pas audit) - permIds bisa sampai 100 permintaan (limit di
      // atas), kalau tiap permintaan punya banyak item total bisa >1000 baris & kepotong diam-diam
      // tanpa .range() (persis bug renhar/komponen_master yang sudah kejadian sebelumnya di app
      // ini) - badge notif jadi under-count.
      let items:any[]=[];
      // "pending"/"menunggu_admin" (7 Sep 2026, fitur approval admin) SAMA-SAMA dikecualikan -
      // keduanya cuma antre (Gudang/admin belum proses), belum ada apa pun yang operator perlu
      // tindak lanjuti. Kalau cuma exclude "pending" doang, item menunggu_admin lolos filter dan
      // salah kena tandai "butuh perhatian" padahal cuma antre giliran admin.
      try{
        items=await bacaSemuaPerPotongan(permIds,(bagian,dari,sampai)=>supabase.from("permintaan_item").select("id,permintaan_id,status,dilihat_operator,sudah_diambil,is_hutang")
          .not("status","in","(pending,menunggu_admin)").in("permintaan_id",bagian).order("id").range(dari,sampai));
      }catch(e){console.error("[notif permintaan] gagal baca item:",e);return;}
      // is_hutang dikecualikan (7 Sep 2026) - item hutang punya tab & render terpisah
      // (PermintaanView.tsx fetchRiwayat juga eq is_hutang=false), kalau item hutang ikut jadi
      // alasan notifikasi, card yang di-highlight jadi kelihatan kosong/gak ada yang perlu
      // dikonfirmasi di dalamnya (item-nya render di tab Hutang, bukan di card yang di-highlight).
      const needsAttention=items.filter((it:any)=>!it.is_hutang&&(!it.dilihat_operator||(it.status==="submit"&&!it.sudah_diambil)));
      const targetIds=[...new Set(needsAttention.map((it:any)=>it.permintaan_id))];
      if(!cancelled&&seq===seqNotif){
        setNotifCount(targetIds.length);
        setNotifTargets(targetIds.map(id=>({id,jenis:permMap[id]?.jenis,tanggal:tanggalLokalDari(permMap[id]?.created_at) /* (18 Okt 2026) sama dgn filter Riwayat (WIB) */})));
      }
    };
    fetchNotifCount();
    // (2 Des 2026, "memuat terus") event permintaan seluruh pabrik digabung per semburan (lib/jedaGabung) - dulu tiap event
    // langsung 2 query di SETIAP HP. Isi lencana & daftar target navigasi tidak berubah.
    const jeda=buatJedaGabung(fetchNotifCount);
    const pantau=pantauStatusKanal(()=>jeda.panggil()); // tersambung ULANG / setelah gagal -> muat ulang
    const ch=supabase.channel(namaKanalUnik("realtime-operator-notif-"+user.id)) // nama unik: lihat lib/jedaGabung
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},()=>jeda.panggil())
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan"},()=>jeda.panggil())
      .subscribe((status:string)=>pantau.status(status));
    return()=>{cancelled=true;pantau.lepas();jeda.batal();supabase.removeChannel(ch);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[user?.id,user?.divisi]);

  // Ikon tile = NAMA ikon Tabler (sejak 4cc24bc, 29 Agu 2026), bukan emoji - dulu disambung sebagai teks sehingga header
  // mencetak "alert-triangle Kendala", "history Riwayat", dst. Sekarang ikon dirender sebagai <i className="ti ti-...">.
  const headerSubtitle=selectedTile?<><i className={`ti ti-${selectedTile.icon}`} style={{fontSize:13,verticalAlign:"-2px",marginRight:4}} aria-hidden="true"/>{selectedTile.label}</>:null;

  // Banner ajakan aktifkan push notification pengingat Maintenance Rutin - subscribe di-key ke
  // `divisi` (bukan per-orang, device login pakai password bersama per sub-bagian). Cuma muncul
  // sekali per device (localStorage) kalau browser dukung & izin belum diputuskan.
  const PUSH_BANNER_KEY="vista_pekerja_push_banner_dismissed";
  const [showPushBanner,setShowPushBanner]=useState(false);
  const [pushLoading,setPushLoading]=useState(false);
  useEffect(()=>{
    if(!user)return;
    if(!isPushSupported())return;
    if(localStorage.getItem(PUSH_BANNER_KEY))return;
    if(getPushPermissionState()==="default")setShowPushBanner(true);
  },[user]);
  const aktifkanPush=async()=>{
    if(!user?.divisi)return;
    setPushLoading(true);
    const res=await subscribeToPush(user.divisi);
    setPushLoading(false);
    setShowPushBanner(false);
    localStorage.setItem(PUSH_BANNER_KEY,"1");
    if(!res.success)alert("Gagal aktifkan notifikasi: "+(res.error||"unknown error"));
  };
  const tutupPushBanner=()=>{
    setShowPushBanner(false);
    localStorage.setItem(PUSH_BANNER_KEY,"1");
  };

  // Session di-cache penuh di localStorage pas login, gak ada expiry - kalau admin ubah
  // divisi/sub_bagian/nama operator ini dari Vista Teknik pas app-nya masih kebuka, sesi lama
  // bakal nyangkut sampai logout-login manual. Dengerin perubahan row operator_users-nya sendiri
  // biar role ke-refresh live tanpa perlu logout.
  useEffect(()=>{
    if(!user?.id)return;
    const ch=supabase.channel("realtime-operator-session-"+user.id)
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"operator_users",filter:"id=eq."+user.id},(payload:any)=>{
        const fresh={...payload.new,name:payload.new.nama};
        setUser(fresh);
        try{localStorage.setItem("vista_pekerja_session",JSON.stringify(fresh));}catch{}
      })
      .subscribe();
    return()=>{supabase.removeChannel(ch);};
  },[user?.id]);

  // (14 Nov 2026, logo JRENG Tahap 5) halaman "Masuk ke Aplikasi" (LandingPage) diganti animasi masuk otomatis di main.tsx
  // (AnimasiMasuk, lapisan di atas aplikasi). page "landing" kini = belum masuk -> langsung ke Login di bawah.
  if(!user) return <Login onLogin={(u:any)=>{
    setUser(u);
    try{localStorage.setItem("vista_pekerja_session",JSON.stringify(u));}catch{}
    setPage("app");
  }}/>;

  const doLogout=()=>{if(window.confirm("Keluar dari aplikasi?")){setUser(null);try{localStorage.removeItem("vista_pekerja_session");localStorage.removeItem("vista_pekerja_selected_menu");}catch{}setPage("landing");}};

  const namaOperator=user.nama||user.name||"Operator";
  const jamText=jamSekarang.toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const tanggalText=jamSekarang.toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long"});
  const divisiText=user.sub_bagian||cfg?.label;
  // Beranda (grid menu) menampilkan nama & divisi di kartu sambutan; halaman lain tetap di baris status header.
  const diBeranda=activeBottomTab==="beranda"&&!selectedMenu&&!(isOperatorDivisi&&!gateShiftSet);
  const bukaNotifPermintaan=()=>{setActiveBottomTab("beranda");setSelectedMenu("permintaan");setPermintaanNavTarget(notifTargets);};

  return(
    <div style={{minHeight:"100vh",background:"#f1f5f9"}}>
      <style>{GCss}</style>
      {(hasNewVersion||hasDateRolled)&&(
        <div style={{position:"fixed",top:0,left:0,right:0,zIndex:10000,background:"#1e293b",color:"#fff",
          display:"flex",alignItems:"center",justifyContent:"center",gap:12,padding:"8px 16px",fontSize:12.5,flexWrap:"wrap" as const,textAlign:"center" as const}}>
          <span>{hasNewVersion?"🔄 Ada versi baru aplikasi ini - halaman kamu masih pakai versi lama, muat ulang biar gak kejadian bug lama muncul lagi.":"📅 Tanggal sudah berganti ke hari baru - halaman ini dibuka dari kemarin, muat ulang biar progress yang disimpan pakai tanggal yang benar."}</span>
          <button onClick={()=>{muatUlangBersih();}}
            style={{padding:"5px 14px",borderRadius:7,border:"none",background:"#fff",color:"#1e293b",fontWeight:700,fontSize:12,cursor:"pointer",fontFamily:"inherit",flexShrink:0}}>
            Muat Ulang
          </button>
        </div>
      )}
      <WoEngineeringBanner akun={user?.username?`pekerja:${user.username}`:null} topOffset={(hasNewVersion||hasDateRolled)?40:0}/>
      <div style={{display:"flex",flexDirection:"column",minHeight:"100vh"}}>
        {/* Divisi "gudang" punya header sendiri (lihat GudangHeader di GudangHome.tsx) - header
            global di bawah ini SENGAJA dilewati buat gudang, sama persis pola bottom-nav yang
            udah lebih dulu dikecualikan (lihat "user.divisi!=='gudang'" di bawah). Header global
            ini TETAP dipakai apa adanya buat semua divisi lain - gak diubah sama sekali. */}
        {user.divisi!=="gudang"&&(
          <HeaderOperator jamText={jamText} tanggalText={tanggalText} notifCount={notifCount} pengingatBaru={pengingat.belumKartu.length} onLonceng={pengingat.aktif?bukaLaciPengingat:bukaNotifPermintaan}>
            {headerSubtitle&&<div className="bop-hal">{headerSubtitle}</div>}
            <KoneksiBadge/>
            <AntreanBadge/>
            {!diBeranda&&<span className="bop-chip-status">{cfg?.icon} {namaOperator} · {divisiText}</span>}
            {isOperatorDivisi&&gateShiftSet&&(
              <button type="button" className="bop-chip-shift" onClick={()=>setGantiShiftBuka(true)} aria-haspopup="dialog"
                aria-label={shiftAktif?`Shift ${shiftAktif} - ketuk untuk mengganti shift`:"Pilih shift hari ini"}>
                <span className="bop-chip-shift-teks">🕐 {shiftAktif?`Shift ${shiftAktif}`:"Pilih shift"}{ketHariKerja}</span>
                <span className="bop-chip-shift-ganti" aria-hidden="true">Ganti ▾</span>
              </button>
            )}
            <div style={{flex:1}}/>
            {isOperatorDivisi&&(
              <button onClick={toggleViewMode} className="bop-status-btn" title={viewMode==="desktop"?"Ganti ke tampilan Mobile":"Ganti ke tampilan Desktop"}>
                {viewMode==="desktop"?"📱":"🖥️"}
              </button>
            )}
            <button onClick={()=>{muatUlangBersih();}} className="bop-status-btn" title="Refresh">🔄</button>
          </HeaderOperator>
        )}
        {pengingat.bannerKartu&&<BannerPengingat kartu={pengingat.bannerKartu} lebih={pengingat.belumKartu.length-1} onBuka={bukaKartuPengingat} onLihatSemua={bukaLaciPengingat} onTutup={pengingat.tutupBanner}/>}
        {laciPengingat&&pengingat.aktif&&<LaciPengingat kartu={pengingat.kartu} notifCount={notifCount} onTutup={tutupLaciPengingat} onBuka={bukaKartuPengingat}
          onBukaPermintaan={()=>{setLaciPengingat(false);bukaNotifPermintaan();}} onTandaiSemua={()=>tandaiPengingat(pengingat.belumKartu.flatMap(k=>k.ids))}/>}
        {showPushBanner&&(
          <div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",background:"#eff6ff",borderBottom:"1px solid #bfdbfe"}}>
            <div style={{fontSize:18}}>🔔</div>
            <div style={{flex:1,fontSize:11,color:WARNA.tinta}}>
              <div style={{fontWeight:700,marginBottom:1}}>Aktifkan notifikasi maintenance?</div>
              <div style={{color:"#475569"}}>Dapat pengingat langsung ke device ini kalau ada mesin di divisi {cfg?.label||"ini"} yang jadwal maintenance-nya jatuh tempo.</div>
            </div>
            <button onClick={aktifkanPush} disabled={pushLoading} style={{padding:"7px 14px",borderRadius:8,border:"none",background:WARNA.aksen,color:"#fff",fontSize:11,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>{pushLoading?"...":"Aktifkan"}</button>
            <button onClick={tutupPushBanner} style={{padding:"7px 12px",borderRadius:8,border:"1px solid #cbd5e1",background:"#fff",color:"#64748b",fontSize:11,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap"}}>Nanti</button>
          </div>
        )}
        <div style={{flex:1,overflowY:"auto"}}>
          {perluPilihShift&&!(isOperatorDivisi&&!gateShiftSet)&&<BannerPilihShift wsKey={wsKey} onDipilih={(s)=>{setGateShift(s);setGateShiftSet(true);}}/>}
          {gantiShiftBuka&&isOperatorDivisi&&gateShiftSet&&<GantiShiftSheet user={user} wsKey={wsKey} shiftKini={shiftAktif??gateShift} wajibPilih={!shiftAktif} onTutup={()=>setGantiShiftBuka(false)}/>}
          {user.divisi==="gudang"?<GudangHome user={user} onLogout={doLogout}/>
            :activeBottomTab==="proses"?<ProsesAktifView user={user} tahapPasangKomponen={komponenPasangTugas?.tahap||null}/>
            :activeBottomTab==="jadwal"?<JadwalPengirimanView/>
            :activeBottomTab==="akun"?<AkunView user={user} isTimerDivisi={!!isOperatorDivisi} proses={prosesRiwayat} onLogout={doLogout}
              notifCount={notifCount} onBukaPermintaan={bukaNotifPermintaan}/>
            :isOperatorDivisi&&!gateShiftSet?(
              <div style={{padding:20,maxWidth:420,margin:"0 auto"}} className="fi">
                <div style={{background:"#fff",borderRadius:18,padding:20,boxShadow:"0 4px 14px #00000014"}}>
                  <div style={{fontWeight:800,fontSize:15,color:"#1e293b",marginBottom:2}}>Setup sesi kerja</div>
                  <div style={{fontSize:12,color:"#64748b",marginBottom:16}}>Pilih shift kerja Anda hari ini · Hari kerja: {labelHariKerja(tanggalSesiKerja())}</div>
                  <div style={{display:"flex",gap:10,marginBottom:16}}>
                    {["1","2"].map(s=>(
                      <button key={s} onClick={()=>setGateShift(s)}
                        style={{flex:1,padding:"14px",borderRadius:12,border:`2px solid ${gateShift===s?WARNA.aksen:"#e2e8f0"}`,
                          background:gateShift===s?WARNA.aksen+"18":"#f8fafc",color:gateShift===s?WARNA.aksenTeks:"#64748b",
                          cursor:"pointer",fontWeight:800,fontSize:16,transition:"all .15s",fontFamily:"inherit"}}>
                        Shift {s}
                      </button>
                    ))}
                  </div>
                  <button onClick={mulaiKerja} style={{width:"100%",padding:13,fontSize:15,fontWeight:700,color:"#fff",
                    background:WARNA.aksen,border:"none",borderRadius:10,cursor:"pointer",fontFamily:"inherit"}}>
                    Mulai Kerja →
                  </button>
                </div>
              </div>
            )
            :!selectedMenu?(
              <BerandaOperator nama={namaOperator} divisiLabel={divisiText} divisiIkon={cfg?.icon} menu={menuTiles} onPilihMenu={setSelectedMenu}
                onBukaJadwal={bukaJadwalPengiriman} onBukaPermintaan={bukaMenuPermintaan}/>
            ):(
              <>
                <div style={{padding:"12px 16px 0"}}>
                  <button onClick={()=>{
                    const handled=backHandlerRef.current?.();
                    if(!handled)setSelectedMenu(null);
                  }} style={{display:"flex",alignItems:"center",gap:6,
                    background:"#fff",border:`1px solid ${WARNA.aksen}30`,borderRadius:10,padding:"8px 14px",
                    fontSize:12,fontWeight:700,color:WARNA.aksen,cursor:"pointer",boxShadow:"0 2px 8px #0000000f",fontFamily:"inherit"}}>
                    <i className="ti ti-arrow-left" style={{fontSize:14}}/> Kembali
                  </button>
                </div>
                {selectedMenu==="kendala"?<KendalaOperator db={supabase} user={user} registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="permintaan"?<PermintaanView user={user} registerBackHandler={registerBackHandler}
                  navTarget={permintaanNavTarget} onNavTargetConsumed={()=>setPermintaanNavTarget(null)}/>
                  :selectedMenu==="arsip"&&arsipSeksi==="qc"?<ArsipQCView registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="arsip"&&arsipSeksi?<ArsipSeksiView seksi={arsipSeksi}/>
                  :selectedMenu==="komponen"&&komponenPasangTugas?<KomponenPasangView user={user} tugas={komponenPasangTugas} registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="riwayat"?<RiwayatKerjaView proses={prosesRiwayat} label={cfg?.label||user.divisi} icon={cfg?.icon||"🕘"} color={cfg?.color||"#d97706"} registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="review"?(bisaReviewPainting?<ReviewPaintingView/>:<ReviewPotongView/>)
                  :selectedMenu==="tambahan"?<KomponenTambahanView user={user} registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="proyekluar"?<ProyekLuarView user={user}/>
                  :selectedMenu==="inventaris"?<InventarisOperatorView user={user} registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="momfat"?<ErrorBoundary label="MOM FAT"><Suspense fallback={<div style={{textAlign:"center",padding:40,color:WARNA.redup}}>Memuat...</div>}><MomFatView user={user} registerBackHandler={registerBackHandler}/></Suspense></ErrorBoundary>
                  :selectedMenu==="wodigital"?<WoDigitalView registerBackHandler={registerBackHandler}/>
                  :selectedMenu==="produksistok"?<ProduksiStokView user={user} registerBackHandler={registerBackHandler}/>
                  :user.divisi==="nameplate"?<NameplateView user={user} registerBackHandler={registerBackHandler}/>
                  :user.divisi==="qc"?<QCChecklistTab user={user} registerBackHandler={registerBackHandler}/>
                  :user.divisi==="komponen"&&user.sub_bagian==="QS"?<KomponenProgressView user={user} tugas={TUGAS_QS} registerBackHandler={registerBackHandler}/>
                  :<OperatorView user={user} viewMode={viewMode} registerBackHandler={registerBackHandler}/>}
              </>
            )}
        </div>
        {/* Bottom nav (29 Agu 2026) - TERPISAH dari grid menu (selectedMenu), gudang dikecualikan
            (punya bottom-nav 5-tab sendiri di GudangHome.tsx, sama pola pengecualian di seluruh
            file ini). "Proses Aktif" cuma muncul buat divisi timer (isOperatorDivisi). */}
        {user.divisi!=="gudang"&&(
          <nav className="bop-nav" aria-label="Navigasi utama">
            {[
              {key:"beranda",label:"Beranda",icon:"home"},
              ...(isOperatorDivisi?[{key:"proses",label:"Proses Aktif",icon:"activity"}]:[]),
              {key:"jadwal",label:"Jadwal Pengiriman",icon:"truck"},
              {key:"akun",label:"Akun",icon:"user"},
            ].map(tab=>(
              <button key={tab.key} type="button" className="bop-nv" aria-current={activeBottomTab===tab.key?"page":undefined} onClick={()=>gantiBottomTab(tab.key as any)}>
                <i className={`ti ti-${tab.icon}`} aria-hidden="true"/>
                {tab.label}
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
