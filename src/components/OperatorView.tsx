import { useState, useMemo, useEffect, useRef } from "react";
import { labelDurasiTimer } from "../lib/timerHelpers";
import { supabase } from "../lib/supabase";
import { bacaSemuaHalaman } from "../lib/bacaSemua";
import { PANEL_TYPES, PCT_STEPS, QTY_DIVISI, PROSES_COLOR, PRIORITAS_COLOR, DIVISI_CONFIG, QC_ITEMS, BUSBAR_KOMPONEN_VALID } from "../lib/panelTypes";
import { getLocalDateStr, TODAY, addDays, fmtDate, fmtShort } from "../lib/dateHelpers";
import { withRetry, alertGagalSimpan, klasifikasiErrorSimpan, ringkasAlasanGagal, type RefSimpan } from "../lib/koneksi";
import { namaKanalUnik, pantauStatusKanal } from "../lib/jedaGabung";
import { tutupTimerKomponenSelesai, hentikanTimerKomponenHari, SEMUA_TAHAP } from "../lib/tutupTimerKomponen";
import { PROSES_KUNCI_MULAI, cekMulaiWiring, pesanMulaiDitolak } from "../lib/kunciMulaiWiring";
// (Rilis B1, 30 Des 2026) tanda "tidak diperlukan" admin - semua di balik FITUR_TIDAK_DIPERLUKAN (flag Vite, default mati)
import { FITUR_TIDAK_DIPERLUKAN, PROSES_TANDA_OPERATOR, PESAN_TANDA_BELUM_TERMUAT, PESAN_SEMUA_BERTANDA, keadaanBarisTugas, kodeBertandaOperator, adaTimerBerjalanKode, tahapTimerBerjalan, periksaMulaiTanda, pesanTandaDitolak } from "../lib/tandaOperator";
import { kodeDikecualikan, petaDikecualikanGlobal } from "../lib/kodeDikecualikan";
import { muatKodeDikecualikanTerurut } from "../lib/muatKodeDikecualikan";
import { useVersiDikecualikan } from "../lib/useVersiDikecualikan";
import { KartuTidakDiperlukan } from "./KartuTidakDiperlukan";
import { hariKerjaWib } from "../lib/tanggalWib";
import { insertTimerKerja, bacaShiftSesi, tanggalSesiKerja, tahanTimerBaru, EVENT_SESI_SHIFT, tetapkanShift } from "../lib/timerShift";
import { WARNA } from "../lib/warnaTema";
import { catatPersenTimerBusbar } from "../lib/persenTimerBusbar";
import { saringTimerKartu, timerMilikKartu } from "../lib/timerKartu";
import { daftarOperatorHarian, LABEL_STATUS_OPERATOR, labelMenit } from "../lib/operatorHarian";
import { menitSesiBerjalan, menitHariKerja } from "../lib/durasiTimer";
import { catatCheckpoint } from "../lib/catatCheckpoint";
import { bersihkanJadwalWiringSelesai } from "../lib/jadwalWiring";
import { tambahAntrean, bacaAntrean, gagalKarenaKoneksi, EVENT_HASIL_ANTREAN, type HasilKirim } from "../lib/antreanSimpan";
import { mergePanelChecklistDalam } from "../lib/checklistHelpers";
import { upsertComponentProcessProgress } from "../lib/componentProcessProgress";
import { laporError } from "../lib/laporError";
import {
  timerKey, BUSBAR_TAHAP_LABEL, BUSBAR_TAHAP_ICON, BUSBAR_URUTAN_TAHAP_LENGKAP,
  getUrutanTahapBusbar, hitungProgressBusbarGabungan, getFlatOperatorIds, getProgressOnDate, selesaiSebelumTanggal,
  daftarKoreksiRiwayat, entriRiwayatAktif, sudahDisimpan100Pada,
  getLatestProgress, getFirstCompletionDate, pColor, pBg, renderNamaKomponen,
  computeProsesStatus, alasanNotYet, petaStatusDenganTanda, relevanStatusDenganTanda, computeBusbarTahapStatus, getBusbarCapTahap, getRelevantProsesForKode, getBestProgressMap, type ProsesStatus,
  isKomponenTahapPasang, getUrutanCap, maxQtyUntukPct, getUrutanFloor, minQtyUntukPct, muatAturanUrutan, prosesMekanikBertanda,
} from "../lib/panelHelpers";
import { STATUS_TUGAS_NP } from "../lib/progressHelpers";
import { Badge, Card, Lbl, Inp, Btn } from "./ui/Primitives";
import { WoUrgentBanner } from "./WoUrgentBanner";
import { getUrgencyBadge, targetTerdekat, urutkanKartuMendesak, type UrgensiDeadline } from "../lib/urgensiDeadline";

// Warna status pipeline (readiness per-komponen, dari computeProsesStatus) - cermin dari
// STATUS_PIPELINE_STYLE di RencanaHarian.tsx Vista Teknik, biar konsisten dilihat operator vs admin.
const STATUS_PIPELINE_STYLE:Record<ProsesStatus,{bg:string,color:string,border:string}>={
  "NOT YET":{bg:"#f1f5f9",color:"#64748b",border:"#e2e8f0"},
  "TO DO":{bg:"#eff6ff",color:"#2563eb",border:"#bfdbfe"},
  "IN PROGRESS":{bg:"#fffbeb",color:"#d97706",border:"#fde68a"},
  "DONE":{bg:"#f0fdf4",color:"#16a34a",border:"#bbf7d0"},
};
const STATUS_PIPELINE_LABEL:Record<ProsesStatus,string>={
  "NOT YET":"Not Yet","TO DO":"To Do","IN PROGRESS":"In Progress","DONE":"Done",
};
// Badge baris terkunci (isRowLocked) di popup pilih komponen/panel - sama gaya dgn badge status
// pipeline di kartu, biar operator lihat SEBELUM collect kalau komponen ini belum boleh dikerjakan.
function BadgeNotYetPopup({terkumpul,alasan}:{terkumpul:boolean,alasan?:string|null}){
  const st=STATUS_PIPELINE_STYLE["NOT YET"];
  return(
    <>
      <span style={{fontSize:9,fontWeight:700,background:st.bg,color:st.color,border:`1px solid ${st.border}`,borderRadius:6,padding:"1px 6px"}}>
        {STATUS_PIPELINE_LABEL["NOT YET"]}
      </span>
      {alasan&&<span style={{fontSize:9.5,color:WARNA.redup,fontWeight:600}}>{alasan}</span>}
      {terkumpul&&<span style={{fontSize:9,color:"#dc2626",fontWeight:600}}>hapus centang untuk mengeluarkan</span>}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// OPERATOR VIEW - dipisah dari App.tsx (Sprint 6, komponen terbesar ~3700 baris)
// ─────────────────────────────────────────────────────────────────────────────
export function OperatorView({user,viewMode,registerBackHandler}:any){
  void viewMode; // dipake nanti buat render mobile vs desktop
  const wsKey=`vista_pekerja_ws_${user.divisi}_${user.sub_bagian||""}_${user.id||user.username||user.nama||""}`;
  // Kalau app dibuka/reload jam 00:00-06:59 DAN sesi kerja sebelumnya (localStorage) tercatat
  // shift 2 di tanggal KEMARIN (belum ganti hari), hari kerja-nya tetap dianggap kemarin -
  // biar shift 2 yang kerja lewat tengah malam (HP di-lock/di-background OS lalu reload) gak
  // ke-hitung sebagai hari baru di Rencana Harian.
  const hariKerjaAwal=(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(wsKey)||"{}");
      const jamSekarang=new Date().getHours();
      const kemarin=addDays(TODAY,-1);
      if(jamSekarang<7&&saved.shift==="2"&&saved.tanggal===kemarin)return kemarin;
    }catch{}
    return TODAY;
  })();
  const [viewDate,setViewDate]=useState(hariKerjaAwal);
  const [bomPanelTypes,setBomPanelTypes]=useState<any>({});
  useEffect(()=>{
    // (15 Okt 2026, audit paginasi) bom_master dibaca semua halaman + semua hasil dicek. Gagal = konfigurasi
    // komponen lama/statis tetap dipakai (tidak diganti data setengah).
    Promise.all([
      bacaSemuaHalaman((dari,sampai)=>supabase.from("bom_master").select("*").order("id").range(dari,sampai)),
      supabase.from("panel_type_meta").select("*"),
      supabase.from("panel_wp_meta").select("*"),
    ]).then(([bomRows,typeMetaRes,wpMetaRes]:any)=>{
      if(typeMetaRes.error||wpMetaRes.error){console.error("[Operator] gagal memuat meta jenis panel:",typeMetaRes.error||wpMetaRes.error);return;}
      const data=bomRows;
      if(!data||data.length===0)return;
      const grouped:any={};
      data.forEach((b:any)=>{
        if(!grouped[b.tipe_panel])grouped[b.tipe_panel]={};
        if(!grouped[b.tipe_panel][b.wp])grouped[b.tipe_panel][b.wp]=[];
        grouped[b.tipe_panel][b.wp].push({kode:b.kode_komponen,nama:b.nama_komponen,urutan:b.urutan});
      });
      const result:any={};
      Object.entries(grouped).forEach(([tipe,wpMap]:any)=>{
        const origCfg=(PANEL_TYPES as any)[tipe];
        if(origCfg){
          // Tipe udah dikenal config statis - perilaku lama, cuma refresh nama/kode komponen tiap WP.
          const wps=origCfg.wps.map((origWp:any)=>{
            const items=(wpMap[origWp.wp]||[]).sort((a:any,b:any)=>String(a.kode).localeCompare(String(b.kode),undefined,{numeric:true}));
            return{...origWp,items:items.length>0?items:origWp.items};
          });
          result[tipe]={...origCfg,wps};
          return;
        }
        // Tipe BARU yang belum pernah ditambahin ke PANEL_TYPES statis (mis. WM_SS) - dulu ke-skip
        // total di sini gara-gara origCfg undefined, jadi panel tipe ini invisible di app operator
        // sama sekali (task-nya gak pernah muncul walau udah dijadwalkan & dirilis beres di Vista
        // Teknik). Sekarang bangun config-nya langsung dari bom_master+panel_type_meta+
        // panel_wp_meta - sama persis pola buildPanelTypesFromBom yang udah kepake di Vista Teknik.
        const typeMeta=(typeMetaRes.data||[]).find((m:any)=>m.tipe_panel===tipe);
        const wpMetas=(wpMetaRes.data||[]).filter((m:any)=>m.tipe_panel===tipe).slice().sort((a:any,b:any)=>String(a.wp).localeCompare(String(b.wp)));
        if(wpMetas.length===0)return;
        const wps=wpMetas.map((wpMeta:any)=>{
          const items=(wpMap[wpMeta.wp]||[]).slice().sort((a:any,b:any)=>{
            const ua=Number(a.urutan)||0,ub=Number(b.urutan)||0;
            if(ua!==ub)return ua-ub;
            return String(a.kode).localeCompare(String(b.kode),undefined,{numeric:true});
          }).map((it:any)=>({kode:it.kode,nama:it.nama}));
          return{wp:wpMeta.wp,color:wpMeta.color,range:wpMeta.range_label,items};
        });
        result[tipe]={label:typeMeta?.label||tipe,wps};
      });
      setBomPanelTypes(result);
    }).catch((err:any)=>{console.error("[Operator] gagal memuat Master Data BOM (dipakai konfigurasi lama):",err);});
  },[]);
  // BUG FIX (7 Agu 2026): status pipeline (computeProsesStatus) butuh tau proses APA AJA yang
  // relevan buat kode+tipe_panel ini, biar gak nge-gate ke proses yang gak relevan (progress-nya
  // permanen 0 walau kerjaan sebenernya udah lanjut). Sumbernya bom_proses_relevan - tabel sama
  // yang dipakai wizard BOM di Vista Teknik (KapasitasPekerjaanTab) buat nentuin kolom "-" di
  // Detail Progres. Di-fetch sekali di sini (lokal, gak ada infra global-state di repo ini) -
  // pola sama kayak fetch bom_master/panel_type_meta/panel_wp_meta di atas.
  const [prosesRelevanSet,setProsesRelevanSet]=useState<Set<string>>(new Set());
  const [prosesRelevanHasMapping,setProsesRelevanHasMapping]=useState<Set<string>>(new Set());
  // prosesRelevanLoaded (29 Sep 2026) - true HANYA kalau bom_proses_relevan kebaca LENGKAP. Dipakai
  // gerbang pembatas cap Mekanik (capQtyMekanik): data kosong/terpotong bikin skip-case hilang ->
  // pembatas bisa lebih ketat dari trigger DB & nge-blok operator keliru. Gagal/belum kebaca ->
  // pembatas layar mati, server (trigger) tetap jadi penjaga + pesan jujur dari alertGagalSimpan.
  const [prosesRelevanLoaded,setProsesRelevanLoaded]=useState(false);
  useEffect(()=>{
    (async()=>{
      // FIX (29 Sep 2026) - dulu 1x select tanpa .range() & tanpa cek error (aturan A.1/A.2) -
      // tabel ini tumbuh tiap BOM baru (584 baris per 29 Sep), lewat 1000 bakal kepotong diam-diam.
      const rows:any[]=[];
      let from=0;
      let gagal=false;
      for(;;){
        const{data,error}=await supabase.from("bom_proses_relevan").select("*")
          .order("kode_komponen").order("tipe_panel").order("jenis_pekerjaan").range(from,from+999);
        if(error){console.error("Gagal memuat bom_proses_relevan:",error);gagal=true;break;}
        rows.push(...(data||[]));
        if(!data||data.length<1000)break;
        from+=1000;
      }
      const relevanSet=new Set<string>();
      const hasMappingSet=new Set<string>();
      rows.forEach((r:any)=>{
        relevanSet.add(r.kode_komponen+"|"+r.tipe_panel+"|"+r.jenis_pekerjaan);
        hasMappingSet.add(r.kode_komponen+"|"+r.tipe_panel);
      });
      // (22 Okt 2026) aturan kunci urutan (tabel urutan_proses) dimuat di sini juga - cap hanya aktif kalau KEDUANYA
      // terbaca lengkap (gerbang prosesRelevanLoaded). Gagal muat aturan = cap urutan mati (server tetap menolak).
      const okAturan=await muatAturanUrutan(supabase);
      if(!okAturan)laporError('supabase_error',{message:'gagal memuat urutan_proses (cap qty urutan dimatikan sementara)'},{aksi:'muat urutan_proses'});
      setProsesRelevanSet(relevanSet);
      setProsesRelevanHasMapping(hasMappingSet);
      setProsesRelevanLoaded(!gagal);
    })();
  },[]);
  // Fetch+realtime arsip Pasang Komponen (buat badge "Sudah di arsip") DIHAPUS dari sini (7 Agu
  // 2026) - progress Pasang Komponen (termasuk archive-nya) full pindah ke tab "Komponen"
  // terpisah (KomponenPasangView.tsx), gak lagi ditampilkan/diedit dari OperatorView.
  const getEffCfg=(tipe:string)=>(bomPanelTypes?.[tipe]?.wps?.length>0)?bomPanelTypes[tipe]:(PANEL_TYPES as any)[tipe];
  const [shift,setShift]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(wsKey)||"{}");
      return saved.tanggal===tanggalSesiKerja()&&saved.shift?saved.shift:"1";
    }catch{return "1";}
  });
  const [shiftSet,setShiftSet]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(wsKey)||"{}");
      return saved.tanggal===tanggalSesiKerja()?!!saved.shiftSet:false;
    }catch{return false;}
  });
  // Tanggal sesi shift (12 Nov 2026, opsi A - lib/timerShift): hari kerja WIB saat shift dipilih; TIDAK ikut berganti
  // sendiri (dulu efek di bawah menulis tanggal hari baru + shift lama -> shift kemarin tersimpan di timer hari ini).
  const [tanggalSesi,setTanggalSesi]=useState(()=>tanggalSesiKerja());
  const tanggalSesiRef=useRef(tanggalSesi);
  useEffect(()=>{tanggalSesiRef.current=tanggalSesi;},[tanggalSesi]);
  // Konfirmasi setup shift: simpanSesiShift juga mengabari App (chip/banner). Ganti hari kerja saat terbuka TIDAK lagi
  // mengganti layar ini dgn gerbang (keputusan user 12 Nov): App menampilkan BannerPilihShift, startTimer ditahan.
  // (1 Des 2026) lewat tetapkanShift (lib/timerShift, satu jalur dgn chip Beranda & layar setup App): pergantian shift
  // di hari kerja yang sama dicatat ke activity_log "GANTI SHIFT" (dibandingkan dgn shift TERKONFIRMASI, bukan isi
  // localStorage yang ikut ditulis layar setup ini selama pilihan masih di-toggle).
  const bukaGantiShift=()=>setShiftSet(false);
  const mulaiSesiShift=()=>{setTanggalSesi(tanggalSesiKerja());setShiftSet(true);tetapkanShift(supabase,{wsKey,shift:String(shift),jalur:"Tugas Saya",user});};
  useEffect(()=>{
    // Simpan tanggal SESI (hari kerja saat shift dipilih), BUKAN viewDate - viewDate bisa
    // berubah bebas kalau operator navigasi lihat hari lain (tombol prev/next), dan itu gak
    // boleh ikut nimpa/ngerusak status shift sesi kerja yang sebenarnya lagi berjalan.
    try{localStorage.setItem(wsKey,JSON.stringify({tanggal:tanggalSesi,shift,shiftSet}));}catch{}
  },[shift,shiftSet,wsKey,tanggalSesi]);
  useEffect(()=>{
    // localStorage dishare otomatis antar tab SATU browser/device (native), tapi React state di
    // tab lain gak otomatis ke-refresh - kalau operator buka 2 tab & ganti shift di tab A, tab B
    // tetep mikir shift lama sampai reload manual. Dengerin event "storage" bawaan browser (cuma
    // fire di tab LAIN, bukan tab yang nulis sendiri) buat nyamain shift/shiftSet live antar tab.
    // Gak nyentuh viewDate (itu murni navigasi lihat-lihat, bukan status sesi kerja).
    // (12 Nov 2026) + event EVENT_SESI_SHIFT dari tab ini (banner pilih ulang di App).
    const terapkan=(teks:string|null)=>{
      if(!teks)return;
      try{
        const saved=JSON.parse(teks);
        if(saved.tanggal===tanggalSesiKerja()){
          // (12 Nov 2026, tinjauan bug-detector) shift dipilih utk HARI KERJA BARU (banner) -> tampilan ikut ke hari kerja
          // itu, supaya Simpan Progress tidak menulis {tanggal kemarin, shift hari ini} (menimpa entri kemarin).
          if(saved.shiftSet&&saved.tanggal!==tanggalSesiRef.current)setViewDate(saved.tanggal);
          if(saved.shift)setShift(saved.shift);
          setShiftSet(!!saved.shiftSet);
          setTanggalSesi(saved.tanggal);
        }
      }catch{}
    };
    const onStorage=(e:StorageEvent)=>{if(e.key===wsKey)terapkan(e.newValue);};
    const onSesi=()=>{try{terapkan(localStorage.getItem(wsKey));}catch{/* localStorage tidak terbaca: abaikan */}};
    window.addEventListener("storage",onStorage);
    window.addEventListener(EVENT_SESI_SHIFT,onSesi);
    return()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT_SESI_SHIFT,onSesi);};
  },[wsKey]);
  const [lockMsg,setLockMsg]=useState(false);
  const [pernahDikunci,setPernahDikunci]=useState(false);
  const [lockedCells,setLockedCells]=useState<Record<string,boolean>>({});
  const [fProyek,setFProyek]=useState("ALL");
  const [fPanel,setFPanel]=useState("ALL");
  const [statusFilter,setStatusFilter]=useState<"ALL"|ProsesStatus>("ALL");
  const [renhar,setRenhar]=useState<any[]>([]);
  const [panelsMap,setPanelsMap]=useState<Record<number,any>>({});
  // renhar terbaru utk refreshPanelsSilent (dipanggil dari listener visibilitychange yang closure-nya
  // dibuat sekali per viewDate - tanpa ref, daftar panel yang di-refresh bisa basi).
  const renharRef=useRef<any[]>([]);
  useEffect(()=>{renharRef.current=renhar;},[renhar]);
  // Sinkron manual (bukan lewat dependency effect) biar useEffect subscribe realtime renhar
  // gak perlu depend ke panelsMap - kalau iya, channel-nya bakal resubscribe terus-menerus.
  const panelsMapRef=useRef<Record<number,any>>({});
  useEffect(()=>{panelsMapRef.current=panelsMap;},[panelsMap]);
  const [loadingData,setLoadingData]=useState(false);
  const [pekerjaList,setPekerjaList]=useState<any[]>([]);
  const [woTargetMap,setWoTargetMap]=useState<Record<number,string>>({});
  const [komponenInfoMap,setKomponenInfoMap]=useState<Record<string,any>>({});
  const [selectedKomponen,setSelectedKomponen]=useState<Record<string,string[]>>(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(wsKey+"_komp")||"{}");
      return saved.tanggal===TODAY&&saved.data?saved.data:{};
    }catch{return {};}
  });
  useEffect(()=>{
    try{localStorage.setItem(wsKey+"_komp",JSON.stringify({tanggal:TODAY,data:selectedKomponen}));}catch{}
  },[selectedKomponen,wsKey]);
  // Sistem Section (POTONG/RENDAM/PAINTING - lihat simpanSectionPaintingRendam). carryOverPct =
  // snapshot progress SEBELUM collect, dipasang begitu komponen dikonfirmasi collect - biar badge
  // "Lanjutan X%" nunjukin angka BEKU dari section sebelumnya, bukan ikut berubah pas qty diketik
  // ulang di section yang lagi jalan. sectionMulaiMap = timestamp lokal "Mulai" pertama kali buat
  // section yang lagi terbuka (persisted per proses+tanggal, direset begitu section disimpan) -
  // dipakai buat rentang waktu di Tab Review Potong/Painting.
  const [carryOverPct,setCarryOverPct]=useState<Record<string,number>>(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(wsKey+"_carryOverPct")||"{}");
      return saved.tanggal===TODAY&&saved.data?saved.data:{};
    }catch{return {};}
  });
  useEffect(()=>{
    try{localStorage.setItem(wsKey+"_carryOverPct",JSON.stringify({tanggal:TODAY,data:carryOverPct}));}catch{}
  },[carryOverPct,wsKey]);
  const [sectionMulaiMap,setSectionMulaiMap]=useState<Record<string,string>>(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(wsKey+"_sectionMulai")||"{}");
      return saved.tanggal===TODAY&&saved.data?saved.data:{};
    }catch{return {};}
  });
  useEffect(()=>{
    try{localStorage.setItem(wsKey+"_sectionMulai",JSON.stringify({tanggal:TODAY,data:sectionMulaiMap}));}catch{}
  },[sectionMulaiMap,wsKey]);
  const [komponenPopup,setKomponenPopup]=useState<{proses:string,panelId:number}|null>(null);
  const [tempSelectedKomponen,setTempSelectedKomponen]=useState<string[]>([]);
  // Khusus BENDING/STEL mobile: titik awal pilih komponen dibalik jadi Jenis Komponen -> Panel
  // (bukan Panel -> Komponen). Sumber datanya tetap selectedKomponen yang sama persis.
  const [komponenPopupJenis,setKomponenPopupJenis]=useState<{proses:string,namaKomponen:string}|null>(null);
  const [tempSelectedPanelJenis,setTempSelectedPanelJenis]=useState<number[]>([]);
  // Flash "Tersimpan" sesaat di tombol Simpan Progress buat proses yg blm ada feedback visual saat disimpan <100%.
  const [savedFlash,setSavedFlash]=useState<Record<string,boolean>>({});
  // Guard double-submit tombol "Simpan {tahap}" BUSBAR (audit "Gagal Simpan Progress", 1 Sep 2026) -
  // dulu tombol ini gak pernah di-disable selama request jalan, beda dgn tombol Mulai/Selesai yang
  // sudah pakai timerLoading. Karena simpanProgressTahapBusbar bisa makan waktu lama (2 request
  // berurutan, masing2 sampai 3x retry) dan pesan errornya sendiri nyuruh "tekan lagi", operator bisa
  // tap dobel pas request pertama masih jalan - dua panggilan konkuren insert checkpoint log dobel +
  // rebutan lock di row panels yang sama, bikin request yg sebenarnya cuma agak lambat kelewat timeout
  // dan dilaporkan sebagai "koneksi lambat/putus" padahal akarnya race condition di klien.
  const [savingTahap,setSavingTahap]=useState<Record<string,boolean>>({});
  // Proses/tahap BUSBAR yang dipilih di Level 1 (grid Fabrikasi/Plating/Heat-Shrink/Pasang) -
  // null = masih di Level 1 (grid proses). KOREKSI URUTAN NAVIGASI (2 Sep 2026): tadinya pilihan
  // tahap ada DI DALAM tiap kartu komponen (per-row grid+detail) - dipindah jadi state GLOBAL di
  // sini, dipilih SEBELUM masuk ke layar filter/grid-tipe-komponen (yang jadi Level 2, discope
  // ke tahap ini), baru Level 3 (kartu komponen) langsung ke detail 1 tahap tanpa grid lagi.
  const [selectedBusbarTahap,setSelectedBusbarTahap]=useState<string|null>(null);
  // Sub-navigasi MEKANIK (21 Sep 2026) - Potong/Bending/Stel/Finishing digabung jadi 1 login
  // "Mekanik" (subBagianProses.Mekanik=[4 proses], lihat panelTypes.ts), pola grid-kartu Level 1
  // SAMA PERSIS selectedBusbarTahap di atas - null = masih di grid pilihan, terisi = proses itu
  // yang dirender (myProses difilter ke 1 item lewat wrapper di bawah, render per-proses aslinya
  // TIDAK disentuh). isMekanikConsolidated dipakai berkali-kali di bawah.
  const isMekanikConsolidated=user.sub_bagian==="Mekanik";
  const [selectedMekanikProses,setSelectedMekanikProses]=useState<string|null>(null);
  // Navigasi Kembali per-level (7 Sep 2026) - lihat komentar sama di KomponenPasangView.tsx.
  useEffect(()=>{
    registerBackHandler?.(()=>{
      if(selectedBusbarTahap){setSelectedBusbarTahap(null);return true;}
      if(selectedMekanikProses){setSelectedMekanikProses(null);return true;}
      return false;
    });
    return()=>registerBackHandler?.(null);
  },[selectedBusbarTahap,selectedMekanikProses]);
  const PROSES_FLASH_TERSIMPAN=["FINISHING","RENDAM","PAINTING","WIRING CONTROL","WIRING POWER","RAKIT","PASANG KOMPONEN","BUSBAR"];

  // Auto-scroll + highlight kartu accordion begitu popup Konfirmasi ditutup, biar operator
  // langsung lihat hasil konfirmasinya tanpa perlu scroll manual cari sendiri.
  const accordionRefs=useRef<Record<string,HTMLDivElement|null>>({});
  const [highlightGroup,setHighlightGroup]=useState<string|null>(null);
  const scrollDanHighlightGroup=(proses:string,groupKey:string)=>{
    if(!groupKey)return;
    const key=`${proses}_${groupKey}`;
    // Double rAF - nunggu React selesai render & browser selesai paint dulu abis setSelectedKomponen,
    // baru elemen kartunya PASTI ada di DOM sebelum di-scrollIntoView.
    requestAnimationFrame(()=>{
      requestAnimationFrame(()=>{
        const el=accordionRefs.current[key];
        if(!el)return;
        el.scrollIntoView({behavior:"smooth",block:"center"});
        setHighlightGroup(key);
        setTimeout(()=>setHighlightGroup(prev=>prev===key?null:prev),2500);
      });
    });
  };

  const getUrgensi=(woId:number)=>{
    const target=woTargetMap[woId];
    if(!target)return{level:"normal",label:"",hari:null};
    const hari=Math.ceil((new Date(target).getTime()-new Date().getTime())/86400000);
    if(hari<0)return{level:"telat",label:`Telat ${Math.abs(hari)}hr`,hari};
    if(hari<=3)return{level:"mendesak",label:`H-${hari}`,hari};
    if(hari<=7)return{level:"perhatian",label:`H-${hari}`,hari};
    return{level:"normal",label:`H-${hari}`,hari};
  };
  const [operatorModal,setOperatorModal]=useState<any>(null);
  const [terakhirKerjaPekerjaId,setTerakhirKerjaPekerjaId]=useState<number|null>(null);

  useEffect(()=>{
    if(!operatorModal){setTerakhirKerjaPekerjaId(null);return;}
    const task=renhar.find((r:any)=>r.id===operatorModal.taskId);
    if(!task){setTerakhirKerjaPekerjaId(null);return;}
    const panelId=task.panel_id||task.panelId;
    supabase.from("fcs_timer_kerja").select("pekerja_id,mulai")
      .eq("panel_id",panelId).eq("kode_komponen",operatorModal.kode).eq("proses",task.proses)
      .order("mulai",{ascending:false}).limit(1).then(({data})=>{
        setTerakhirKerjaPekerjaId(data&&data.length>0?data[0].pekerja_id:null);
      });
  },[operatorModal]);
  const [timerAktif,setTimerAktif]=useState<Record<string,any>>({});

  // Reminder timer kerja yang udah lama jalan tanpa update progress (dikirim server-side lewat
  // cron timer-reminder-check tiap 30 menit ke fcs_notifikasi tipe='timer_reminder') - routing
  // ke device yang tepat dilakukan DI SINI (client), bukan di server, karena satu device/tablet
  // divisi bisa dipakai bareng beberapa pekerja_id (operator "pilih sendiri di tablet") - jadi
  // yang relevan buat ditampilin adalah SEMUA reminder yang proses-nya masuk divisi/sub_bagian
  // sesi ini, bukan cocokin ke satu pekerja_id spesifik. Non-blocking (poin #4) - cuma banner
  // kecil yang bisa diabaikan, bukan modal wajib direspon.
  const prosesTermasukDivisi=(proses:string,divisi:string):boolean=>{
    const dcfg=DIVISI_CONFIG[divisi];
    if(!dcfg)return false;
    if(dcfg.proses&&dcfg.proses.includes(proses))return true;
    if(dcfg.subBagianProses)return Object.values(dcfg.subBagianProses).some((arr:any)=>arr.includes(proses));
    return false;
  };
  const [timerReminders,setTimerReminders]=useState<any[]>([]);
  useEffect(()=>{
    const fetchReminders=async()=>{
      const{data}=await supabase.from("fcs_notifikasi").select("*").eq("tipe","timer_reminder").eq("dibaca",false).order("created_at",{ascending:false});
      setTimerReminders((data||[]).filter((n:any)=>prosesTermasukDivisi(n.proses,user.divisi)));
    };
    fetchReminders();
    const ch=supabase.channel("realtime-timer-reminder-"+user.divisi)
      .on("postgres_changes",{event:"*",schema:"public",table:"fcs_notifikasi",filter:"tipe=eq.timer_reminder"},fetchReminders)
      .subscribe();
    return()=>{supabase.removeChannel(ch);};
  },[user.divisi]);

  const dismissReminder=async(id:number)=>{
    setTimerReminders(prev=>prev.filter(r=>r.id!==id)); // optimistic, non-blocking
    await supabase.from("fcs_notifikasi").update({dibaca:true}).eq("id",id);
  };
  // "Selesai, saya lupa matikan" - operasi inti SAMA PERSIS kayak stopTimer() (update `selesai`
  // by id, progress terakhir yang tercatat gak disentuh sama sekali) - dipanggil langsung by
  // timer_id (bukan lewat state timerAktif lokal, karena reminder ini bisa muncul buat timer
  // yang kartunya lagi gak ke-load di state saat ini) - tapi TETAP sinkronin timerAktif kalau
  // kebetulan key-nya lagi ke-load, biar UI kartu yang lagi kebuka gak nunjukin timer aktif palsu.
  // AUDIT FIX (7 Agu 2026): sebelumnya TANPA retry & TANPA cek error - kalau update gagal
  // (network drop/timeout), reminder tetap di-dismiss & state lokal tetap dianggap "selesai"
  // secara optimistic walau row di DB tetap selesai=NULL - ini salah satu jalur ghost timer yang
  // paling gak kelihatan (operator gak pernah tau timer-nya sebenarnya masih nyangkut). Sekarang
  // dibungkus withRetry + cek error, SAMA PERSIS pola stopTimer() - reminder cuma di-dismiss kalau
  // update beneran sukses.
  const selesaikanDariReminder=async(reminder:any)=>{
    try{
      const{error}=await withRetry(()=>supabase.from("fcs_timer_kerja").update({selesai:new Date().toISOString()}).eq("id",reminder.timer_id).is("selesai",null));
      if(error){
        alertGagalSimpan(error,`Selesai-in timer dari reminder ${reminder.timer_id}`,{aksi:"selesai-in timer",catatanServer:"Laporkan ke admin beserta pesan ini."});
        return;
      }
      const key=timerKey(reminder.panel_id,reminder.kode_komponen,reminder.proses,reminder.pekerja_id);
      setTimerAktif(prev=>{const n={...prev};delete n[key];return n;});
      await dismissReminder(reminder.id);
    }catch(err:any){
      // (29 Sep 2026) dulu selalu "koneksi bermasalah" - sekarang lewat helper bersama
      // (klasifikasi server/koneksi + console.error), sama semua jalur simpan lain.
      alertGagalSimpan(err,`Selesai-in timer dari reminder ${reminder.timer_id}`,{aksi:"selesai-in timer",ulangi:"tombol itu",catatanServer:"Laporkan ke admin beserta pesan ini."});
    }
  };

  const [timerPernahMulai,setTimerPernahMulai]=useState<Record<string,boolean>>({});
  const [timerSelesaiHariIni,setTimerSelesaiHariIni]=useState<Record<string,boolean>>({});
  // (22 Okt 2026, operator harian) SEMUA baris timer bertanggal viewDate (milik siapa pun) - sumber daftar pengerja
  // kartu (lib/operatorHarian, sama dgn Rencana Harian admin). Diisi refreshTimerData & refreshTimerKey.
  // (7 Nov 2026) Durasi TIDAK lagi diambil dari jumlah sesi milik kartu (dulu state timerDurasiSelesai): tombol = sesi
  // berjalan, tooltip = hari kerja kartu (lib/durasiTimer). Lihat komentar di sana.
  const judulOperatorHarian=(e:any,sesiKomp:any[])=>{
    const m=e.id!=null&&(e.status==="berjalan"||e.status==="selesai")
      ?menitHariKerja(sesiKomp.filter((x:any)=>Number(x.pekerja_id)===Number(e.id)),viewDate,hariKerjaWib()):0;
    return LABEL_STATUS_OPERATOR[e.status as keyof typeof LABEL_STATUS_OPERATOR]+(m>0?` · ${viewDate===hariKerjaWib()?"hari ini":"tanggal ini"} ${labelMenit(m)}`:"");
  };
  const [timerHariIni,setTimerHariIni]=useState<any[]>([]);
  const [timerLoading,setTimerLoading]=useState<string|null>(null);
  // (B1.2 K-1/K-2) loading cek Mulai PER KARTU (kunci timerKey) - tidak saling timpa antar kartu spt timerLoading tunggal.
  // Hanya dipakai saat flag VITE_FITUR_TIDAK_DIPERLUKAN nyala (flag mati: selalu kosong -> tombol identik dgn main).
  const [cekMulaiKartu,setCekMulaiKartu]=useState<ReadonlySet<string>>(()=>new Set());
  const aturCekMulai=(k:string,nyala:boolean)=>setCekMulaiKartu(prev=>{
    if(prev.has(k)===nyala)return prev;
    const n=new Set(prev);if(nyala)n.add(k);else n.delete(k);return n;
  });
  // (Rilis B1) peta tanda "tidak diperlukan" (lib/kodeDikecualikan, global) - versi naik = render ulang kartu.
  // Muat: loadData, panel renhar berubah, HP dibuka kembali, event realtime fcs_timer_kerja (tanda baru menutup timer).
  // Muat PERTAMA gagal -> kartu tampil seperti biasa + pesan kecil; muat ULANG gagal -> data terakhir tetap dipakai.
  useVersiDikecualikan();
  const [tandaBelumTermuat,setTandaBelumTermuat]=useState(false);
  const [selesaiBertandaSibuk,setSelesaiBertandaSibuk]=useState<string|null>(null); // kunci panel_kode_proses tombol Selesai kartu bertanda
  const kunciTandaTerakhirRef=useRef<string|null>(null);
  const muatTanda=(panelIds:(number|string)[])=>{
    if(!FITUR_TIDAK_DIPERLUKAN)return;
    kunciTandaTerakhirRef.current=panelIds.map(Number).sort((x,y)=>x-y).join(",");
    // (B1.2 M-1) perluPesan = gagal DAN peta bukan hasil muat berhasil utk daftar panel ini (lib/muatKodeDikecualikan).
    void muatKodeDikecualikanTerurut(supabase,panelIds).then(({terbaru,perluPesan})=>{
      if(!terbaru)return;
      setTandaBelumTermuat(perluPesan);
    });
  };
  const panelIdsRenhar=(daftar:{panel_id?:number|string|null;panelId?:number|string|null}[])=>[...new Set((daftar||[]).map((t)=>t.panel_id||t.panelId).filter(Boolean))] as (number|string)[];
  const tundaMuatTandaRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(tundaMuatTandaRef.current)clearTimeout(tundaMuatTandaRef.current);},[]);
  const [, setTimerTick]=useState(0);
  useEffect(()=>{
    // Maksa re-render tiap detik SELAMA ada timer yang lagi jalan, biar durasi timer
    // keliatan jalan live kayak stopwatch beneran (30 detik kayak sebelumnya kerasa
    // beku/patah-patah, baru "loncat" pas render lain kepicu). Interval cuma nyala
    // pas ada timer aktif - kalau gak ada, gak jalan sama sekali (hemat, gak nguras
    // baterai/CPU pas nganggur).
    if(Object.keys(timerAktif).length===0)return;
    const iv=setInterval(()=>setTimerTick(t=>t+1),1000);
    return ()=>clearInterval(iv);
  },[timerAktif]);
  const [tempPekerjaIds,setTempPekerjaIds]=useState<number[]>([]);
  const [bulkAssignProses,setBulkAssignProses]=useState<string|null>(null);
  const [expandedPanel,setExpandedPanel]=useState<Record<string,string|null>>({});
  const [bulkAssignGroupKey,setBulkAssignGroupKey]=useState<string|null>(null);
  const [tempBulkPekerjaIds,setTempBulkPekerjaIds]=useState<number[]>([]);
  // BUG FIX (20 Sep 2026, ditemukan lewat audit database - 7 baris fcs_timer_kerja duplikat utk
  // pekerja+komponen+proses+tanggal yang SAMA, dibuat dalam detik yang sama) - tombol "Mulai (N)"
  // di modal bulk-assign SEBELUMNYA cuma disable kalau belum pilih pekerja, TIDAK disable selagi
  // bulkAssignAndStartDesktop() masih jalan (loop sekuensial startTimer() per baris×pekerja, bisa
  // lama di koneksi pabrik yang lambat/putus-putus). Operator yang gak lihat feedback bisa
  // nge-tap "Mulai" lagi selagi proses pertama belum kelar - itu memicu pemanggilan KEDUA yang
  // genuinely paralel sama yang pertama, dua rangkaian startTimer() jalan bareng buat kombinasi
  // yang sama, masing-masing bisa lolos cek "timer udah ada?" krn insert yang satunya belum
  // ke-commit/kebaca. bulkStarting dipakai disable tombol + kasih feedback visual "Memproses..."
  // selama proses ini jalan.
  const [bulkStarting,setBulkStarting]=useState(false);
  // Khusus BUSBAR: bulk-assign HARUS pilih satu tahap spesifik dulu (bukan ke-4 tahap sekaligus)
  // - alur kerja lapangan-nya per-tahap secara terpisah (misal fabrikasi banyak part sekaligus
  // dalam satu sesi, plating/pasang biasanya sesi lain/orang lain) - beda dari proses lain yang
  // satu operator ngerjain satu komponen utuh dari awal sampai akhir.
  const [bulkAssignTahap,setBulkAssignTahap]=useState<string|null>(null);

  const cfg=DIVISI_CONFIG[user.divisi];
  const isQtyBased=QTY_DIVISI.includes(user.divisi);
  const PROSES_CARD_MODE:Record<string,string>={
    POTONG:'qty',RENDAM:'qty',PAINTING:'qty',
    BENDING:'qty',STEL:'qty',FINISHING:'qty',RAKIT:'qty',"PASANG KOMPONEN":'qty',
    "WIRING CONTROL":'timer',"WIRING POWER":'timer',BUSBAR:'timer',
  };
  // REVISI (5 Agu 2026): Box Control/Pintu punya progress PASANG KOMPONEN gabungan 2 kontribusi
  // terpisah - ASSEMBLING (Assembling Luar, tampil di kartu PASANG KOMPONEN biasa) dan WIRING
  // (operator Wiring Control). Kontribusi WIRING tadinya sub-section kecil nempel di kartu
  // WIRING CONTROL, sekarang (5 Agu 2026 sore) jadi band Card terpisah sendiri - lihat render
  // "Kontribusi Pasang Komponen" tepat setelah {myProses.map(...)} di bawah.
  // progress["WIRING CONTROL"] (kerja kabel beneran) TETAP independen, gak kesentuh sama sekali.
  // PASANG_KOMPONEN_TAHAP_KOMPONEN_NAMA/PASANG_KOMPONEN_URUTAN_TAHAP di-import dari panelHelpers
  // (7 Agu 2026) - dipakai bareng KomponenPasangView (tab "Komponen" baru).
  // Proses qty-mode yang qty-nya dikunci sampai operator klik Mulai (biar gak bisa keisi
  // tanpa operator ter-assign). RENDAM/PAINTING/RAKIT/PASANG KOMPONEN dulu gak ada di sini -
  // itu lubang yang sama persis kayak bug "operator kosong padahal 100%" yang udah diperbaiki
  // buat POTONG/BENDING/STEL. FINISHING sengaja gak dikasih auto-assign (harus eksplisit Pilih
  // Operator dulu baru bisa Mulai, baru qty kebuka) - itu udah aman by design.
  const PROSES_QTY_LOCK_SEBELUM_MULAI=["POTONG","BENDING","STEL","FINISHING","RENDAM","PAINTING","RAKIT","PASANG KOMPONEN"];
  const PROSES_AUTO_ASSIGN_SAAT_QTY=["POTONG","BENDING","STEL","RENDAM","PAINTING","RAKIT","PASANG KOMPONEN"];
  // FASE 5 (21 Sep 2026) - "proses biasa" yang dual-write ke component_process_progress.
  // EKSPLISIT bukan WIRING CONTROL/POWER (Fase 3, guard sendiri) atau BUSBAR (Fase 4, guard
  // sendiri, per-tahap) atau QC TEST/PACKING/NAMEPLATE/YELLOWMARK (struktur beda total, di luar
  // scope - lihat FASE5_PROSES_BIASA_DESIGN.md). Dipakai di updateQtyProses, lockSingleKomponen,
  // lockProgress, simpanSectionPaintingRendam.
  const PROSES_BIASA_CCP=["POTONG","BENDING","STEL","FINISHING","RENDAM","PAINTING","RAKIT"];
  const myProses:string[]=(user.sub_bagian&&cfg.subBagianProses?.[user.sub_bagian])||cfg.proses||[];

  // Ambil semua timer aktif (lintas tanggal) + semua timer hari ini (aktif maupun sudah selesai).
  // BUG FIX (Sprint 3, 5 Agu 2026): dulu .select("*") tanpa .range() - fcs_timer_kerja bukan
  // tabel kecil (sudah ribuan baris dari histori timer semua operator lintas divisi/panel, filter
  // "selesai IS NULL" di sini juga gak dibatasi tanggal sama sekali), jadi rawan kena cap diam-diam
  // 1000 baris Supabase begitu jumlahnya lewat itu - persis kelas bug renhar/activity_log yang
  // sudah pernah kejadian. Dipakai bareng di 2 useEffect (load awal + refresh abis realtime event).
  // FIX (2 Okt 2026, insiden P-VAC 2A WM.4: RAKIT 100% hilang ditimpa Simpan Section PAINTING dari HP
  // yang datanya basi) - semua simpan operator menulis SELURUH entri komponen (semua proses) dari
  // panelsMap lokal via merge_panel_checklist. panelsMap cuma diperbarui event realtime; kalau HP
  // dikunci/di-background socket bisa putus diam-diam & event yang terlewat TIDAK pernah diambil
  // ulang. Sekarang tiap aplikasi balik aktif, data panel tugas hari ini dimuat ulang diam-diam (tanpa
  // spinner). Panel yang masih punya ketikan unit BELUM terkirim (antrian debounce qtyWriteTimers)
  // dilewati supaya angka yang baru diketik operator tidak tertimpa.
  // (2 Des 2026, "memuat terus") panel select * = ±330 KB utk 30 panel; saat HP dibuka lagi berulang (kunci layar) dimuat paling
  // sering sekali per 60 dtk - perubahan panel di antaranya tetap masuk lewat realtime 'realtime-panels-pekerja'.
  // Penanda waktu diisi hanya setelah muat SUKSES; bila kanal panel sempat putus (event terlewat) jarak ini DILEWATI - simpanan
  // operator menulis entri komponen dari panelsMap lokal, jadi data basi tidak boleh dipakai (insiden RAKIT 100% tertimpa).
  const JARAK_MIN_PANEL_SAAT_TAMPIL_MS=60000;
  const panelTerakhirDimuatRef=useRef(0);
  const kanalPanelPutusRef=useRef(false);
  const refreshPanelsSilent=async()=>{
    const panelIds=[...new Set(renharRef.current.map((t:any)=>t.panel_id||t.panelId).filter(Boolean))];
    if(!panelIds.length)return;
    const{data,error}=await supabase.from("panels").select("*").in("id",panelIds as any);
    if(error){console.error("[refreshPanelsSilent] gagal muat ulang panel:",error);return;}
    panelTerakhirDimuatRef.current=Date.now();kanalPanelPutusRef.current=false;
    const adaTunda=(id:number)=>Object.keys(qtyWriteTimers.current||{}).some(k=>k.startsWith(id+"_")&&qtyWriteTimers.current[k]);
    setPanelsMap(prev=>{
      const next={...prev};
      (data??[]).forEach((p:any)=>{if(!adaTunda(p.id))next[p.id]=p;});
      return next;
    });
  };
  const refreshTimerData=async()=>{
    let all:any[]=[];
    let from=0;
    const step=1000;
    while(true){
      const{data,error}=await supabase.from("fcs_timer_kerja").select("*").or(saringTimerKartu(viewDate)).order("id").range(from,from+step-1);
      if(error){console.error("[refreshTimerData] gagal muat timer:",error);laporError("supabase_error",error,{aksi:"muat timer"});return;}
      if(!data)break;
      all=all.concat(data);
      if(data.length<step)break;
      from+=step;
    }
    const mapAktif:Record<string,any>={};
    const mapPernahMulai:Record<string,boolean>={};
    const mapSelesaiHariIni:Record<string,boolean>={};
    // (23 Okt 2026, bug B) timer BERJALAN selalu dianggap aktif di kartu, apa pun kolom tanggal-nya: timer baru kini
    // bertanggal hari mulai (WIB), jadi timer yang dimulai dari kartu tanggal lain tetap tampil berjalan & bisa
    // dihentikan dari kartu itu. Sesi SELESAI tetap per tanggal kartu.
    const milikKartu=all.filter((t:any)=>timerMilikKartu(t,viewDate));
    milikKartu.forEach((t:any)=>{
      const key=timerKey(t.panel_id,t.kode_komponen,t.proses,t.pekerja_id,t.tahap);
      if(!t.selesai)mapAktif[key]=t;
      mapPernahMulai[key]=true;
      if(t.selesai)mapSelesaiHariIni[key]=true;
    });
    setTimerAktif(mapAktif);
    setTimerPernahMulai(mapPernahMulai);
    setTimerSelesaiHariIni(mapSelesaiHariIni);
    setTimerHariIni(milikKartu);
  };

  // Versi TARGETED refreshTimerData - cuma re-query 1 kombinasi panel+kode+proses+pekerja
  // (bukan seluruh tabel) (audit egress Agu 2026). Dipakai di handler realtime fcs_timer_kerja:
  // channel-nya gak ada filter (timer siapapun di divisi manapun bisa relevan buat auto-assign/
  // status di layar operator lain), tapi SEBELUM ini tiap event apapun di tabel itu (mulai/stop
  // timer siapapun, dimana pun) bikin SEMUA operator yang OperatorView-nya kebuka nge-refetch
  // ULANG SELURUH tabel fcs_timer_kerja (ribuan baris). Sekarang cuma re-query kombinasi kolom
  // yang berubah - hasilnya sama persis (query sama, cuma di-scope ke 1 key) tapi jauh lebih kecil.
  const refreshTimerKey=async(panelId:number,kode:string,proses:string,pekerjaId:number,tahap?:string|null)=>{
    if(!panelId||!kode||!proses||!pekerjaId)return;
    const key=timerKey(panelId,kode,proses,pekerjaId,tahap);
    let q=supabase.from("fcs_timer_kerja").select("*")
      .eq("panel_id",panelId).eq("kode_komponen",kode).eq("proses",proses).eq("pekerja_id",pekerjaId)
      .or(saringTimerKartu(viewDate));
    q=tahap?q.eq("tahap",tahap):q.is("tahap",null);
    const{data,error}=await q;
    if(error){console.error("[refreshTimerKey] gagal muat timer:",error);return;}
    const rows=(data||[]).filter((t:any)=>timerMilikKartu(t,viewDate));
    setTimerHariIni(prev=>[...prev.filter((t:any)=>!(t.panel_id===panelId&&t.kode_komponen===kode&&t.proses===proses&&t.pekerja_id===pekerjaId&&(t.tahap||null)===(tahap||null))),
      ...rows]);
    let aktif:any=null,pernahMulai=false,selesaiHariIni=false;
    rows.forEach((t:any)=>{
      if(!t.selesai)aktif=t; // (23 Okt 2026) berjalan = aktif, apa pun tanggal-nya (lihat refreshTimerData)
      pernahMulai=true;
      if(t.selesai)selesaiHariIni=true;
    });
    setTimerAktif(prev=>{const n={...prev};if(aktif)n[key]=aktif;else delete n[key];return n;});
    if(pernahMulai)setTimerPernahMulai(prev=>({...prev,[key]:true}));
    setTimerSelesaiHariIni(prev=>{const n={...prev};if(selesaiHariIni)n[key]=true;else delete n[key];return n;});
  };

  // Load data dari Supabase
  useEffect(()=>{
    setPernahDikunci(false);
    loadData();
    // load semua pekerja untuk kolom OPERATOR
    // BUG FIX (23 Sep 2026) - sama kelas bug dgn Login.tsx (dulu gak filter deleted_at) - pekerja
    // yang udah di-soft-delete masih bisa ke-assign ke tugas baru lewat picker OPERATOR ini.
    bacaSemuaHalaman((dari,sampai)=>supabase.from("pekerja").select("id,nama,divisi").is("deleted_at",null).order("id").range(dari,sampai))
      .then(data=>setPekerjaList(data))
      .catch(error=>{console.error("[OperatorView] gagal muat daftar pekerja (daftar lama dipertahankan):",error);laporError("supabase_error",error,{aksi:"muat daftar pekerja"});});
    refreshTimerData();

    const renharChannel=supabase.channel("realtime-renhar-pekerja")
      // REVERT filter:"divisi=eq...." (30 Agu 2026) - sempat ditambah buat motong payload
      // realtime server-side, tapi terbukti lewat tes langsung ke DB: event DELETE renhar TIDAK
      // PERNAH sampai ke client sama sekali begitu filter ini aktif (renhar gak di-set REPLICA
      // IDENTITY FULL, jadi payload "old" pas DELETE cuma bawa {id}, gak ada `divisi` buat
      // dicocokkan filter-nya - Supabase diam-diam buang event yang gak lolos filter). Efeknya:
      // operator gak pernah lihat task ke-hapus lewat realtime lagi. Dibatalkan - Realtime Egress
      // cuma 0.3% dari total tagihan, gak sebanding sama risiko silent-drop ini.
      .on("postgres_changes",{event:"*",schema:"public",table:"renhar"},(payload:any)=>{
        // Merge tertarget - JANGAN loadData() penuh di sini. loadData() bikin loadingData=true
        // yang ganti SELURUH layar jadi spinner - dan karena tulisan operator sendiri (Mulai/
        // Pilih Operator) ke tabel renhar ini JUGA nge-trigger event ini (echo ke diri sendiri),
        // dulu tiap klik Mulai/Pilih Operator kerasa kayak "restart" penuh di HP operator.
        if(payload.eventType==="DELETE"){
          const oldRow=payload.old;
          // (2 Des 2026, "memuat terus") id yang BUKAN milik daftar ini (divisi/tanggal lain - event renhar tanpa filter) -> state
          // tetap sama (referensi sama), jadi tidak ada render ulang & kanal realtime panel tidak dilepas-pasang tiap Tarik.
          if(oldRow?.id)setRenhar(prev=>prev.some(t=>t.id===oldRow.id)?prev.filter((t:any)=>t.id!==oldRow.id):prev);
          return;
        }
        const row=payload.new;
        if(!row||row.tanggal!==viewDate||row.divisi!==user.divisi)return;
        setRenhar(prev=>{
          const exists=prev.some((t:any)=>t.id===row.id);
          return exists?prev.map((t:any)=>t.id===row.id?row:t):[...prev,row];
        });
        // Task baru bisa referensiin panel yang belum ke-load - fetch panel itu aja kalau perlu.
        const panelId=row.panel_id||row.panelId;
        if(panelId&&!panelsMapRef.current[panelId]){
          supabase.from("panels").select("*").eq("id",panelId).maybeSingle().then(({data})=>{
            if(data)setPanelsMap(prev=>prev[data.id]?prev:{...prev,[data.id]:data});
          });
        }
      })
      .subscribe();
    return()=>{supabase.removeChannel(renharChannel);};
  },[viewDate,user.divisi]);

  useEffect(()=>{
    const timerChannel=supabase.channel("realtime-timer-kerja-pekerja")
      .on("postgres_changes",{event:"*",schema:"public",table:"fcs_timer_kerja"},(payload:any)=>{
        // refreshTimerKey (bukan refreshTimerData penuh) - lihat komentar di definisinya.
        const row=payload.new||payload.old;
        if(row?.panel_id)refreshTimerKey(row.panel_id,row.kode_komponen,row.proses,row.pekerja_id,row.tahap);
        else refreshTimerData(); // fallback: DELETE tanpa REPLICA IDENTITY FULL cuma bawa id, gak cukup buat targeted query
        // (Rilis B1) tanda baru dari admin menutup timer -> event ini; muat ulang tanda (ditunda 1,5 dtk, hanya panel tugas ini -
        // kanal ini tanpa filter, event timer seluruh pabrik ikut masuk).
        if(FITUR_TIDAK_DIPERLUKAN&&row?.panel_id&&PROSES_TANDA_OPERATOR.includes(row.proses)){ // (T4) + 7 proses mekanik
          const ids=panelIdsRenhar(renharRef.current);
          if(ids.some((id)=>Number(id)===Number(row.panel_id))){
            if(tundaMuatTandaRef.current)clearTimeout(tundaMuatTandaRef.current);
            tundaMuatTandaRef.current=setTimeout(()=>muatTanda(panelIdsRenhar(renharRef.current)),1500);
          }
        }
      })
      .subscribe();
    // Kalau HP di-background (pindah app lain / kunci layar) lama, socket realtime bisa diam2
    // putus - event fcs_timer_kerja yang kejadian pas offline itu kelewat, timerAktif bisa
    // nyangkut di state basi (ghost timer di UI) sampai ada event lain yang gak sengaja
    // nge-trigger refetch. refreshTimerData() silent (gak ada spinner/loadingData), jadi aman
    // dipanggil tiap kali tab balik aktif tanpa bikin UI kedip-kedip kayak loadData() penuh.
    const onVisible=()=>{
      if(document.visibilityState==="visible"){
        refreshTimerData();
        muatTanda(panelIdsRenhar(renharRef.current)); // (Rilis B1) flag mati -> tidak melakukan apa pun
        if(kanalPanelPutusRef.current||Date.now()-panelTerakhirDimuatRef.current>=JARAK_MIN_PANEL_SAAT_TAMPIL_MS)refreshPanelsSilent();
      }
    };
    document.addEventListener("visibilitychange",onVisible);
    return()=>{
      supabase.removeChannel(timerChannel);
      document.removeEventListener("visibilitychange",onVisible);
    };
  },[viewDate]);

  const loadData=async()=>{
    setLoadingData(true);
    // ambil renhar berdasarkan divisi dan tanggal
    const {data:renharData,error:renharErr}=await supabase.from("renhar").select("*")
      .eq("tanggal",viewDate).eq("divisi",user.divisi);
    if(renharErr){console.error("[loadData] gagal muat tugas:",renharErr);laporError("supabase_error",renharErr,{aksi:"muat tugas renhar"});
      alert("Gagal memuat tugas hari ini - periksa koneksi lalu tarik untuk muat ulang.\n("+(renharErr.message||renharErr)+")");}
    const tasks=renharData??[];
    setRenhar(tasks);
    muatTanda(panelIdsRenhar(tasks)); // (Rilis B1) tanda admin utk panel tugas hari ini - flag mati -> tidak melakukan apa pun

    // ambil panels
    const panelIds=[...new Set(tasks.map((t:any)=>t.panel_id||t.panelId).filter(Boolean))];
    if(panelIds.length>0){
      const {data:panels,error:panelErr}=await supabase.from("panels").select("*").in("id",panelIds as any);
      if(panelErr){ // (2 Des 2026) dulu diam -> progres tampil kosong; sekarang data panel lama dipertahankan + pesan
        console.error("[loadData] gagal muat panel:",panelErr);laporError("supabase_error",panelErr,{aksi:"muat panel tugas"});
        alert("Gagal memuat data panel - progres mungkin belum terbaru. Periksa sinyal lalu tarik untuk muat ulang.\n("+(panelErr.message||panelErr)+")");
      } else {
        const map:Record<number,any>={};
        (panels??[]).forEach((p:any)=>{map[p.id]=p;});
        setPanelsMap(map);panelTerakhirDimuatRef.current=Date.now();kanalPanelPutusRef.current=false; // muat penuh juga dihitung (Tahap 3 jarak min)
      }
    } else {
      setPanelsMap({});
    }

    // ambil target tanggal WO untuk hitung urgensi/deadline
    const woIds=[...new Set(tasks.map((t:any)=>t.wo_id||t.woId).filter(Boolean))];
    if(woIds.length>0){
      const{data:wos,error:woErr}=await supabase.from("work_orders").select("id,target").in("id",woIds as any);
      if(woErr){console.error("[loadData] gagal muat target WO (urgensi memakai data lama):",woErr);laporError("supabase_error",woErr,{aksi:"muat target WO tugas"});}
      else{
      const targetMap:Record<number,string>={};
      (wos??[]).forEach((w:any)=>{targetMap[w.id]=w.target;});
      setWoTargetMap(targetMap);
      }
    } else {
      setWoTargetMap({});
    }
    // Info wiring (badge bobot/jumlah-orang + CREATE BY/CREATE ON dari fcs_schedule) DIHAPUS
    // (20 Sep 2026, retirement fcs_schedule Fase 1) - fcs_schedule 0 baris, badge sudah lama
    // silent-broken (gak pernah tampil, dikonfirmasi user - hapus, bukan dialihkan sumbernya).
    // wiringInfoMap sengaja TIDAK diisi lagi sama sekali (bukan cuma kosongin fcs_schedule-nya)
    // - itu match PERSIS perilaku production yang sudah berjalan (fcs_schedule selalu 0 baris,
    // jadi wiringInfoMap SELALU {} juga sebelum ini), gak ada regresi.

    // Ambil info komponen (CREATE BY, CREATE ON, TARGET SELESAI) untuk proses biasa - SUMBER
    // TUNGGAL raw_schedule (createdBy/createdAt per-entry) sekarang, fcs_schedule DIHAPUS
    // (20 Sep 2026) - raw_schedule sendiri SUDAH cukup, terbukti dari kode di bawah yang
    // membuat entry kompMap langsung dari raw_schedule kalau belum ada (baris `if(!kompMap[key])`
    // di dalam loop rawDtNw), bukan cuma nunggu fcs_schedule nyiapin duluan.
    const nonWiringProses=["POTONG","BENDING","STEL","FINISHING","RENDAM","PAINTING","RAKIT","PASANG KOMPONEN","BUSBAR"];
    const nonWiringTasks=tasks.filter((t:any)=>nonWiringProses.includes(t.proses));
    if(nonWiringTasks.length>0){
      const nwPanelIds=[...new Set(nonWiringTasks.map((t:any)=>t.panel_id||t.panelId).filter(Boolean))];
      const nwProsesNames=[...new Set(nonWiringTasks.map((t:any)=>t.proses))];
      const{data:rawDtNw}=await supabase.from("raw_schedule").select("panel_id,proses,schedule")
          .in("panel_id",nwPanelIds as any).in("proses",nwProsesNames);
      const kompMap:Record<string,any>={};
      (rawDtNw||[]).forEach((row:any)=>{
        Object.entries(row.schedule||{}).forEach(([tgl,entries]:any)=>{
          (entries||[]).forEach((e:any)=>{
            (e.komponen||[]).forEach((k:string)=>{
              if(k.startsWith("__wiring_"))return;
              const key=`${row.panel_id}_${row.proses}_${k}`;
              if(!kompMap[key])kompMap[key]={createdBy:e.createdBy||null,createdAt:e.createdAt||null,targetSelesai:null};
              else if(!kompMap[key].createdBy&&e.createdBy){kompMap[key].createdBy=e.createdBy;kompMap[key].createdAt=e.createdAt;}
              if(!kompMap[key].targetSelesai||tgl>kompMap[key].targetSelesai)kompMap[key].targetSelesai=tgl;
            });
          });
        });
      });
      setKomponenInfoMap(kompMap);
    } else {
      setKomponenInfoMap({});
    }
    setLoadingData(false);
  };

  // ── Realtime listener untuk panels (qty update dari Vista Teknik) ──
  // Depend ke renhar (bukan panelsMap!) - panelsMap berubah tiap qty diketik lokal,
  // kalau jadi dependency effect ini bakal resubscribe terus-menerus dan bikin race
  // condition antara update lokal vs echo dari server (progress bisa "balik" gak 100%).
  // BUG FIX (8 Agu 2026): dulu di sini ada logic "rescale" progress pakai rasio qty-lama/qty-
  // baru begitu qty berubah (mis. progress 80% dari 4/5, admin kurangin qty ke 3 -> rasio
  // 5/3≈1.67 -> progress otomatis "dibulatkan" jadi 100%) - progress OTOMATIS ke-timpa TANPA
  // siapapun sadar/konfirmasi, kebalikan dari yang seharusnya (qty dikurangi di bawah progress
  // yang udah ada harus di-WARNING ke admin dulu, bukan di-override diam-diam - itu sekarang
  // ditangani di ManajemenWO.tsx saveQtyEdit). checklist dari server (payload.new) sudah APA
  // ADANYA sesuai yang ditulis admin - gak perlu dimanipulasi lagi di sini, tinggal dipakai.
  useEffect(()=>{
    const panelIds=[...new Set(renhar.map((t:any)=>t.panel_id||t.panelId).filter(Boolean))];
    if(!panelIds.length) return;

    // Filter server-side by id=in.(...) (audit egress 6 Sep 2026) - dulu subscribe TANPA
    // filter, jadi panel APAPUN berubah di seluruh pabrik (bukan cuma yang jadi tugas operator
    // ini hari ini) bikin Postgres broadcast SELURUH row (checklist bisa puluhan KB) ke device
    // ini - dikali banyak operator yang tabnya dibiarkan terbuka seharian, ini kontributor
    // egress besar (ditemukan saat audit downgrade plan Supabase). Realtime filter in.() capped
    // 100 nilai - fallback ke tanpa filter kalau kebetulan lebih (jarang terjadi, tugas 1
    // operator per hari biasanya jauh di bawah itu) drpd filter invalid/gagal subscribe.
    const filterClause=panelIds.length<=100?`id=in.(${panelIds.join(",")})`:undefined;
    // (2 Des 2026) nama kanal UNIK per pembuatan (kanal ini dibuat ulang tiap renhar berubah - nama sama = dapat kanal lama yang sedang
    // keluar & mati diam-diam, lihat lib/jedaGabung). Putus/gagal -> jarak 60 dtk saat HP dibuka dilewati; tersambung ulang -> muat panel.
    const pantau=pantauStatusKanal(
      ()=>{if(kanalPanelPutusRef.current)refreshPanelsSilent();},
      ()=>{kanalPanelPutusRef.current=true;});
    const channel=supabase.channel(namaKanalUnik('realtime-panels-pekerja'))
      .on('postgres_changes',filterClause?{event:'UPDATE',schema:'public',table:'panels',filter:filterClause}:{event:'UPDATE',schema:'public',table:'panels'},
        (payload:any)=>{
          const updated=payload.new;
          if(!panelIds.includes(updated.id)) return;
          setPanelsMap(prev=>({...prev,[updated.id]:updated}));
        }
      )
      .subscribe((status:string)=>pantau.status(status));
    return()=>{pantau.lepas();supabase.removeChannel(channel);};
  },[renhar]);

  const todayTasks=useMemo(()=>{
    const urutanLevel:Record<string,number>={telat:0,mendesak:1,perhatian:2,normal:3};
    return [...renhar].sort((a:any,b:any)=>{
      const woIdA=a.wo_id||a.woId;const woIdB=b.wo_id||b.woId;
      const uA=getUrgensi(woIdA);const uB=getUrgensi(woIdB);
      const lvA=urutanLevel[uA.level]??3;const lvB=urutanLevel[uB.level]??3;
      if(lvA!==lvB)return lvA-lvB;
      if(uA.hari!==null&&uB.hari!==null)return uA.hari-uB.hari;
      return 0;
    });
  },[renhar,woTargetMap]);
  const proyekList=[...new Set(todayTasks.map((t:any)=>t.proyek))];
  const panelList=[...new Set(todayTasks.filter((t:any)=>fProyek==="ALL"||t.proyek===fProyek).map((t:any)=>t.panel))];

  const filteredTasks=useMemo(()=>todayTasks.filter((t:any)=>
    (fProyek==="ALL"||t.proyek===fProyek)&&
    (fPanel==="ALL"||t.panel===fPanel)
  ),[todayTasks,fProyek,fPanel]);

  // (Rilis B1) panel tugas bertambah lewat realtime renhar -> muat tanda utk daftar panel baru (sama dgn yang terakhir = lewati).
  const kunciPanelRenhar=panelIdsRenhar(renhar).map(Number).sort((x,y)=>x-y).join(",");
  useEffect(()=>{
    if(!FITUR_TIDAK_DIPERLUKAN||kunciPanelRenhar===kunciTandaTerakhirRef.current)return;
    muatTanda(kunciPanelRenhar?kunciPanelRenhar.split(",").map(Number):[]);
  },[kunciPanelRenhar]);

  const tasksByProses=useMemo(()=>{
    const g:Record<string,any[]>={};
    filteredTasks.forEach((t:any)=>{
      if(!g[t.proses])g[t.proses]=[];
      g[t.proses].push(t);
    });
    return g;
  },[filteredTasks]);

  const isCellLocked=(panelId:number,kode:string,proses:string)=>
    !!lockedCells[`${panelId}_${kode}_${proses}_${viewDate}_${shift}`];

  const getLockedFloor=(panelId:number,kode:string,proses:string)=>{
    const panel=panelsMap[panelId];
    const qtyByDate=panel?.checklist?.[kode]?.qtyProsesByDate?.[proses]||{};
    const pastDates=Object.keys(qtyByDate).filter((d:string)=>d<viewDate);
    if(!pastDates.length)return 0;
    return Math.max(...pastDates.map((d:string)=>qtyByDate[d]||0));
  };

  // Debounce penulisan qty ke Supabase per (panelId_kode_proses) - biar gak nembak 1 request
  // per keystroke yang bisa race sama echo realtime dan bikin input kerasa "reset".
  const qtyWriteTimers=useRef<Record<string,any>>({});
  // Antrian promise per taskId - biar panggilan updatePekerjaPerKomponenBatch yang nembak
  // nyaris bersamaan (misal ngetik qty komponen A lalu buru-buru ke komponen B sebelum React
  // sempat re-render) gak jalan interleaved dan saling timpa, tapi antre satu-satu.
  const pekerjaPerKomponenQueue=useRef<Record<number,Promise<any>>>({});

  // (29 Sep 2026) Batas qty Mekanik (BENDING/STEL/FINISHING) dari progress tahap sebelumnya -
  // SATU sumber buat updateQtyProses (penegakan) & input kartu mobile/tabel desktop (max + petunjuk).
  // Lihat getUrutanCap (lib/panelHelpers.tsx, cermin trigger DB, aturan tabel urutan_proses). null = gak dicap: bukan pasangan kunci/tahap
  // Mekanik/tahap pertama/gak relevan, ATAU bom_proses_relevan belum kebaca lengkap (lihat
  // prosesRelevanLoaded - lebih aman gak nge-cap daripada nge-cap salah).
  const capQtyMekanik=(panelId:number,kode:string,proses:string):{capQty:number;prosesSebelum:string;pctSebelum:number}|null=>{
    if(!prosesRelevanLoaded)return null;
    const panel=panelsMap[panelId];
    const cl=panel?.checklist?.[kode];
    if(!panel||!cl)return null;
    // (T2) proses mekanik bertanda admin dilewati (sama dgn trigger 20261230010000)
    const cap=getUrutanCap(kode,panel.tipe,proses,cl.progress,prosesRelevanSet,prosesRelevanHasMapping,prosesMekanikBertanda(panelId,kode,petaDikecualikanGlobal()));
    if(!cap)return null;
    const qtyKomp=cl.qty||0;
    return{capQty:maxQtyUntukPct(qtyKomp,cap.pctSebelum),...cap};
  };
  // Pasangan batas BAWAH (29 Sep 2026) - qty tahap ini gak boleh bikin persennya di bawah tahap
  // SESUDAHNYA (koreksi turun POTONG di bawah BENDING dst ditolak trigger). SENGAJA gak ditegakkan
  // per ketikan (angka 2 digit diketik digit-per-digit, "1" sebelum "10" - kalau dipotong tiap
  // ketikan, gak bisa ngetik), tapi: updateQtyProses gak ngirim ke server selama di bawah batas,
  // & onBlur (commitQtyFloorCheck) nolak dgn panduan urutan koreksi. Gerbang sama capQtyMekanik.
  const batasBawahMekanik=(panelId:number,kode:string,proses:string):{minQty:number;prosesSesudah:string;pctSesudah:number}|null=>{
    if(!prosesRelevanLoaded)return null;
    const panel=panelsMap[panelId];
    const cl=panel?.checklist?.[kode];
    if(!panel||!cl)return null;
    const fl=getUrutanFloor(kode,panel.tipe,proses,cl.progress,prosesRelevanSet,prosesRelevanHasMapping,prosesMekanikBertanda(panelId,kode,petaDikecualikanGlobal()));
    if(!fl)return null;
    const minQty=minQtyUntukPct(cl.qty||0,fl.pctSesudah);
    return minQty>0?{minQty,...fl}:null;
  };

  // (29 Sep 2026) Kembalikan SATU komponen di state lokal ke nilai yang BENAR-BENAR tersimpan di
  // server - dipakai kalau server MENOLAK simpan (trigger cap/RLS/constraint), biar layar gak terus
  // nampilin angka optimistic yang sebenarnya gak pernah masuk DB (kasus AGIS: layar 12/100%, DB
  // tetap 8%). Kalau fetch-nya sendiri gagal, state lokal dibiarkan (cuma di-log).
  const pulihkanKomponenDariServer=async(panelId:number,kode:string)=>{
    try{
      const{data,error}=await withRetry(()=>supabase.from("panels").select("checklist").eq("id",panelId).single());
      if(error)throw error;
      const clServer=(data as any)?.checklist?.[kode];
      setPanelsMap(prev=>{
        const p=prev[panelId];
        if(!p)return prev;
        const cl={...(p.checklist||{})};
        if(clServer===undefined)delete cl[kode];else cl[kode]=clServer;
        return{...prev,[panelId]:{...p,checklist:cl}};
      });
    }catch(err){console.error(`[pulihkan ${panelId}/${kode}] gagal ambil nilai server:`,err);}
  };
  // (16 Okt 2026) simpanan tertunda (antrean lokal) baru terkirim -> tampilkan nilai server terbaru utk komponen itu,
  // kecuali operator sedang mengetik angka baru di komponen yang sama (kiriman berikutnya yang menentukan).
  // pulihkanKomponenDariServer cuma memakai setPanelsMap (fungsional) & withRetry, aman dipanggil dari listener ini.
  useEffect(()=>{
    const onHasil=(ev:any)=>{
      const h:HasilKirim|undefined=ev?.detail;
      for(const it of [...(h?.terkirim||[]),...(h?.bentrok||[]).map(b=>b.item)]){
        if(qtyWriteTimers.current[`${it.panelId}_${it.kode}_${it.proses}`])continue;
        pulihkanKomponenDariServer(it.panelId,it.kode);
      }
    };
    window.addEventListener(EVENT_HASIL_ANTREAN,onHasil);
    return()=>window.removeEventListener(EVENT_HASIL_ANTREAN,onHasil);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  // Update qty proses ke local state (instan) + Supabase (di-debounce di background)
  // skipFloor (6 Sep 2026) - dipakai saat operator MENGETIK (onChange), biar angka yang lagi
  // diketik gak "snap back" ke floor tiap huruf/digit (UX buruk, kerasa kayak field gak bisa
  // diketik). Floor tetap ditegakkan cuma pas SELESAI mengetik (onBlur, lihat JSX di bawah) -
  // lewat confirm() kalau nilai akhirnya di bawah floor, biar operator bisa SENGAJA mengoreksi
  // entri lama yang salah (bukan cuma kena "gak bisa dikoreksi" tanpa jalan keluar).
  const updateQtyProses=(panelId:number,kode:string,proses:string,val:number,opts?:{skipFloor?:boolean})=>{
    if(isCellLocked(panelId,kode,proses))return;
    const floor=opts?.skipFloor?0:getLockedFloor(panelId,kode,proses);
    const panel=panelsMap[panelId];
    if(!panel)return;
    const cl=panel.checklist?.[kode]||{qty:0,qtyProses:{},progress:{},progressByDate:{},qtyProsesByDate:{}};
    const qtyKomp=cl.qty||0;
    // Cap Mekanik (29 Sep 2026) - qty gak boleh bikin persen tahap ini melebihi tahap sebelumnya
    // (mis. BENDING > POTONG), sama persis yang ditolak trigger DB. Ketikan di atas batas langsung
    // dipotong ke batas (petunjuk "maks N" tampil di bawah input), gak sampai dikirim ke server.
    const capMek=capQtyMekanik(panelId,kode,proses);
    const qtyProses=Math.min(Math.max(Number(val)||0,floor),qtyKomp,capMek?capMek.capQty:qtyKomp);
    const pct=qtyKomp>0?Math.min(100,Math.round((qtyProses/qtyKomp)*100)):0;
    const newChecklist={
      ...panel.checklist,
      [kode]:{
        ...cl,
        qtyProses:{...(cl.qtyProses||{}),[proses]:qtyProses},
        qtyProsesByDate:{
          ...(cl.qtyProsesByDate||{}),
          [proses]:{...((cl.qtyProsesByDate||{})[proses]||{}),[viewDate]:qtyProses}
        },
        progressByDate:{
          ...(cl.progressByDate||{}),
          [proses]:{...((cl.progressByDate||{})[proses]||{}),[viewDate]:pct}
        },
        progress:{...(cl.progress||{}),[proses]:pct},
      }
    };
    // update local instan - responsif tanpa jeda, gak nunggu network
    setPanelsMap(prev=>({...prev,[panelId]:{...panel,checklist:newChecklist}}));

    // penulisan ke Supabase di-debounce - cuma 1 request yang akhirnya dikirim per jeda ngetik
    const debounceKey=`${panelId}_${kode}_${proses}`;
    if(qtyWriteTimers.current[debounceKey])clearTimeout(qtyWriteTimers.current[debounceKey]);
    // Batas bawah Mekanik (29 Sep 2026) - angka di bawah tahap sesudahnya PASTI ditolak trigger:
    // jangan dikirim (termasuk batalin kiriman tertunda di atas), biar ngetik pelan gak memicu
    // tolak-pulihkan-popup di tengah ketikan. Keputusan akhir di onBlur (commitQtyFloorCheck).
    const bawahMek=batasBawahMekanik(panelId,kode,proses);
    if(bawahMek&&qtyProses<bawahMek.minQty){delete qtyWriteTimers.current[debounceKey];return;}
    qtyWriteTimers.current[debounceKey]=setTimeout(async()=>{
      delete qtyWriteTimers.current[debounceKey];
      // FIX (29 Sep 2026) - dulu hasil merge GAK PERNAH dicek: penolakan server (mis. trigger cap
      // Mekanik "BENDING tidak boleh melebihi POTONG") ketelan diam-diam, layar tetap nampilin
      // angka baru, checkpoint log tetap di-insert (log palsu), operator baru "tahu" pas Kunci
      // Progress dan itu pun dibilang "koneksi lambat". Sekarang: cek hasil (+retry singkat utk
      // kasus koneksi, konsisten jalur simpan lain); kalau gagal STOP (gak insert checkpoint/ccp),
      // server menolak -> kembalikan angka ke nilai tersimpan; koneksi -> angka dibiarkan (pola
      // optimistic lama, Kunci Progress nanti ikut bawa nilainya).
      let mergeErr:any=null;
      try{
        const{error}=await withRetry(()=>mergePanelChecklistDalam(panelId,{[kode]:{lama:panel.checklist?.[kode],baru:newChecklist[kode]}}));
        if(error)mergeErr=error;
      }catch(err){mergeErr=err;}
      if(mergeErr){
        const ditolakServer=klasifikasiErrorSimpan(mergeErr).jenis==="server";
        // Operator mungkin sudah ngetik angka baru selama request ini jalan (timer debounce baru
        // sudah terpasang) - jangan timpa ketikan terbarunya, request berikutnya yang menentukan.
        if(ditolakServer&&!qtyWriteTimers.current[debounceKey])await pulihkanKomponenDariServer(panelId,kode);
        // (16 Okt 2026) gagal karena sinyal -> simpan sementara di HP (lib/antreanSimpan.ts), dikirim otomatis nanti.
        // Isinya SAMA dgn langkah sukses di bawah: patch checklist + catatan simpanan (pct>0) + CCP proses biasa.
        if(!ditolakServer){
          const sudahAntre=bacaAntrean().some(x=>x.panelId===panelId&&x.kode===kode&&x.proses===proses);
          const taskA=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses===proses&&(t.komponen||[]).includes(kode));
          const idsA=(taskA?.pekerja_per_komponen||{})[kode]||[];
          const objA=idsA.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
          const namaA=objA.length>0?objA.map((w:any)=>w.nama).join(', '):user.nama;
          tambahAntrean({jenis:'Ketik qty',operator:user.nama,panelId,panelNama:panel.nama,kode,proses,pct,
            lama:panel.checklist?.[kode],baru:newChecklist[kode],
            checkpoint:pct>0?[{panel_id:panelId,kode_komponen:kode,proses,checkpoint:pct,pekerja_nama:namaA,tanggal:viewDate}]:[],
            ccp:PROSES_BIASA_CCP.includes(proses)?{panelId,kode,proses,tahap:null,pct,qtyDone:qtyProses,qtyTotal:qtyKomp,
              operatorNama:namaA,operatorAt:new Date().toISOString(),sudahDisimpan100:false,updatedBy:namaA}:null,
            tutupTimer:false,bersihkanWiring:false});
          // ketikan berikutnya saat masih offline cuma memperbarui antrean - jangan munculkan pesan lagi tiap ketik
          if(sudahAntre)return;
        }
        alertGagalSimpan(mergeErr,`Ketik qty ${proses} ${kode}`,{ref:{panelId,kode,proses},
          catatanServer:"Angka dikembalikan ke nilai yang tersimpan di server.",
          catatanKoneksi:"Angka DISIMPAN SEMENTARA di HP ini dan dikirim otomatis begitu sinyal kembali (lihat tanda ⏳ di atas). Jangan hapus data/cache aplikasi sebelum terkirim.",
        });
        return;
      }
      // FIX akar masalah "operator kosong" (audit investigasi-operator-kosong.md) - path INI
      // (ketik qty manual) persist LANGSUNG ke DB kayak PCT_STEPS lama, gak lewat "Kunci
      // Progress" yang nyatet progress_checkpoint_log - jadi progress bisa kesimpen tanpa jejak
      // operator SAMA SEKALI. Catat checkpoint di sini juga, sama persis pola updatePctManual.
      if(pct>0){
        const task=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses===proses&&(t.komponen||[]).includes(kode));
        const idsKomp=(task?.pekerja_per_komponen||{})[kode]||[];
        const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
        const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(', '):user.nama;
        try{
          const{error:cpErr}=await catatCheckpoint({
            panel_id:panelId,kode_komponen:kode,proses,checkpoint:pct,pekerja_nama:pekerjaNamaLog,tanggal:viewDate,
          });
          if(cpErr)console.error(`[Ketik qty ${proses} ${kode}] tersimpan, tapi insert progress_checkpoint_log gagal:`,cpErr);
        }catch(cpErr){console.error(`[Ketik qty ${proses} ${kode}] tersimpan, tapi insert progress_checkpoint_log gagal (retry habis):`,cpErr);}
      }
      // FASE 5 (21 Sep 2026) - DUAL-WRITE ke component_process_progress, KHUSUS "proses biasa"
      // (PROSES_BIASA_CCP). qty_done/qty_total DIISI (beda dari Fase 2/3/4 yang selalu null -
      // proses ini genuinely qty-based, lihat FASE5_PROSES_BIASA_DESIGN.md poin 4). Best-effort
      // (console.error, TIDAK alert/blok) - checklist di atas sudah berhasil tersimpan.
      if(PROSES_BIASA_CCP.includes(proses)){
        const task2=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses===proses&&(t.komponen||[]).includes(kode));
        const idsKomp2=(task2?.pekerja_per_komponen||{})[kode]||[];
        const workerObjs2=idsKomp2.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
        const pekerjaNamaCcp=workerObjs2.length>0?workerObjs2.map((w:any)=>w.nama).join(', '):user.nama;
        upsertComponentProcessProgress({
          panelId,kode,proses,tahap:null,pct,qtyDone:qtyProses,qtyTotal:qtyKomp,
          operatorNama:pekerjaNamaCcp,operatorAt:new Date().toISOString(),
          sudahDisimpan100:false,updatedBy:pekerjaNamaCcp,
        }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (updateQtyProses):",error);})
          .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (updateQtyProses) - ccp bisa nyangkut basi:",err));
      }
    },600);
  };

  // Ditegakkan pas SELESAI mengetik (onBlur qty input, 6 Sep 2026) - floor dari
  // getLockedFloor() DIBIARKAN dulu selagi ngetik (skipFloor:true di onChange), baru dicek di
  // sini sekali di akhir. Kalau nilai akhir di bawah floor, operator BISA sengaja mengoreksi
  // (mis. entri lama yang salah input) lewat confirm() eksplisit - bukan cuma "gak bisa apa-apa"
  // kayak sebelumnya. Batal -> nilai dikembalikan ke floor (perilaku lama, aman by default).
  const commitQtyFloorCheck=(panelId:number,kode:string,proses:string,typedVal:number)=>{
    // Batas bawah Mekanik (29 Sep 2026) - KERAS (server/trigger gak punya bypass), dicek duluan
    // sebelum floor tanggal lampau di bawah (yang itu masih bisa di-override lewat confirm).
    // Angka di bawah batas gak pernah dikirim (lihat updateQtyProses) - di sini operator dikasih
    // tau urutan koreksi yang benar & angka dikembalikan ke nilai tersimpan di server.
    const bawahMek=batasBawahMekanik(panelId,kode,proses);
    if(bawahMek&&typedVal<bawahMek.minQty){
      alert(`${proses} tidak bisa di bawah ${bawahMek.minQty} - ${bawahMek.prosesSesudah} komponen ini sudah ${bawahMek.pctSesudah}%.\n\nKalau memang mau koreksi turun, turunkan ${bawahMek.prosesSesudah} dulu (urutan koreksi: dari proses paling akhir ke POTONG), baru ${proses}. Kalau angka ${bawahMek.prosesSesudah} yang salah, hubungi Admin Produksi untuk koreksi.\n\nAngka dikembalikan ke nilai yang tersimpan.`);
      pulihkanKomponenDariServer(panelId,kode);
      return;
    }
    const floor=getLockedFloor(panelId,kode,proses);
    if(typedVal<floor){
      const ok=window.confirm(`Nilai ${typedVal} lebih rendah dari progress ${proses} yang sudah tercatat sebelumnya (${floor}). Ini akan MENGOREKSI progress ke bawah - yakin?`);
      if(!ok){updateQtyProses(panelId,kode,proses,floor);return;}
    }
  };

  const isWiringProses=(pr:string)=>pr==="WIRING CONTROL"||pr==="WIRING POWER";

  const canEditProgressKomponen=(task:any,kode:string,panelId:number,proses:string):boolean=>{
    if(proses==="PACKING"){
      const panel=panelsMap[panelId];
      const cl=panel?.qc_checklist||{};
      return QC_ITEMS.every(item=>cl[item.key]?.status==="lolos");
    }
    // BUSBAR sekarang punya alur & kartu sendiri (per-tahap, lihat simpanProgressTahapBusbar) -
    // gerbang lama (generic PCT_STEPS/canEditProgressKomponen) sengaja dimatiin buat BUSBAR
    // biar gak ke-pakai keliru sama jalur lama (pekerja_per_komponen buat BUSBAR sekarang
    // berbentuk object per-tahap, bukan array flat - gak kompatibel sama pengecekan generic ini).
    if(proses==="BUSBAR")return false;
    if(!isWiringProses(proses))return true;
    const ids=(task?.pekerja_per_komponen||{})[kode]||[];
    if(ids.length===0)return false;
    // Boleh ubah persentase selama timer lagi aktif ATAU udah pernah di-Selesai-in hari ini -
    // biar operator yang udah stop timer duluan tetap bisa catat progress, bukan cuma pas timer jalan.
    return ids.some((pid:number)=>!!timerAktif[`${panelId}_${kode}_${proses}_${pid}`]||!!timerSelesaiHariIni[`${panelId}_${kode}_${proses}_${pid}`]);
  };

  const canLockKomponen=(task:any,kode:string,panelId:number,proses:string):boolean=>{
    if(proses==="BUSBAR")return false;
    if(!isWiringProses(proses))return true;
    const ids=(task?.pekerja_per_komponen||{})[kode]||[];
    if(ids.length===0)return false;
    return ids.some((pid:number)=>timerSelesaiHariIni[`${panelId}_${kode}_${proses}_${pid}`]);
  };

  const startTimer=async(pekerjaId:number,panelId:number,kode:string,proses:string,_tanggalKartu:string,tahap?:string)=>{
    // (23 Okt 2026, bug B - insiden RIFKI/FAHRI 544 FS.4 & 9 timer BUSBAR 521) tanggal timer = HARI KERJA saat mulai (WIB; 00.00-06.59 = hari sebelumnya, shift malam - lib/tanggalWib),
    // BUKAN tanggal kartu yang sedang dibuka (viewDate bisa digeser < >). Parameter tanggal kartu dibiarkan (pemanggil
    // tidak berubah) tapi tidak dipakai utk menulis.
    // (12 Nov 2026, keputusan user) hari kerja berganti & shift belum dipilih ulang -> timer baru ditahan (banner di atas).
    if(tahanTimerBaru(wsKey))return;
    // (Rilis B1) komponen bertanda "tidak diperlukan" admin tidak bisa dimulai - cek SERVER saat klik (BUSBAR dgn tahap ikut;
    // T4: + 7 proses mekanik; proses lain tanpa query). Cek gagal: WIRING ditolak (pesan koneksi), BUSBAR & mekanik tetap boleh. Pesan dibatasi 5 dtk.
    // (B1.1 M1 / B1.2 K-1,K-2) selama cek (tanda maks 4 dtk lib/tandaOperator BATAS_CEK_TANDA_MS, lalu cekMulaiWiring) tombol
    // kartu ini "..." & nonaktif lewat loading PER KARTU (cekMulaiKartu), dilepas SESUDAH cekMulaiWiring selesai - setelah
    // timerLoading lama terpasang, jadi tidak ada jeda tombol aktif. (K4) ditolak karena tanda -> peta tanda dimuat ulang.
    const kunciKartu=timerKey(panelId,kode,proses,pekerjaId,tahap);
    const lepasCekKartu=()=>{if(FITUR_TIDAK_DIPERLUKAN)aturCekMulai(kunciKartu,false);};
    if(FITUR_TIDAK_DIPERLUKAN){
      aturCekMulai(kunciKartu,true);
      let putusan;
      try{putusan=await periksaMulaiTanda(supabase,panelId,kode,proses);}catch(err){lepasCekKartu();throw err;} // jaga-jaga: cekTandaServer menangkap galat
      if(!putusan.boleh){
        lepasCekKartu();
        pesanTandaDitolak(panelId,kode,proses,putusan.alasan);
        if(putusan.alasan==="bertanda")muatTanda(panelIdsRenhar(renharRef.current));
        return;
      }
    }
    const tanggal=hariKerjaWib();
    // (25 Nov 2026, Tahap 4.2) WIRING CONTROL/POWER yang sudah tuntas & tersimpan tidak bisa dimulai lagi - dicek ke server
    // + antrean offline (lib/kunciMulaiWiring). Admin membuka kembali lewat Detail Progres. Proses lain tidak diperiksa.
    if(!tahap&&PROSES_KUNCI_MULAI.includes(proses)){
      let hasilCek;
      try{hasilCek=await cekMulaiWiring(panelId,kode,proses,tanggal);}catch(err){lepasCekKartu();throw err;}
      if(hasilCek!=="boleh"){lepasCekKartu();pesanMulaiDitolak(panelId,kode,proses,hasilCek);return;}
    }
    const key=kunciKartu;
    setTimerLoading(key);
    lepasCekKartu();
    // Query builder Supabase sekali-pakai per .await() - dibungkus fungsi biar bisa dipanggil
    // ulang (dibangun fresh tiap kali), dipakai baik buat cek awal maupun re-cek di dalam retry
    // insert di bawah.
    // BUG FIX (16 Sep 2026, dilaporkan user - timer WIRING gak nongol di Renhar padahal jalan di
    // operator) - dulu query ini TANPA .eq("tanggal",tanggal), jadi kalau operator ini punya row
    // "aktif" (selesai=null) yang nyangkut dari HARI LAIN (timer ketinggalan jalan - lihat audit
    // 7 Agu 2026, ghost timer), start timer HARI INI diam-diam nyambung ke row lama itu, bukan
    // bikin baris baru - klien nunjukin "jalan" (state timerAktif keisi), tapi baris di DB tetap
    // bertanggal lama, jadi gak pernah kelolos filter tanggal=hari-ini punya Renhar. Sekarang
    // ikut cocokkan tanggal juga - row lama beda tanggal dianggap BUKAN match, timer baru
    // bertanggal benar dibikin, row lama dibiarkan apa adanya (tetap kedeteksi lewat mekanisme
    // reminder/Timer Aktif yang sudah ada, gak disentuh di sini).
    const queryAktif=()=>{
      let q=supabase.from("fcs_timer_kerja")
        .select("*").eq("pekerja_id",pekerjaId).eq("panel_id",panelId)
        .eq("kode_komponen",kode).eq("proses",proses).eq("tanggal",tanggal).is("selesai",null);
      q=tahap?q.eq("tahap",tahap):q.is("tahap",null);
      return q.order("mulai",{ascending:false}).limit(1).maybeSingle();
    };
    try{
      const{data:existing}=await withRetry(queryAktif);
      if(existing){
        setTimerAktif(prev=>({...prev,[key]:existing}));
        setTimerPernahMulai(prev=>({...prev,[key]:true}));
        return;
      }
      // BUG FIX 5 Sep 2026 (race condition timer dobel) - dulu withRetry() di bawah langsung
      // retry INSERT mentah kalau timeout/gagal. Insert gak idempotent - kalau attempt
      // sebelumnya SUKSES di server tapi responsnya telat/hilang di klien (umum di koneksi
      // pabrik lambat/putus-putus, alasan withRetry ada), attempt retry berikutnya insert
      // baris KEDUA buat kombinasi pekerja+panel+komponen+proses yang sama persis (timer
      // dobel, double-counting durasi kerja di laporan). Sekarang tiap attempt re-cek dulu
      // apakah timer aktif SUDAH ada (mungkin dari attempt sebelumnya yang sukses tapi
      // responsnya gagal ke klien) sebelum insert - kalau ketemu, PAKAI itu, bukan insert
      // baris baru.
      const{data,error}=await withRetry(async()=>{
        const{data:already}=await queryAktif();
        if(already)return{data:already,error:null};
        // (12 Nov 2026, tahap D) shift sesi login ikut disimpan - lib/timerShift (jatuh balik tanpa shift bila kolom belum ada).
        const hasil=await insertTimerKerja(supabase,{
          pekerja_id:pekerjaId,panel_id:panelId,kode_komponen:kode,proses,tanggal,mulai:new Date().toISOString(),tahap:tahap||null
        },bacaShiftSesi(wsKey));
        // BUG FIX (20 Sep 2026) - constraint DB fcs_timer_kerja_satu_aktif (migration terkait,
        // partial unique index max 1 baris aktif per kombinasi) sekarang JADI JARING PENGAMAN
        // TERAKHIR kalau cek queryAktif() di atas lolos gara-gara race (2 pemanggilan startTimer
        // paralel, atau retry attempt sebelumnya belum ke-commit pas attempt ini jalan - lihat
        // komentar panjang soal withTimeout gak cancel request asli). INSERT kedua yang bentrok
        // GAGAL dgn unique_violation (23505) - itu BUKAN kegagalan beneran, itu tandanya baris
        // yang kita mau udah ada (dibikin race satunya) - fetch & pakai itu, JANGAN alert error
        // ke operator utk kondisi yang sebenarnya sukses ini.
        if(hasil.error?.code==="23505"){
          const{data:existing}=await queryAktif();
          if(existing)return{data:existing,error:null};
        }
        return hasil;
      });
      if(error){
        alertGagalSimpan(error,`Mulai timer ${proses} ${kode} panel ${panelId}`,{ref:{panelId,kode,proses,tahap},aksi:"mulai timer",catatanServer:"Laporkan ke admin beserta pesan ini."});
        return;
      }
      if(data){
        setTimerAktif(prev=>({...prev,[key]:data}));
        setTimerPernahMulai(prev=>({...prev,[key]:true}));
        setTimerHariIni(prev=>prev.some((t:any)=>t.id===data.id)||!timerMilikKartu(data,viewDate)?prev:[...prev,data]);
        // (22 Okt 2026, operator harian) memulai timer = otomatis masuk daftar operator komponen itu hari itu
        await pastikanDiDaftar(pekerjaId,panelId,kode,proses,tanggal,tahap);
      }
    }catch(err:any){
      // (29 Sep 2026) dulu selalu "koneksi bermasalah" - sekarang lewat helper bersama.
      alertGagalSimpan(err,`Mulai timer ${proses} ${kode} panel ${panelId}`,{ref:{panelId,kode,proses,tahap},aksi:"mulai timer",ulangi:"Mulai",catatanServer:"Laporkan ke admin beserta pesan ini."});
    }finally{
      setTimerLoading(null);
    }
  };

  const stopTimer=async(pekerjaId:number,panelId:number,kode:string,proses:string,tahap?:string)=>{
    const key=timerKey(panelId,kode,proses,pekerjaId,tahap);
    const timer=timerAktif[key];
    if(!timer)return;
    setTimerLoading(key);
    let berhasil=false;
    try{
      // (25 Nov 2026, Tahap 3b M2) .is("selesai",null): state timerAktif HP ini bisa basi (realtime putus) - timer yang sudah
      // ditutup perangkat lain tidak boleh ditimpa waktu selesainya (durasi membengkak). Sama dgn penjaga Force Close/
      // pengingat/tutupTimerKomponen. Timer yang masih berjalan tetap ditutup seperti biasa.
      const{error}=await withRetry(()=>supabase.from("fcs_timer_kerja").update({selesai:new Date().toISOString()}).eq("id",timer.id).is("selesai",null));
      if(error){
        alertGagalSimpan(error,`Selesai-in timer ${proses} ${kode} panel ${panelId}`,{ref:{panelId,kode,proses,tahap},aksi:"selesai-in timer",catatanServer:"Laporkan ke admin beserta pesan ini."});
        return;
      }
      setTimerAktif(prev=>{const n={...prev};delete n[key];return n;});
      setTimerSelesaiHariIni(prev=>({...prev,[key]:true}));
      berhasil=true;
    }catch(err:any){
      // (29 Sep 2026) dulu selalu "koneksi bermasalah" - sekarang lewat helper bersama.
      alertGagalSimpan(err,`Selesai-in timer ${proses} ${kode} panel ${panelId}`,{ref:{panelId,kode,proses,tahap},aksi:"selesai-in timer",ulangi:"Selesai",catatanServer:"Laporkan ke admin beserta pesan ini."});
    }finally{
      setTimerLoading(null);
    }
    // Cek apakah progress sudah 100% dan lebih cepat dari rencana - kirim notifikasi.
    // FIX (29 Sep 2026) - dulu di DALAM try yang sama: kalau langkah tambahan ini error, operator
    // dapat "Gagal selesai-in timer - koneksi bermasalah" padahal timer-nya SUDAH berhenti.
    // Sekarang cuma jalan kalau stop sukses, error-nya best-effort (di-log, gak di-alert).
    if(berhasil&&!tahap){
      try{await cekDanKirimNotifikasiAvailable(pekerjaId,panelId,kode,proses);}
      catch(err){console.error(`[Selesai-in timer ${proses} ${kode}] timer sudah berhenti, cek notifikasi gagal:`,err);}
    }
  };

  // AUDIT FIX (7 Agu 2026): safety net ghost timer - dicek langsung ke data live, 14 dari 15
  // timer "aktif" di Timer Aktif tab ternyata ghost (progress komponen udah 100% tersimpan,
  // timer-nya gak pernah ke-stop - root cause: simpan-progress dan stop-timer itu 2 tombol/2 aksi
  // TERPISAH, gak atomik, operator bisa berhasil simpan progress 100% tanpa timer ikut ke-stop
  // kalau lupa/gagal klik Selesai). Dipanggil SETELAH progress berhasil tersimpan (bukan di dalam
  // try/catch yang sama) - REUSE stopTimer() apa adanya, gak ada logic stop baru. Kegagalan di
  // sini best-effort, gak boleh dianggap gagalin progress yang udah kesimpen di atas.
  const autoStopTimerJikaSelesai=async(panelId:number,kode:string,proses:string,pct:number,operatorIds:number[],tahap?:string)=>{
    if(pct<100)return;
    for(const pid of operatorIds){
      if(timerAktif[timerKey(panelId,kode,proses,pid,tahap)]){
        try{await stopTimer(pid,panelId,kode,proses,tahap);}catch{/* best-effort, progress utama udah aman */}
      }
    }
    // (15 Okt 2026) Jaring kedua: timer yang TIDAK ada di state perangkat ini / milik operator di luar tim
    // penyimpan (mulai dari HP lain) - dibaca langsung dari DB & ditutup. Lihat lib/tutupTimerKomponen.ts.
    await tutupTimerKomponenSelesai(panelId,kode,proses,tahap);
  };

  const cekDanKirimNotifikasiAvailable=async(pekerjaId:number,panelId:number,kode:string,proses:string)=>{
    const panel=panelsMap[panelId];
    if(!panel)return;
    const pct=panel.checklist?.[kode]?.progress?.[proses]||0;
    if(pct<100)return;
    // Cari tanggal TERJAUH di mana komponen ini sudah di-assign manual di raw_schedule
    // (ini jadi acuan "rencana selesai" - bukan dari rentangTanggal lagi, tapi dari assignment manual planner)
    const{data:rawRows}=await supabase.from("raw_schedule").select("schedule").eq("panel_id",panelId).eq("proses",proses);
    let tanggalRencanaSelesai:string|null=null;
    for(const row of rawRows||[]){
      for(const[tglKey,entries] of Object.entries(row.schedule||{}) as [string,any[]][]){
        for(const entry of entries){
          if((entry.komponen||[]).includes(kode)){
            if(!tanggalRencanaSelesai||tglKey>tanggalRencanaSelesai)tanggalRencanaSelesai=tglKey;
          }
        }
      }
    }
    if(!tanggalRencanaSelesai)return;
    const hariIni=getLocalDateStr();
    if(hariIni>=tanggalRencanaSelesai)return; // tidak lebih cepat, tidak perlu notifikasi
    const pekerja=pekerjaList.find((p:any)=>p.id===pekerjaId);
    const allItems=getEffCfg(panel.tipe)?.wps.flatMap((w:any)=>w.items)||[];
    const namaKomponen=allItems.find((it:any)=>it.kode===kode)?.nama||kode;
    await supabase.from("fcs_notifikasi").insert({
      tipe:"available",pekerja_id:pekerjaId,pekerja_nama:pekerja?.nama||"",
      panel_id:panelId,panel_nama:panel.nama,kode_komponen:kode,nama_komponen:namaKomponen,proses,
      tanggal_rencana_selesai:tanggalRencanaSelesai,tanggal_aktual_selesai:hariIni,
    });
  };

    // Gabungin semua kode per taskId jadi SATU map sebelum ditulis, biar gak saling overwrite.
    // Dua lapis proteksi race:
    // 1. Serialisasi per taskId lewat pekerjaPerKomponenQueue - panggilan yang nembak nyaris
    //    bersamaan (bulk ATAU satu-satu dari qty onChange) diantre, gak jalan interleaved.
    // 2. Base map buat merge diambil FRESH dari DB (bukan renhar di state lokal yang bisa
    //    lag dari render), biar gak ketinggalan tulisan dari panggilan lain yang barusan lewat.
    // (22 Okt 2026) getter menerima daftar SEKARANG dari DB (utk menambah tanpa menimpa) & error tidak lagi diabaikan.
    // Hasil: true bila semua tersimpan.
    const updatePekerjaPerKomponenBatch=async(rowsToAssign:any[],getPekerjaIds:(r:any,sekarang:number[])=>number[]):Promise<boolean>=>{
      let semuaOk=true;
      const byTask=new Map<number,any[]>();
      rowsToAssign.forEach(r=>{
        if(!byTask.has(r.task.id))byTask.set(r.task.id,[]);
        byTask.get(r.task.id)!.push(r);
      });
      for(const[taskId,rowsSatuTask] of byTask){
        const prevInQueue=pekerjaPerKomponenQueue.current[taskId]||Promise.resolve();
        const thisWrite=prevInQueue.then(async()=>{
          const{data:fresh,error:freshErr}=await supabase.from("renhar").select("pekerja_per_komponen").eq("id",taskId).maybeSingle();
          if(freshErr){semuaOk=false;alertGagalSimpan(freshErr,`Baca daftar operator tugas ${taskId}`,{aksi:"simpan operator",catatanServer:"Laporkan ke admin beserta pesan ini."});return;}
          const baseMap=fresh?.pekerja_per_komponen||{};
          const newMap={...baseMap};
          rowsSatuTask.forEach(r=>{
            if(r.tahap){
              // BUSBAR per-tahap: merge ke object nested, JANGAN timpa tahap lain yang udah keisi.
              // WAJIB baca existing dari newMap (akumulator yang lagi jalan), BUKAN baseMap (state
              // awal sebelum batch ini) - kalau baca dari baseMap, beberapa tahap dari KODE YANG
              // SAMA dalam SATU batch (kejadian nyata pas bulk-assign operator BUSBAR sekaligus ke
              // semua tahap) bakal saling timpa satu sama lain, cuma tahap TERAKHIR yang keselamet.
              // AUDIT FIX (5 Agu 2026): kalau existing MASIH array flat (kasus PASANG KOMPONEN
              // Box Control/Pintu yang udah punya operator dari SEBELUM fitur tahap ASSEMBLING/
              // WIRING ada), dulu langsung dibuang diganti objek tahap kosong - operator lama
              // HILANG PERMANEN kalau tahap WIRING kebetulan disimpan duluan sebelum ASSEMBLING
              // sempat di-resave manual. Sekarang migrasi dulu: array flat lama jadi tahap
              // "ASSEMBLING" (tahap yang eksis duluan secara historis, konsisten sama
              // getPasangKomponenOperatorIds di sisi baca) sebelum tahap yang lagi disimpan
              // di-merge di atasnya.
              const existingRaw=newMap[r.kode];
              const existingForKode=Array.isArray(existingRaw)?{ASSEMBLING:existingRaw}:((existingRaw&&typeof existingRaw==="object")?existingRaw:{});
              newMap[r.kode]={...existingForKode,[r.tahap]:getPekerjaIds(r,(existingForKode[r.tahap]||[]).map(Number))};
            } else {
              const sekarang=Array.isArray(newMap[r.kode])?newMap[r.kode].map(Number):[];
              newMap[r.kode]=getPekerjaIds(r,sekarang);
            }
          });
          const{error}=await supabase.from("renhar").update({pekerja_per_komponen:newMap}).eq("id",taskId);
          if(!error){
            setRenhar(prev=>prev.map((t:any)=>t.id===taskId?{...t,pekerja_per_komponen:newMap}:t));
          } else {
            semuaOk=false;
            alertGagalSimpan(error,`Simpan daftar operator tugas ${taskId}`,{aksi:"simpan operator",ulangi:"Simpan",catatanServer:"Laporkan ke admin beserta pesan ini."});
          }
        });
        pekerjaPerKomponenQueue.current[taskId]=thisWrite.catch(()=>{});
        try{await thisWrite;}catch(err:any){semuaOk=false;alertGagalSimpan(err,`Simpan daftar operator tugas ${taskId}`,{aksi:"simpan operator",ulangi:"Simpan"});}
      }
      return semuaOk;
    };
    // Assign SATU komponen (dipanggil dari modal "Pilih Operator" per-komponen individual di
    // tabel desktop) - didelegasikan ke versi batch yang udah dibenerin (serialisasi + fetch
    // fresh dari DB sebelum merge), biar gak ada lagi jalur terpisah yang masih rawan stale-
    // closure race (baca renhar state lokal yang bisa lag, nimpa balik assignment kode lain
    // di task yang sama kalau ada penulisan lain yang nyaris bersamaan).
    // (22 Okt 2026) updatePekerjaPerKomponen/updateOperatorBusbarTahap digantikan simpanEditOperator (konfirmasi hentikan /
    // salah pilih + log GANTI OPERATOR); semua tetap menulis lewat updatePekerjaPerKomponenBatch.
    // ── OPERATOR HARIAN (22 Okt 2026, aturan final user) ──
    // Memulai timer = orang itu otomatis masuk daftar komponen tsb (tugas renhar tanggal itu). Tanpa tugas (kartu dari
    // hari lain) tidak ada daftar yang bisa diisi - dilewati (Kesehatan Data K20 menandainya).
    const pastikanDiDaftar=async(pekerjaId:number,panelId:number,kode:string,proses:string,tanggal:string,tahap?:string|null)=>{
      const task=renharRef.current.find((t:any)=>Number(t.panel_id||t.panelId)===Number(panelId)&&t.proses===proses&&t.tanggal===tanggal&&(t.komponen||[]).includes(kode));
      if(!task)return;
      const raw=(task.pekerja_per_komponen||{})[kode];
      const sudah=(tahap?(raw&&typeof raw==="object"&&!Array.isArray(raw)?raw[tahap]||[]:(Array.isArray(raw)&&tahap==="ASSEMBLING"?raw:[])):(Array.isArray(raw)?raw:[])).map(Number);
      if(sudah.includes(Number(pekerjaId)))return;
      const ok=await updatePekerjaPerKomponenBatch([{task:{id:task.id},kode,tahap:tahap||undefined}],(_r,sekarang)=>sekarang.includes(Number(pekerjaId))?sekarang:[...sekarang,Number(pekerjaId)]);
      if(ok)catatGantiOperator(task,kode,tahap,sudah,[...sudah,Number(pekerjaId)],"mulai timer");
    };
    const namaPekerja=(id:any)=>pekerjaList.find((p:any)=>Number(p.id)===Number(id))?.nama||`#${id}`;
    const catatGantiOperator=(task:any,kode:string,tahap:string|null|undefined,lama:number[],baru:number[],cara:string)=>{
      const fmt=(ids:number[])=>ids.length?ids.map(namaPekerja).join(", "):"-";
      supabase.from("activity_log").insert({
        user_name:user.nama,action:"GANTI OPERATOR",module:"operator",halaman:"Vista Pekerja",panel:task?.panel||null,proyek:task?.proyek||null,
        description:`${task?.proses||""}${tahap?"/"+tahap:""} ${kode} panel ${task?.panel||task?.panel_id} (${task?.tanggal||viewDate}): ${fmt(lama)} -> ${fmt(baru)} [${cara}]`,
      }).then(({error:e}:any)=>{if(e)console.error("log ganti operator gagal:",e);});
    };
    // Tombol Selesai: hentikan SEMUA timer yang masih berjalan utk panel+komponen+PROSES(+tahap) yang sama, milik siapa pun &
    // apa pun kolom tanggal-nya (proses lain di komponen yang sama TIDAK disentuh) (bukan hanya orang
    // yang ada di daftar) - stopTimer dulu utk yang ada di state perangkat ini (notifikasi selesai-lebih-cepat tetap
    // jalan), lalu sisanya langsung dari DB.
    const selesaiSemuaTimer=async(panelId:number,kode:string,proses:string,tahap?:string|null)=>{
      const lokal=timerHariIni.filter((t:any)=>!t.selesai&&t.panel_id===panelId&&t.kode_komponen===kode&&t.proses===proses&&(t.tahap||null)===(tahap||null));
      for(const t of lokal){if(timerAktif[timerKey(panelId,kode,proses,t.pekerja_id,tahap)])await stopTimer(t.pekerja_id,panelId,kode,proses,tahap||undefined);}
      const{error}=await hentikanTimerKomponenHari(panelId,kode,proses,null,tahap); // (23 Okt) semua yang berjalan, apa pun tanggal
      if(error)alertGagalSimpan(error,`Selesai-in semua timer ${proses} ${kode} panel ${panelId}`,{ref:{panelId,kode,proses,tahap:tahap||undefined},aksi:"selesai-in timer",ulangi:"Selesai",catatanServer:"Laporkan ke admin beserta pesan ini."});
      // (25 Nov 2026, Tahap 3b M1) selalu muat ulang: n=0 bisa berarti timer sudah ditutup di tempat lain sementara state HP
      // basi (realtime putus) - tanpa muat ulang kartu (Tahap 3) & tombol "Selesai" tertinggal tanpa efek.
      await refreshTimerData();
    };
    // (Rilis B1) tombol Selesai kartu bertanda "tidak diperlukan": tutup SEMUA timer berjalan komponen+proses ini (semua tahap
    // yang masih berjalan, milik siapa pun) lewat selesaiSemuaTimer yang sudah ada. Klik ganda diabaikan selama berjalan.
    const selesaiTimerBertanda=async(panelId:number,kode:string,proses:string)=>{
      if(selesaiBertandaSibuk)return;
      setSelesaiBertandaSibuk(`${panelId}_${kode}_${proses}`);
      try{
        const daftarTahap=tahapTimerBerjalan(timerHariIni,panelId,kode,proses);
        for(const tahap of (daftarTahap.length?daftarTahap:[null]))await selesaiSemuaTimer(panelId,kode,proses,tahap);
      }catch(err){ // (B1.1 M2) withRetry melempar setelah percobaan habis - jangan diam; tombol aktif lagi (finally)
        console.error(`[selesaiTimerBertanda] ${proses} ${kode} panel ${panelId} gagal:`,err);
        alertGagalSimpan(err,`Selesai-in timer ${proses} ${kode} panel ${panelId} (tidak diperlukan)`,{ref:{panelId,kode,proses},aksi:"selesai-in timer",ulangi:"Selesai",catatanServer:"Laporkan ke admin beserta pesan ini."});
        void refreshTimerData();
      }finally{setSelesaiBertandaSibuk(null);}
    };
    // Simpan Edit Operator: orang yang DIKELUARKAN & timernya masih berjalan -> konfirmasi hentikan (dia sempat
    // mengerjakan, tetap tercatat) atau SALAH PILIH (timer hari ini dibatalkan lewat RPC batalkan_timer_salah_pilih,
    // dipindah ke log batal, tidak dihitung). Orang dikeluarkan yang timernya sudah selesai hari ini: ditawari salah pilih.
    const simpanEditOperator=async(taskId:number,kode:string,tahap:string|null|undefined,baruIds:number[])=>{
      const task=renharRef.current.find((t:any)=>t.id===taskId);
      const raw=(task?.pekerja_per_komponen||{})[kode];
      const lama:number[]=(tahap?(raw&&typeof raw==="object"&&!Array.isArray(raw)?raw[tahap]||[]:[]):(Array.isArray(raw)?raw:[])).map(Number);
      const panelId=Number(task?.panel_id||task?.panelId);
      const proses=task?.proses||"";
      const timerKode=timerHariIni.filter((t:any)=>t.panel_id===panelId&&t.kode_komponen===kode&&t.proses===proses&&(t.tahap||null)===(tahap||null));
      const keluar=[...new Set([...lama,...timerKode.map((t:any)=>Number(t.pekerja_id))])].filter(id=>!baruIds.includes(id));
      const hentikan:number[]=[];const batal:number[]=[];
      for(const id of keluar){
        const milik=timerKode.filter((t:any)=>Number(t.pekerja_id)===id);
        if(milik.length===0)continue;
        const jalan=milik.some((t:any)=>!t.selesai);
        if(jalan){
          if(window.confirm(`${namaPekerja(id)} masih punya timer BERJALAN di ${kode}.\n\nOK = hentikan timernya (dia SEMPAT mengerjakan, tetap tercatat hari ini).\nCancel = pilihan lain (salah pilih / batal simpan).`)){hentikan.push(id);continue;}
          if(window.confirm(`${namaPekerja(id)} SALAH PILIH (tidak mengerjakan ${kode})?\n\nOK = batalkan timer ${namaPekerja(id)} hari ini (dipindah ke log batal, tidak dihitung jam kerja).\nCancel = batal simpan, daftar tidak diubah.`)){batal.push(id);continue;}
          return;
        }
        if(window.confirm(`${namaPekerja(id)} sudah tercatat mengerjakan ${kode} hari ini (timer selesai).\n\nOK = tetap tercatat (hanya dikeluarkan dari daftar).\nCancel = SALAH PILIH, batalkan catatan timernya hari ini.`))continue;
        batal.push(id);
      }
      for(const id of hentikan)for(const t of timerKode.filter((x:any)=>Number(x.pekerja_id)===id&&!x.selesai)){
        const{error}=await withRetry(()=>supabase.from("fcs_timer_kerja").update({selesai:new Date().toISOString()}).eq("id",t.id).is("selesai",null));
        if(error){alertGagalSimpan(error,`Hentikan timer ${namaPekerja(id)} ${kode}`,{aksi:"selesai-in timer",catatanServer:"Laporkan ke admin beserta pesan ini."});return;}
      }
      if(batal.length){
        const ids=timerKode.filter((t:any)=>batal.includes(Number(t.pekerja_id))).map((t:any)=>t.id);
        const{error}=await supabase.rpc("batalkan_timer_salah_pilih" as any,{p_timer_ids:ids,p_alasan:`Salah pilih operator (Edit Operator): ${batal.map(namaPekerja).join(", ")} tidak mengerjakan ${proses} ${kode}`,p_oleh:user.nama,p_sumber:"operator"} as any);
        if(error){alertGagalSimpan(error,`Batalkan timer salah pilih ${kode}`,{aksi:"batalkan timer",catatanServer:"Laporkan ke admin beserta pesan ini."});return;}
      }
      const ok=tahap?await updatePekerjaPerKomponenBatch([{task:{id:taskId},kode,tahap}],()=>baruIds):await updatePekerjaPerKomponenBatch([{task:{id:taskId},kode}],()=>baruIds);
      if(ok&&task)catatGantiOperator(task,kode,tahap,lama,baruIds,"Edit Operator"+(hentikan.length?`; dihentikan: ${hentikan.map(namaPekerja).join(", ")}`:"")+(batal.length?`; salah pilih (timer dibatalkan): ${batal.map(namaPekerja).join(", ")}`:""));
      if(hentikan.length||batal.length)await refreshTimerData();
      // orang yang DITAMBAHKAN saat timer komponen ini sedang berjalan -> tawarkan langsung mulai
      const masuk=baruIds.filter(id=>!lama.includes(id)&&!timerKode.some((t:any)=>Number(t.pekerja_id)===id&&!t.selesai));
      const adaJalan=timerKode.some((t:any)=>!t.selesai&&!hentikan.includes(Number(t.pekerja_id))&&!batal.includes(Number(t.pekerja_id)));
      if(ok&&masuk.length&&adaJalan&&window.confirm(`Mulai timer untuk ${masuk.map(namaPekerja).join(", ")} sekarang?`)){
        for(const id of masuk)await startTimer(id,panelId,kode,proses,viewDate,tahap||undefined);
      }
    };
    // Assign operator + LANGSUNG start timer buat SATU tahap spesifik (misal FABRIKASI) di SEMUA
    // komponen dalam satu grup BUSBAR sekaligus - satu kali pilih tahap+operator, gak perlu klik
    // Mulai satu-satu per panel lagi. Sengaja per-SATU-tahap (bukan ke-4 sekaligus) karena alur
    // kerja lapangan-nya emang gitu: fabrikasi banyak part dalam satu sesi, plating/pasang
    // biasanya sesi/orang lain - beda dari proses lain yang satu operator ngerjain satu komponen
    // utuh dari awal sampai akhir.
    // (4 Des 2026) tahap BUSBAR komponen ini sudah 100%? - Mulai Bareng melewati komponen ini (insiden SDP-POMPA: tahap
    // yang sudah selesai dimulai ulang lalu timer tertinggal jalan). Sumber sama dgn kartu tahap (getBusbarTahapState).
    // Tiga keadaan: "tidakAda" = komponen ini tidak punya tahap itu (mis. panel busbar-saja tanpa PASANG/HEATSHRINK, grup
    // dibentuk per nama komponen lintas jenis panel) -> juga dilewati, jangan buat timer tahap yang tidak ada di kartunya.
    const keadaanTahapBusbar=(r:{panelId:number;kode:string},tahap:string):"tidakAda"|"sudah100"|"belum"=>{
      const panel=panelsMap[r.panelId];
      if(!getUrutanTahapBusbar(r.kode,panel?.tipe).includes(tahap))return "tidakAda";
      const st=getBusbarTahapState(panel?.checklist?.[r.kode]||{},r.kode,panel?.tipe)?.[tahap];
      return st&&(st.sudahDisimpan100||(Number(st.progress)||0)>=100)?"sudah100":"belum";
    };
    const bulkAssignBusbarOperatorAndStart=async(rowsGroupSemua:{panelId:number;kode:string;task:unknown}[],tahap:string,pekerjaIds:number[])=>{
      const rowsGroup=rowsGroupSemua.filter((r)=>keadaanTahapBusbar(r,tahap)==="belum" // sudah 100% / tanpa tahap itu dilewati
        &&!(FITUR_TIDAK_DIPERLUKAN&&kodeDikecualikan(r.panelId,"BUSBAR",r.kode))); // (Rilis B1) bertanda admin dilewati
      if(rowsGroup.length===0)return;
      if(tahanTimerBaru(wsKey))return; // (12 Nov 2026) ditahan SEBELUM assign: hindari operator ter-assign tanpa timer
      const flatRows=rowsGroup.map((r:any)=>({task:r.task,kode:r.kode,tahap}));
      await updatePekerjaPerKomponenBatch(flatRows,()=>pekerjaIds);
      for(const r of rowsGroup){
        for(const pid of pekerjaIds){
          await startTimer(pid,r.panelId,r.kode,"BUSBAR",viewDate,tahap);
        }
      }
    };

    const bulkAssignAndStart=async(_proses:string,rowsToAssign:any[],pekerjaIds:number[])=>{
      // Cuma assign operator, TIDAK auto-start timer.
      // Operator klik tombol Mulai manual satu-satu per komponen.
      await updatePekerjaPerKomponenBatch(rowsToAssign,()=>pekerjaIds);
    };

    const bulkAssignAndStartDesktop=async(proses:string,rowsToAssign:any[],pekerjaIds:number[])=>{
      if(tahanTimerBaru(wsKey))return; // (12 Nov 2026) ditahan SEBELUM assign: hindari operator ter-assign tanpa timer
      // Khusus desktop: assign operator SEKALIGUS start timer buat semua baris terkumpul.
      if(FITUR_TIDAK_DIPERLUKAN)rowsToAssign=rowsToAssign.filter((r:{panelId:number;kode:string})=>!kodeDikecualikan(r.panelId,proses,r.kode)); // (Rilis B1)
      await updatePekerjaPerKomponenBatch(rowsToAssign,()=>pekerjaIds);
      for(const r of rowsToAssign){
        for(const pid of pekerjaIds){
          await startTimer(pid,r.panelId,r.kode,proses,viewDate);
        }
      }
    };

    const bulkStopDesktop=async(proses:string,rowsToStop:any[])=>{
      for(const r of rowsToStop){
        await selesaiSemuaTimer(r.panelId,r.kode,proses); // (22 Okt) termasuk timer orang di luar daftar
        const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
        for(const pid of idsKomp){
          const key=`${r.panelId}_${r.kode}_${proses}_${pid}`;
          if(timerAktif[key]){
            await stopTimer(pid,r.panelId,r.kode,proses);
          }
        }
      }
    };

    // Khusus POTONG: operator = pekerja yang lagi login (gak ada picker), assign + start timer sekaligus.
    const startUntukUserSendiri=async(proses:string,rowsToAssign:any[])=>{
      if(tahanTimerBaru(wsKey))return; // (12 Nov 2026) ditahan SEBELUM assign: hindari operator ter-assign tanpa timer
      await updatePekerjaPerKomponenBatch(rowsToAssign,(_r,sekarang)=>sekarang.includes(Number(user.id))?sekarang:[...sekarang,Number(user.id)]); // (22 Okt) tambah, bukan timpa
      for(const r of rowsToAssign){
        await startTimer(user.id,r.panelId,r.kode,proses,viewDate);
      }
    };

  const updatePctManual=async(panelId:number,kode:string,proses:string,pct:number)=>{
    const panel=panelsMap[panelId];
    if(!panel)return;
    const cl=panel.checklist?.[kode]||{qty:0,qtyProses:{},progress:{},progressByDate:{}};
    // (22 Okt 2026) kunci urutan progres utk proses mode persen (mis. RAKIT) - sama aturan dgn trigger DB; ditolak di
    // sini dgn pesan yang sama supaya tidak perlu bolak-balik ke server. Turun (koreksi) tidak dicek di sini.
    const capUrut=capQtyMekanik(panelId,kode,proses);
    if(capUrut&&pct>capUrut.pctSebelum&&pct>(Number(cl.progress?.[proses])||0)){
      alert(`Tidak bisa disimpan: ${proses} komponen ${kode} (${pct}%) melebihi ${capUrut.prosesSebelum} (baru ${capUrut.pctSebelum}%).

Minta operator ${capUrut.prosesSebelum} menyimpan progresnya dulu, atau hubungi Admin Produksi kalau angka ${capUrut.prosesSebelum} yang salah.`);
      return;
    }
    const newChecklist={
      ...panel.checklist,
      [kode]:{
        ...cl,
        progressByDate:{
          ...(cl.progressByDate||{}),
          [proses]:{...((cl.progressByDate||{})[proses]||{}),[viewDate]:pct}
        },
        progress:{...(cl.progress||{}),[proses]:pct},
      }
    };
    // Optimistic - UI langsung kepake sebelum nunggu server, biar responsif walau koneksi lambat.
    // Kalau ternyata gagal walau udah di-retry, state lokal ini SENGAJA gak di-revert (biar angka
    // yang udah dipilih user gak hilang/harus pilih ulang) - cuma dikasih tau lewat alert.
    setPanelsMap(prev=>({...prev,[panelId]:{...panel,checklist:newChecklist}}));
    try{
      const{error}=await withRetry(()=>mergePanelChecklistDalam(panelId,{[kode]:{lama:panel.checklist?.[kode],baru:newChecklist[kode]}}));
      if(error)throw error;
      // FIX akar masalah "operator kosong": PCT_STEPS ini persist LANGSUNG ke DB seketika diklik,
      // gak lewat "Kunci Progress" (lockSingleKomponen) yang baru nyatet progress_checkpoint_log -
      // jadi progress bisa kesimpen tanpa jejak operator SAMA SEKALI. Catat checkpoint di sini juga,
      // tiap kali persentase >0% disimpan, biar selalu ada yang bisa ditelusuri di Rencana Harian.
      const task=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses===proses&&(t.komponen||[]).includes(kode));
      const idsKomp=(task?.pekerja_per_komponen||{})[kode]||[];
      const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
      const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(', '):user.nama;
      if(pct>0){
        await catatCheckpoint({
          panel_id:panelId,kode_komponen:kode,proses,checkpoint:pct,pekerja_nama:pekerjaNamaLog,tanggal:viewDate,
        });
      }
      // FASE 3 (21 Sep 2026) - DUAL-WRITE ke component_process_progress, KHUSUS WIRING
      // CONTROL/POWER (guard eksplisit - fungsi ini generik dipakai SEMUA proses, 11 proses lain
      // TIDAK ikut ke tabel baru di fase ini, lihat FASE3_WIRING_CONTROL_POWER_DESIGN.md).
      // tahap:null (WIRING CONTROL/POWER gak punya sub-tahap, beda dari pasangKomponenTahap.WIRING
      // Pasang Komponen - dua field independen). Best-effort (console.error, TIDAK alert/blok
      // operator) - checklist di atas sudah berhasil tersimpan sebelum baris ini.
      if(proses==="WIRING CONTROL"||proses==="WIRING POWER"){
        upsertComponentProcessProgress({
          panelId,kode,proses,tahap:null,pct,
          qtyTotal:cl.qty||0,operatorNama:pekerjaNamaLog,operatorAt:new Date().toISOString(),
          sudahDisimpan100:false,updatedBy:pekerjaNamaLog,
        }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (updatePctManual):",error);})
          .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (updatePctManual) - ccp bisa nyangkut basi:",err));
      }
    }catch(err){
      // FIX (29 Sep 2026) - sama kelas bug dgn updateQtyProses/lockSingleKomponen: dulu SEMUA
      // error dibilang "koneksi lambat". Penolakan server -> kembalikan pilihan ke nilai tersimpan
      // (pilihan optimistic itu memang gak akan pernah bisa masuk); koneksi -> tetap pola lama.
      if(klasifikasiErrorSimpan(err).jenis==="server")await pulihkanKomponenDariServer(panelId,kode);
      alertGagalSimpan(err,`Pilih persentase ${proses} ${kode}`,{ref:{panelId,kode,proses},
        catatanServer:"Persentase dikembalikan ke nilai yang tersimpan di server.",
        catatanKoneksi:"Pilihan Anda TETAP ADA di layar, coba ulangi pilih persentasenya lagi kalau belum tersimpan.",
      });
    }
  };

  // Foto Pemasangan Wiring Control/Assembling Luar (state+handler upload/hapus) DIHAPUS dari
  // sini (7 Agu 2026) - pindah ke tab "Komponen" terpisah (KomponenPasangView.tsx).

  // Kunci progress — simpan ke Supabase
  // Kunci progress SATU komponen aja (dipanggil dari tombol per kartu di mobile)
  const lockSingleKomponen=async(panelId:number,kode:string,proses:string):Promise<boolean>=>{
    const panel=panelsMap[panelId];
    if(!panel)return false;
    const task=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses===proses&&(t.komponen||[]).includes(kode));
    if(!task)return false;
    if(!canLockKomponen(task,kode,panelId,proses)){alert('Belum bisa dikunci - pastikan timer sudah pernah dijalankan hari ini.');return false;}
    const cl=panel.checklist?.[kode];
    if(!cl||cl.qty===0)return false;
    const pct=getProgressOnDate(cl,proses,viewDate);
    if(pct===0){alert('Progress masih 0%, belum ada yang bisa dikunci.');return false;}
    const newChecklist={...panel.checklist};
    const prevHist=cl.history?.[proses]||[];
    const batasKoreksi=daftarKoreksiRiwayat(prevHist); // (Tahap 4.2) entri sebelum koreksi/buka kembali admin diabaikan
    const existIdx=prevHist.findIndex((h:any)=>entriRiwayatAktif(h,batasKoreksi)&&h.tanggal===viewDate&&String(h.shift)===String(shift));
    const idsKomp=(task.pekerja_per_komponen||{})[kode]||[];
    const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
    const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(', '):user.nama;
    const checkpointEntry={panel_id:panelId,kode_komponen:kode,proses,checkpoint:pct,pekerja_nama:pekerjaNamaLog,tanggal:viewDate};
    if(existIdx>=0){
      if(prevHist[existIdx].pct===pct){
        // (25 Nov 2026, insiden 598 FS.4 FIRMAN/AINUL) Simpan ulang nilai yang SAMA dulu keluar di sini TANPA
        // menghentikan timer - timer yang dimulai sesudah komponen 100% tersimpan jalan terus sampai 22.58.
        // Tidak ada yang ditulis ke checklist; hanya timer yang ditutup, dan HANYA bila server juga mencatat
        // komponen+proses ini 100% hari itu (data layar bisa basi, mis. qty naik setelah 100% -> timer sah).
        if(pct>=100){
          try{
            const{data:srv,error:srvErr}=await supabase.from("panels").select("checklist").eq("id",panelId).single();
            if(srvErr)console.error("[Simpan Progress ulang] cek progres server gagal, timer tidak ditutup:",srvErr);
            else{
              type HistSrv={tanggal?:string;pct?:number|string};
              const clSrv=(srv as {checklist?:Record<string,{history?:Record<string,HistSrv[]>;progress?:Record<string,number|string>}>}|null)?.checklist?.[kode];
              const histSemua:HistSrv[]=clSrv?.history?.[proses]||[];const batasSrv=daftarKoreksiRiwayat(histSemua);const histSrv:HistSrv[]=histSemua.filter(h=>entriRiwayatAktif(h,batasSrv)); // (Tahap 4.2) abaikan entri sebelum koreksi admin
              // + progres TERKINI juga 100: kartu tanggal lampau yang 100% tidak boleh menutup timer sah hari ini
              // (mis. qty naik sesudah 100% -> progres terkini turun, timer baru memang sah).
              const srv100=Number(clSrv?.progress?.[proses])>=100&&getProgressOnDate(clSrv,proses,viewDate)>=100&&histSrv.some(h=>h.tanggal===viewDate&&Number(h.pct)>=100);
              if(srv100){
                await autoStopTimerJikaSelesai(panelId,kode,proses,pct,idsKomp);
                await refreshTimerData(); // (Tahap 3b M1) timer yang ditutup lewat DB langsung terlihat, tidak menunggu realtime
              }
            }
          }catch(e){console.error("[Simpan Progress ulang] tutup timer gagal (diabaikan):",e);}
        }
        return true;
      }
      const updatedHist=[...prevHist];
      updatedHist[existIdx]={...updatedHist[existIdx],pct,ts:new Date().toISOString()};
      newChecklist[kode]={...cl,history:{...(cl.history||{}),[proses]:updatedHist}};
    } else {
      const newEntry={pct,tanggal:viewDate,shift,ts:new Date().toISOString()};
      newChecklist[kode]={...cl,history:{...(cl.history||{}),[proses]:[...prevHist,newEntry]}};
      // TIDAK setLockedCells - biar qty tetap bisa diedit lanjut, cuma checkpoint aja yang disimpan
    }
    // Retry singkat dulu, BARU update state lokal kalau beneran sukses (bukan optimistic di sini -
    // ini aksi "kunci"/final, konsisten sama prinsip timer: confirm ke server dulu).
    // FIX (29 Sep 2026) - urutan dibalik: checklist DULU, baru progress_checkpoint_log. Dulu log
    // di-insert duluan, jadi tiap percobaan yang DITOLAK server tetap ninggalin baris checkpoint
    // palsu (kasus AGIS: 35 baris "BENDING 100%" padahal progress-nya gak pernah tersimpan).
    try{
      const{error:panelErr}=await withRetry(()=>mergePanelChecklistDalam(panelId,{[kode]:{lama:panel.checklist?.[kode],baru:newChecklist[kode]}}));
      if(panelErr)throw panelErr;
      // Checklist (termasuk history "terkunci") SUDAH tersimpan di atas - log checkpoint jadi
      // best-effort: kalau gagal, JANGAN suruh operator ulangi (kunci ulang dgn pct sama langsung
      // return true di atas tanpa insert lagi, jadi saran "tekan lagi" gak akan nolong).
      try{
        const{error:cpErr}=await catatCheckpoint([checkpointEntry]);
        if(cpErr)console.error("[Kunci Progress] progress tersimpan, tapi insert progress_checkpoint_log gagal:",cpErr);
      }catch(cpErr){console.error("[Kunci Progress] progress tersimpan, tapi insert progress_checkpoint_log gagal (retry habis):",cpErr);}
      // FASE 3 (21 Sep 2026) - DUAL-WRITE ke component_process_progress, KHUSUS WIRING
      // CONTROL/POWER (guard sama persis updatePctManual - fungsi "Kunci Progress" ini generik
      // dipakai SEMUA proses qty+timer mode, cuma WIRING CONTROL/POWER yang ikut ke tabel baru
      // di fase ini). sudahDisimpan100=pct>=100 - baris history yang barusan di-commit itu SENDIRI
      // yang jadi "checkpoint hari ini", jadi bisa langsung dihitung dari pct, TIDAK perlu re-query
      // history (beda dari backfill yang mesti scan history krn gak ada event commit yang baru
      // terjadi). Best-effort (console.error, TIDAK blok) - commit checklist di atas sudah sukses.
      // FASE 5 (21 Sep 2026) - guard diperluas, tambah PROSES_BIASA_CCP (BENDING/STEL/FINISHING/
      // RAKIT - 4 dari 7 proses biasa yang genuinely lewat fungsi ini; POTONG/RENDAM/PAINTING
      // TIDAK PERNAH sampai sini, tombolnya sendiri di-hapus khusus 3 proses itu - lihat
      // FASE5_PROSES_BIASA_DESIGN.md poin 3, dual-write-nya ada di simpanSectionPaintingRendam).
      if(proses==="WIRING CONTROL"||proses==="WIRING POWER"||PROSES_BIASA_CCP.includes(proses)){
        upsertComponentProcessProgress({
          panelId,kode,proses,tahap:null,pct,qtyDone:cl.qtyProses?.[proses]??null,
          qtyTotal:cl.qty||0,operatorNama:pekerjaNamaLog,operatorAt:new Date().toISOString(),
          sudahDisimpan100:pct>=100,updatedBy:pekerjaNamaLog,
        }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (lockSingleKomponen):",error);})
          .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (lockSingleKomponen) - ccp bisa nyangkut basi:",err));
      }
    }catch(err){
      // (16 Okt 2026) gagal karena sinyal -> simpan sementara di HP & kirim otomatis nanti (lib/antreanSimpan.ts), termasuk
      // langkah lanjutan simpan normal: catatan simpanan, CCP, tutup timer & bersihkan jadwal WIRING kalau 100%.
      // Assembling Luar (ada arsip panel_seksi_archived di bawah) TIDAK diantrekan - tetap perilaku lama.
      const bisaAntre=gagalKarenaKoneksi(err)&&!(proses==="PASANG KOMPONEN"&&user.sub_bagian==="Assembling Luar");
      if(bisaAntre){
        tambahAntrean({jenis:'Kunci Progress',operator:user.nama,panelId,panelNama:panel.nama,kode,proses,pct,
          lama:panel.checklist?.[kode],baru:newChecklist[kode],checkpoint:[checkpointEntry],
          ccp:(proses==="WIRING CONTROL"||proses==="WIRING POWER"||PROSES_BIASA_CCP.includes(proses))?{panelId,kode,proses,tahap:null,pct,
            qtyDone:cl.qtyProses?.[proses]??null,qtyTotal:cl.qty||0,operatorNama:pekerjaNamaLog,operatorAt:new Date().toISOString(),
            sudahDisimpan100:pct>=100,updatedBy:pekerjaNamaLog}:null,
          tutupTimer:pct>=100,bersihkanWiring:(proses==='WIRING CONTROL'||proses==='WIRING POWER')&&pct>=100});
      }
      alertGagalSimpan(err,`Kunci Progress ${proses} ${kode}`,{ulangi:"Kunci Progress",ref:{panelId,kode,proses},
        ...(bisaAntre?{catatanKoneksi:"Progress DISIMPAN SEMENTARA di HP ini dan dikirim otomatis begitu sinyal kembali (lihat tanda ⏳ di atas). Tidak perlu menekan Simpan Progress berulang."}:{})});
      return false;
    }
    setPanelsMap((prev:any)=>({...prev,[panelId]:{...panel,checklist:newChecklist}}));
    await autoStopTimerJikaSelesai(panelId,kode,proses,pct,idsKomp);
    if((proses==='WIRING CONTROL'||proses==='WIRING POWER')&&pct>=100){
      // Best-effort - progress utama udah kesimpen di atas, ini cuma beres-beres jadwal, gak
      // perlu ngeblok/gagal-in seluruh aksi kalau bagian ini yang kena koneksi lemot.
      // (16 Okt 2026) logika dipindah apa adanya ke lib/jadwalWiring.ts (dipakai juga antrean simpan).
      await bersihkanJadwalWiringSelesai(panelId,proses,kode,TODAY);
    }

    // FITUR (7 Agu 2026): auto-arsip Pasang Komponen Assembling Luar buat komponen NON-tahap
    // (mis. Groundplate) - format-nya SAMA PERSIS sama Wiring Control: PCT_STEPS cuma persist
    // live (updatePctManual), tombol "Simpan Progress" ini (lockSingleKomponen, sudah ada dari
    // awal buat proses lain juga) yang jadi titik commit tunggal - archive di sini, BUKAN di
    // tiap klik persentase. Komponen tahap (Box Control/Pintu) DIKECUALIKAN - itu udah punya
    // jalur sendiri (simpanProgressTahapPasangKomponen, tombol Simpan Progress terpisah di card
    // Kontribusi Assembling Luar/Wiring Control), jangan dobel-archive dari sini pakai progress
    // gabungan yang salah konteks. Best-effort, gak boleh gagalin progress utama yang udah
    // kesimpen di atas.
    if(proses==="PASANG KOMPONEN"&&user.sub_bagian==="Assembling Luar"){
      const itemNama=getEffCfg(panel.tipe)?.wps.flatMap((w:any)=>w.items).find((it:any)=>it.kode===kode)?.nama||kode;
      if(!isKomponenTahapPasang(panel.tipe,itemNama)){
        try{
          const{data:woRow}=panel.wo_id?await supabase.from("work_orders").select("wo").eq("id",panel.wo_id).maybeSingle():{data:null};
          const{error:arsipErr}=await withRetry(()=>supabase.from("panel_seksi_archived").upsert({
            panel_id:panelId,wo_id:panel.wo_id||null,seksi:"assembling_luar",kode,komponen_nama:itemNama,
            data:{progress:pct,pasang_komponen_photos:panel.pasang_komponen_photos||[]},
            panel_nama:panel.nama,panel_tipe:panel.tipe,proyek_snapshot:task.proyek||null,wo_number_snapshot:woRow?.wo||null,
            diarsipkan_pada:new Date().toISOString(),diarsipkan_oleh:user.nama,
          },{onConflict:"panel_id,seksi,kode"}));
          if(arsipErr)throw arsipErr;
          const selKey=`${proses}_${panelId}`;
          setSelectedKomponen((prev:any)=>({...prev,[selKey]:(prev[selKey]||[]).filter((k:string)=>k!==kode)}));
        }catch{ /* best-effort, progress utama udah kesimpen */ }
      }
    }

    return true;
  };

  // ── BUSBAR: alur khusus 3-4 tahap berurutan (FABRIKASI->PLATING->[HEATSHRINK->]PASANG) ──
  // Semua tahap (4/3) berdiri sendiri-sendiri, gak ada lagi konsep "tahap aktif" - operator
  // bebas kerjakan tahap manapun kapan saja, gak ada urutan/estafet wajib.
  const getBusbarTahapState=(cl:any,kode:string,tipe?:string|null)=>{
    const urutan=getUrutanTahapBusbar(kode,tipe);
    const fresh:any={};
    urutan.forEach((t:string)=>{fresh[t]=cl?.busbarTahap?.[t]||{progress:0,sudahDisimpan100:false};});
    return fresh;
  };
  // AUDIT (1 Sep 2026) - pesan error simpan BUSBAR dulu SELALU "koneksi lambat/putus" apapun
  // penyebabnya, padahal Network tab pernah nunjukkin 400 Bad Request (server nolak data,
  // BUKAN network) - Postgrest/Postgres error kirim balik {code,message,details,hint} yang
  // BEDA dari error timeout polos (Error biasa tanpa .code) yang dilempar withTimeout(). Log
  // detail lengkapnya ke console + bedakan pesan biar gak salah diagnosis lagi ke depannya.
  // (29 Sep 2026) Logika pembeda server-vs-koneksi dipindah ke helper bersama alertGagalSimpan
  // (lib/koneksi.ts) - dipakai juga Kunci Progress/ketik qty/pilih persentase. Patokan sekarang
  // `code` NON-KOSONG (dulu cukup ada properti `code` - fetch gagal dari supabase-js bawa code:""
  // jadi dulu salah terbaca "server menolak").
  const alertGagalSimpanBusbar=(err:any,label:string,ref?:RefSimpan)=>
    alertGagalSimpan(err,`BUSBAR ${label}`,{ulangi:"Simpan Progress",catatanServer:"Laporkan ke admin beserta kode error ini.",ref});
  // Update progress tahap AKTIF secara live (tiap klik PCT_STEPS) - langsung ke-refleksi ke
  // progress.BUSBAR gabungan juga, tapi belum bikin checkpoint log / pindah tahap (itu baru
  // kejadian pas "Simpan Progress" diklik).
  const updatePctManualBusbarTahap=async(panelId:number,kode:string,tahap:string,pct:number)=>{
    const panel=panelsMap[panelId];
    if(!panel)return;
    const cl=panel.checklist?.[kode]||{qty:0,qtyProses:{},progress:{},progressByDate:{}};
    const urutan=getUrutanTahapBusbar(kode,panel.tipe);
    const busbarTahapState=getBusbarTahapState(cl,kode,panel.tipe);
    // GUARD cap dinamis (11 Sep 2026) - dicek ULANG di sini (bukan cuma disable tombol di JSX),
    // karena fungsi ini bisa dipanggil langsung (mis. devtools/RPC manual) lewat jalur lain di
    // luar tombol PCT_STEPS. progress tahap ini gak boleh lebih dari tahap sebelumnya.
    const capTahap=getBusbarCapTahap(busbarTahapState,urutan,tahap);
    if(pct>capTahap){
      alert(`Progress ${BUSBAR_TAHAP_LABEL[tahap]} gak boleh lebih dari ${capTahap}% dulu - selesaikan tahap sebelumnya lebih tinggi baru bisa naik lagi.`);
      return;
    }
    // FIX (audit "Simpan Fabrikasi diam tanpa reaksi", 1 Sep 2026) - dulu cuma progress yang
    // di-overwrite di sini, sudahDisimpan100 dibiarkan nempel dari state lama. Kalau operator
    // gak sengaja nge-tap step pertama pas udah 100% (progress jatuh ke 0 lewat toggle-turun di
    // handler klik PCT_STEPS), badge checklist tetap ijo (sudahDisimpan100 masih true) padahal
    // tombol Simpan jadi disabled (pctTahap===0) - keliatan kayak tombol "mati" tanpa reaksi.
    // Sekarang sudahDisimpan100 ikut disinkronkan tiap progress berubah, bukan cuma pas Simpan.
    const newBusbarTahap={...busbarTahapState,[tahap]:{...busbarTahapState[tahap],progress:pct,sudahDisimpan100:pct>=100}};
    const combined=hitungProgressBusbarGabungan(newBusbarTahap,urutan);
    const newChecklist={
      ...panel.checklist,
      [kode]:{
        ...cl,
        busbarTahap:newBusbarTahap,
        progressByDate:{...(cl.progressByDate||{}),BUSBAR:{...((cl.progressByDate||{}).BUSBAR||{}),[viewDate]:combined}},
        progress:{...(cl.progress||{}),BUSBAR:combined},
      }
    };
    // Sama kayak updatePctManual - optimistic, gak di-revert kalau retry akhirnya tetap gagal.
    setPanelsMap(prev=>({...prev,[panelId]:{...panel,checklist:newChecklist}}));
    try{
      const{error}=await withRetry(()=>mergePanelChecklistDalam(panelId,{[kode]:{lama:panel.checklist?.[kode],baru:newChecklist[kode]}}));
      if(error)throw error;
      // FIX akar masalah "operator kosong" (audit investigasi-operator-kosong.md) - SAMA kayak
      // updatePctManual (non-BUSBAR): tahap ini persist LANGSUNG ke progress.BUSBAR gabungan
      // seketika diklik, TIDAK nunggu "Simpan Progress" - jadi kalau user gak sempat/lupa klik
      // Simpan, progress udah kesimpen permanen tanpa jejak operator sama sekali. Catat
      // checkpoint di sini juga tiap kali progress gabungan BUSBAR berubah.
      const task=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses==="BUSBAR"&&(t.komponen||[]).includes(kode));
      if(combined>0){
        const idsKomp=(task?.pekerja_per_komponen||{})[kode]||[];
        const flatIds=Array.isArray(idsKomp)?idsKomp:(idsKomp&&typeof idsKomp==="object"?Object.values(idsKomp).flat():[]);
        const workerObjs=(flatIds as number[]).map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
        const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(', '):user.nama;
        await catatCheckpoint({
          panel_id:panelId,kode_komponen:kode,proses:"BUSBAR",checkpoint:combined,pekerja_nama:pekerjaNamaLog,tanggal:viewDate,
        });
      }
      // FASE 4 (21 Sep 2026) - DUAL-WRITE ke component_process_progress, 1 baris per TAHAP
      // (bukan gabungan - lihat FASE4_BUSBAR_DESIGN.md poin 3). Operator diambil per-tahap
      // (pekerja_per_komponen[kode][tahap], BEDA dari checkpoint di atas yang gabung SEMUA
      // tahap - BUSBAR emang satu-satunya proses yang assignment operatornya udah per-tahap
      // dari sumbernya, lihat FASE4_BUSBAR_DESIGN.md poin 1d). Best-effort (console.error,
      // TIDAK alert/blok) - checklist di atas sudah berhasil tersimpan sebelum baris ini.
      const idsTahap=(task?.pekerja_per_komponen||{})[kode]?.[tahap]||[];
      const workerObjsTahap=idsTahap.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
      const pekerjaNamaTahap=workerObjsTahap.length>0?workerObjsTahap.map((w:any)=>w.nama).join(', '):user.nama;
      upsertComponentProcessProgress({
        panelId,kode,proses:"BUSBAR",tahap,pct,
        qtyTotal:0,operatorNama:pekerjaNamaTahap,operatorAt:new Date().toISOString(),
        sudahDisimpan100:false,updatedBy:pekerjaNamaTahap,
      }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (updatePctManualBusbarTahap):",error);})
        .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (updatePctManualBusbarTahap) - ccp bisa nyangkut basi:",err));
      await catatPersenTimerBusbar(supabase,{panelId,kode,tahap,pct,ids:idsTahap,tanggal:[...new Set([viewDate,hariKerjaWib()])],asal:'updatePctManualBusbarTahap'});
    }catch(err){
      alertGagalSimpanBusbar(err,'updatePctManualBusbarTahap',{panelId,kode,proses:'BUSBAR',tahap});
    }
  };
  const canSimpanBusbarTahap=(task:any,panelId:number,kode:string,tahap:string):boolean=>{
    const ids=(task?.pekerja_per_komponen||{})[kode]?.[tahap]||[];
    if(ids.length===0)return false;
    return ids.some((pid:number)=>!!timerAktif[timerKey(panelId,kode,"BUSBAR",pid,tahap)]||!!timerSelesaiHariIni[timerKey(panelId,kode,"BUSBAR",pid,tahap)]);
  };
  // Simpan Progress SATU tahap tertentu (dipilih eksplisit lewat parameter tahap) - gak ada
  // lagi auto-pindah/estafet, tiap tahap berdiri sendiri dan bisa disimpan kapan saja.
  const simpanProgressTahapBusbar=async(panelId:number,kode:string,tahap:string):Promise<boolean>=>{
    const savingKey=`${panelId}_${kode}_BUSBAR_${tahap}`;
    if(savingTahap[savingKey])return false; // guard double-submit - request sebelumnya masih jalan
    const panel=panelsMap[panelId];
    // AUDIT (1 Sep 2026): 3 guard di bawah ini dulu return false TANPA jejak apa pun (gak ada
    // alert, gak ada console) - kalau kena, tombol Simpan keliatan "diam aja" tanpa reaksi sama
    // sekali, bikin bug ini nyaris mustahil didiagnosis dari laporan operator. Sekarang minimal
    // ke-log ke console biar ketauan guard mana yang kena kalau terulang.
    if(!panel){console.warn('[simpanProgressTahapBusbar] panel tidak ditemukan di panelsMap',{panelId,kode,tahap});return false;}
    const task=todayTasks.find((t:any)=>(t.panel_id||t.panelId)===panelId&&t.proses==="BUSBAR"&&(t.komponen||[]).includes(kode));
    if(!task){console.warn('[simpanProgressTahapBusbar] task BUSBAR hari ini tidak ditemukan di todayTasks',{panelId,kode,tahap});return false;}
    const cl=panel.checklist?.[kode];
    if(!cl){console.warn('[simpanProgressTahapBusbar] checklist komponen tidak ditemukan',{panelId,kode,tahap});return false;}
    const urutan=getUrutanTahapBusbar(kode,panel.tipe);
    const busbarTahapState=getBusbarTahapState(cl,kode,panel.tipe);
    if(!canSimpanBusbarTahap(task,panelId,kode,tahap)){
      alert('Belum bisa disimpan - pastikan operator sudah dipilih dan timer sudah pernah dijalankan buat tahap ini.');
      return false;
    }
    const pctTahap=busbarTahapState[tahap]?.progress||0;
    if(pctTahap===0){alert('Progress tahap ini masih 0%, belum ada yang bisa disimpan.');return false;}
    // GUARD cap dinamis (11 Sep 2026) - re-check di titik Simpan, bukan cuma pas PCT_STEPS diklik,
    // buat jaga-jaga kalau tahap sebelumnya sempat TURUN progress-nya di antara PCT_STEPS diklik
    // dan tombol Simpan ditekan (race/multi-device) - progress yang mau disimpan gak boleh lebih
    // dari tahap sebelumnya SAAT INI.
    const capTahapSimpan=getBusbarCapTahap(busbarTahapState,urutan,tahap);
    if(pctTahap>capTahapSimpan){
      alert(`Progress ${BUSBAR_TAHAP_LABEL[tahap]} (${pctTahap}%) melebihi batas tahap sebelumnya (${capTahapSimpan}%) - gak bisa disimpan. Turunkan dulu atau naikkan tahap sebelumnya.`);
      return false;
    }

    setSavingTahap(prev=>({...prev,[savingKey]:true}));
    try{
    const newBusbarTahap={
      ...busbarTahapState,
      [tahap]:{...busbarTahapState[tahap],progress:pctTahap,sudahDisimpan100:pctTahap>=100},
    };
    const combined=hitungProgressBusbarGabungan(newBusbarTahap,urutan);

    const prevHist=cl.history?.BUSBAR||[];
    const existIdx=prevHist.findIndex((h:any)=>h.tanggal===viewDate&&String(h.shift)===String(shift));
    const idsKomp=(task.pekerja_per_komponen||{})[kode]?.[tahap]||[];
    const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
    const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(', '):user.nama;
    const checkpointEntry={panel_id:panelId,kode_komponen:kode,proses:"BUSBAR",checkpoint:combined,pekerja_nama:pekerjaNamaLog,tanggal:viewDate};

    const newChecklist={...panel.checklist};
    const patchBase={busbarTahap:newBusbarTahap,progress:{...(cl.progress||{}),BUSBAR:combined},progressByDate:{...(cl.progressByDate||{}),BUSBAR:{...((cl.progressByDate||{}).BUSBAR||{}),[viewDate]:combined}}};
    if(existIdx>=0){
      const updatedHist=[...prevHist];
      updatedHist[existIdx]={...updatedHist[existIdx],pct:combined,ts:new Date().toISOString()};
      newChecklist[kode]={...cl,...patchBase,history:{...(cl.history||{}),BUSBAR:updatedHist}};
    } else {
      const newEntry={pct:combined,tanggal:viewDate,shift,ts:new Date().toISOString()};
      newChecklist[kode]={...cl,...patchBase,history:{...(cl.history||{}),BUSBAR:[...prevHist,newEntry]}};
    }

    try{
      const{error:cpErr}=await catatCheckpoint([checkpointEntry]);
      if(cpErr)throw cpErr;
      const{error:panelErr}=await withRetry(()=>mergePanelChecklistDalam(panelId,{[kode]:{lama:panel.checklist?.[kode],baru:newChecklist[kode]}}));
      if(panelErr)throw panelErr;
    }catch(err){
      alertGagalSimpanBusbar(err,'simpanProgressTahapBusbar',{panelId,kode,proses:'BUSBAR',tahap});
      return false;
    }
    // FASE 4 (21 Sep 2026) - DUAL-WRITE ke component_process_progress, 1 baris utk TAHAP ini
    // (idsKomp/pekerjaNamaLog di atas SUDAH per-tahap - lihat deklarasinya, beda dari
    // updatePctManualBusbarTahap yang checkpoint gabungnya lintas-tahap tapi dual-write-nya
    // tetap per-tahap sendiri). sudahDisimpan100 pakai rumus yang SUDAH ADA (pctTahap>=100,
    // sama persis newBusbarTahap di atas) - bukan rumus baru. Best-effort, TIDAK gagalin
    // Simpan-nya sendiri (checkpoint+checklist di atas sudah sukses).
    upsertComponentProcessProgress({
      panelId,kode,proses:"BUSBAR",tahap,pct:pctTahap,
      qtyTotal:0,operatorNama:pekerjaNamaLog,operatorAt:new Date().toISOString(),
      sudahDisimpan100:pctTahap>=100,updatedBy:pekerjaNamaLog,
    }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (simpanProgressTahapBusbar):",error);})
      .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (simpanProgressTahapBusbar) - ccp bisa nyangkut basi:",err));
    // Snapshot persen tahap utk ringkasan hari Rencana Harian - lihat lib/persenTimerBusbar.
    await catatPersenTimerBusbar(supabase,{panelId,kode,tahap,pct:pctTahap,ids:idsKomp,tanggal:[...new Set([viewDate,hariKerjaWib()])],asal:'simpanProgressTahapBusbar'});
    setPanelsMap((prev:any)=>({...prev,[panelId]:{...panel,checklist:newChecklist}}));
    await autoStopTimerJikaSelesai(panelId,kode,"BUSBAR",pctTahap,idsKomp,tahap);
    // (4 Des 2026, insiden SDP-POMPA/PP-LIFT FERY+PIYONO) komponen BUSBAR jadi 100% lewat tahap mana pun -> tutup juga timer
    // tahap LAIN komponen itu yang masih berjalan (mis. PLATING dimulai ulang sesudah selesai, lalu PASANG disimpan 100%
    // oleh orang lain: kartu hilang, timer PLATING tertinggal). Hanya panel+komponen ini, hanya yang selesai IS NULL.
    if(combined>=100){
      const n=await tutupTimerKomponenSelesai(panelId,kode,"BUSBAR",SEMUA_TAHAP);
      if(n>0)await refreshTimerData();
    }
    return true;
    }finally{
      setSavingTahap(prev=>({...prev,[savingKey]:false}));
    }
  };

  // PASANG KOMPONEN tahap (Box Control/Pintu: getPasangKomponenTahapState/
  // updatePctManualPasangKomponenTahap/simpanProgressTahapPasangKomponen dst) DIHAPUS dari sini
  // (7 Agu 2026) - pindah total ke tab "Komponen" terpisah (KomponenPasangView.tsx), termasuk
  // upsert arsip + uncollect-nya. Data yang dibaca/ditulis SAMA PERSIS (checklist[kode].
  // pasangKomponenTahap), gak ada migrasi data.

  // Sistem Section - dipakai POTONG, RENDAM, PAINTING (section counter TERPISAH per proses,
  // karena semuanya sudah tampil sebagai band/card sendiri-sendiri).
  // SENGAJA gak reuse lockSingleKomponen: fungsi itu nge-UPDATE entry history yang sudah ada
  // buat tanggal+shift yang sama (existIdx merge) - cocok buat checkpoint-per-hari biasa, tapi
  // SALAH buat section, karena 1 komponen yang lanjut di 2 section beda di hari yang sama HARUS
  // jadi 2 entry history terpisah (masing-masing section number-nya sendiri), bukan ketimpa jadi
  // 1. Nomor section dihitung dari section tertinggi yang sudah ada hari ini DI SHIFT AKTIF ini
  // (baca dari panelsMap yang sudah termuat) - TIDAK ada tabel/counter terpisah. BUG FIX (7 Agu
  // 2026): dulu cuma filter tanggal, section ikut lanjut nomor lintas shift (Shift 2 nerusin
  // nomor terakhir Shift 1) - sekarang di-scope juga ke shift aktif (variabel `shift`, dari
  // state sesi kerja yang sudah ada), Shift 2 selalu mulai dari Section 1 baru.
  const simpanSectionPaintingRendam=async(proses:string,rows:any[])=>{
    const eligible=rows.filter((r:any)=>r.pct>0);
    if(eligible.length===0){alert("Belum ada progress yang bisa disimpan.");return;}
    // Stop semua timer yang masih jalan buat komponen-komponen ini dulu.
    for(const r of eligible){
      const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
      for(const pid of idsKomp){
        if(timerAktif[timerKey(r.panelId,r.kode,proses,pid)])await stopTimer(pid,r.panelId,r.kode,proses);
      }
    }
    let maxSection=0;
    Object.values(panelsMap).forEach((p:any)=>{
      Object.values(p.checklist||{}).forEach((cl:any)=>{
        (cl?.history?.[proses]||[]).forEach((h:any)=>{
          if(h.tanggal===viewDate&&String(h.shift)===String(shift)&&typeof h.section==="number"&&h.section>maxSection)maxSection=h.section;
        });
      });
    });
    const sectionNum=maxSection+1;
    const sectionMulaiKey=`${proses}_${viewDate}`;
    const sectionMulai=sectionMulaiMap[sectionMulaiKey]||new Date().toISOString();
    const nowIso=new Date().toISOString();
    // BUG FIX (5 Agu 2026): dulu tiap komponen nulis update() checklist sendiri-sendiri, dibangun
    // dari panelsMap yang sama/stale (dibaca sekali di awal fungsi, gak ikut ke-update oleh
    // iterasi sebelumnya) - kalau 2+ komponen ada di PANEL YANG SAMA, komponen yang diproses
    // belakangan bakal nimpa balik hasil tulis komponen sebelumnya di panel itu (ketauan dari
    // laporan Groundplate hilang, Box Control yang selamat - dua-duanya di panel SILO AGING).
    // Sekarang digrup per panel dulu, SATU update checklist per panel yang udah nyakup SEMUA
    // komponen eligible di panel itu sekaligus - gak ada lagi tulisan yang saling timpa.
    const byPanel=new Map<number,any[]>();
    eligible.forEach((r:any)=>{
      if(!byPanel.has(r.panelId))byPanel.set(r.panelId,[]);
      byPanel.get(r.panelId)!.push(r);
    });
    let gagal=0;
    const gagalPanel:{nama:string;jumlah:number;alasan:string;ditolakServer:boolean}[]=[];
    for(const[panelId,panelRows] of byPanel){
      const panel=panelsMap[panelId];
      if(!panel){
        gagal+=panelRows.length;
        gagalPanel.push({nama:"Panel #"+panelId,jumlah:panelRows.length,alasan:"data panel tidak termuat di layar - muat ulang aplikasi",ditolakServer:false});
        continue;
      }
      const newChecklist={...panel.checklist};
      const checkpointEntries:any[]=[];
      const ccpEntriesPanel:any[]=[];
      panelRows.forEach((r:any)=>{
        const cl=newChecklist[r.kode];
        if(!cl)return;
        const prevHist=cl.history?.[proses]||[];
        const newEntry={pct:r.pct,tanggal:viewDate,shift,ts:nowIso,section:sectionNum,sectionMulai};
        // FIX (2 Okt 2026, diminta user) - dulu Simpan Section CUMA nambah entri history; kalau persen
        // section lebih tinggi dari hitungan unit (qtyProses) - mis. CJI Bingkai Lantai PAINTING 100%
        // tapi unit tercatat 4/20 - halaman yang baca unit (Outstanding, validasi sisa Raw Schedule,
        // generator FCS) menganggap belum dicat. Sekarang unit/progress/progressByDate hari ini ikut
        // disamakan ke persen section, TAPI tidak pernah diturunkan (koreksi turun tetap lewat
        // input unit + konfirmasi floor, jalur yang sudah ada).
        const qtyKomp=Number(cl.qty)||0;
        const unitLama=Number(cl.qtyProses?.[proses])||0;
        const unitBaru=Math.max(unitLama,qtyKomp>0?Math.round((Number(r.pct)||0)/100*qtyKomp):0);
        const pctLama=Number(cl.progress?.[proses])||0;
        const byDateLama=(cl.progressByDate||{})[proses]||{};
        newChecklist[r.kode]={...cl,
          history:{...(cl.history||{}),[proses]:[...prevHist,newEntry]},
          qtyProses:{...(cl.qtyProses||{}),[proses]:unitBaru},
          qtyProsesByDate:{...(cl.qtyProsesByDate||{}),[proses]:{...((cl.qtyProsesByDate||{})[proses]||{}),[viewDate]:Math.max(Number(((cl.qtyProsesByDate||{})[proses]||{})[viewDate])||0,unitBaru)}},
          progress:{...(cl.progress||{}),[proses]:Math.max(pctLama,Number(r.pct)||0)},
          progressByDate:{...(cl.progressByDate||{}),[proses]:{...byDateLama,[viewDate]:Math.max(Number(byDateLama[viewDate])||0,Number(r.pct)||0)}},
        };
        const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
        const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
        const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(", "):user.nama;
        checkpointEntries.push({panel_id:r.panelId,kode_komponen:r.kode,proses,checkpoint:r.pct,pekerja_nama:pekerjaNamaLog,tanggal:viewDate});
        // FASE 5 (21 Sep 2026) - kandidat dual-write component_process_progress. Satu-satunya
        // titik commit utk POTONG/RENDAM/PAINTING (lockSingleKomponen sengaja gak dipakai buat
        // 3 proses ini - lihat FASE5_PROSES_BIASA_DESIGN.md poin 3), jadi WAJIB ditambal di sini.
        ccpEntriesPanel.push({kode:r.kode,pct:r.pct,qtyDone:unitBaru,qtyTotal:cl.qty||0,operatorNama:pekerjaNamaLog});
      });
      const partial:Record<string,any>={};
      panelRows.forEach((r:any)=>{ if(newChecklist[r.kode])partial[r.kode]=newChecklist[r.kode]; });
      try{
        // FIX (29 Sep 2026) - pola sama lockSingleKomponen: checklist DULU, baru checkpoint log.
        // Dulu log di-insert duluan -> tiap Simpan Section yang DITOLAK server tetap ninggalin
        // baris checkpoint palsu.
        const{error:panelErr}=await withRetry(()=>mergePanelChecklistDalam(Number(panelId),Object.fromEntries(Object.keys(partial).map(k=>[k,{lama:panel.checklist?.[k],baru:partial[k]}]))));
        if(panelErr)throw panelErr;
        // Checklist (history section) SUDAH tersimpan - log checkpoint best-effort, di-log kalau gagal.
        try{
          const{error:cpErr}=await catatCheckpoint(checkpointEntries);
          if(cpErr)console.error(`[Simpan Section ${proses}] tersimpan, tapi insert progress_checkpoint_log gagal:`,cpErr);
        }catch(cpErr){console.error(`[Simpan Section ${proses}] tersimpan, tapi insert progress_checkpoint_log gagal (retry habis):`,cpErr);}
        setPanelsMap((prev:any)=>({...prev,[panelId]:{...prev[panelId],checklist:newChecklist}}));
        // Best-effort, TIDAK gagalin Simpan Progress-nya sendiri (checkpoint+checklist di atas
        // sudah sukses). sudahDisimpan100=r.pct>=100, baris history barusan commit ITU SENDIRI
        // jadi checkpoint hari ini (sama rumus lockSingleKomponen/lockProgress).
        Promise.all(ccpEntriesPanel.map(e=>
          upsertComponentProcessProgress({
            panelId:Number(panelId),kode:e.kode,proses,tahap:null,pct:e.pct,qtyDone:e.qtyDone,
            qtyTotal:e.qtyTotal,operatorNama:e.operatorNama,operatorAt:new Date().toISOString(),
            sudahDisimpan100:e.pct>=100,updatedBy:e.operatorNama,
          }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (simpanSectionPaintingRendam):",error);})
            .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (simpanSectionPaintingRendam) - ccp bisa nyangkut basi:",err))
        ));
        // (15 Okt 2026) komponen yang jadi 100%: tutup SEMUA timer yang masih jalan (termasuk operator di luar
        // tim section ini, mis. PUTRA PAINTING FS.2 9 Okt). Best-effort, section sudah tersimpan.
        for(const e of ccpEntriesPanel){
          if((Number(newChecklist[e.kode]?.progress?.[proses])||0)>=100)await tutupTimerKomponenSelesai(Number(panelId),e.kode,proses,null);
        }
      }catch(err){
        // FIX (29 Sep 2026) - dulu catch polos & pesan selalu "koneksi bermasalah" (luput dari
        // perbaikan ff74471 karena kalimatnya beda) - sekarang detail di-log + alasan per panel.
        console.error(`[Simpan Section ${proses}] panel ${panel.nama||panelId} gagal simpan:`,err);
        gagal+=panelRows.length;
        gagalPanel.push({nama:panel.nama||("Panel #"+panelId),jumlah:panelRows.length,alasan:ringkasAlasanGagal(err),ditolakServer:klasifikasiErrorSimpan(err).jenis==="server"});
      }
    }
    if(gagal>0){
      const adaDitolakServer=gagalPanel.some(g=>g.ditolakServer);
      alert(`${gagal} komponen gagal tersimpan - sisanya sudah tersimpan sebagai Section ${sectionNum}.\n\n`
        +gagalPanel.map(g=>`- ${g.nama} (${g.jumlah} komponen): ${g.alasan}`).join("\n")
        +(adaDitolakServer?"\n\nPanel yang DITOLAK SERVER bukan masalah koneksi - periksa angka yang diisi, atau laporkan ke admin beserta pesan ini."
          :"\n\nCoba klik Simpan Progress lagi buat yang gagal."));
      return;
    }
    // Section ditutup - bersihin koleksi & carry-over snapshot punya proses ini, siap collect lagi buat section berikutnya.
    setSelectedKomponen((prev:any)=>{
      const next={...prev};
      Object.keys(next).forEach(key=>{if(key.startsWith(`${proses}_`))delete next[key];});
      return next;
    });
    setCarryOverPct((prev:any)=>{
      const next={...prev};
      eligible.forEach((r:any)=>{delete next[`${proses}_${r.panelId}_${r.kode}`];});
      return next;
    });
    setSectionMulaiMap((prev:any)=>{
      const next={...prev};
      delete next[sectionMulaiKey];
      return next;
    });
    alert(`Section ${sectionNum} tersimpan (${eligible.length} komponen).`);
  };

  const lockProgress=async()=>{
    let count=0;
    const newLocked={...lockedCells};
    const checkpointLogEntries:any[]=[];
    const panelGagal:{nama:string;err:any}[]=[];
    // FASE 3 (21 Sep 2026) - kandidat dual-write component_process_progress, KHUSUS WIRING
    // CONTROL/POWER. lockProgress ini jalur BULK "Kunci Progress Hari Ini" - TERPISAH TOTAL dari
    // lockSingleKomponen (reimplementasi sendiri, bukan manggil lockSingleKomponen per kartu) -
    // jadi butuh dual-write sendiri di sini juga, gak cukup cuma di lockSingleKomponen/
    // updatePctManual. Dikumpulkan dulu (pola sama persis checkpointLogEntries di bawah), di-
    // upsert SEKALIGUS di akhir fungsi setelah semua panel diproses.
    const ccpEntries:any[]=[];

    // FIX (24 Sep 2026) - "Kunci Progress Hari Ini" (tombol bulk ini, TERPISAH dari
    // simpanSectionPaintingRendam) ikut nyentuh POTONG/RENDAM/PAINTING kalau proses itu ada di
    // myProses user (Mekanik: POTONG termasuk, Painting: RENDAM+PAINTING termasuk - lihat
    // panelTypes.ts DIVISI_CONFIG). Entry yang ditulis di sini POLOS tanpa field `section`, jadi
    // biarpun progress-nya benar tersimpan (checklist/progress/checkpoint_log tetap kena), entry
    // itu PERMANEN gak akan pernah muncul di ReviewPotongView/ReviewPaintingView (keduanya cuma
    // baca entry yang punya `section` - lihat komentar di file itu). Root cause laporan "sudah
    // dikerjakan tapi hilang dari Review" (WM.5 x 6 panel, 24 Sep 2026).
    // FIX-nya BUKAN exclude 3 proses itu dari tombol ini (progress operator tetap harus kesimpen),
    // tapi begitu progress proses itu MENCAPAI 100% lewat tombol ini, otomatis kasih `section`
    // juga - biar konsisten kelihatan di Review persis kayak lewat Section manual. Section number
    // dihitung SEKALI per proses per klik tombol (cache di bawah), SEMUA komponen yang barusan
    // capai 100% lewat klik yang sama dikelompokkan jadi 1 auto-section - sectionMulai dipakai
    // waktu klik (BUKAN waktu mulai kerja sungguhan, karena tombol bulk ini gak punya konsep itu).
    // Progress <100% (parsial) TETAP seperti sebelumnya - sengaja TIDAK dikasih section (scope
    // sempit sesuai kesepakatan, biar dampak perubahan minim).
    const SECTION_PROSES=["POTONG","RENDAM","PAINTING"];
    const autoSectionCache:Record<string,{section:number,sectionMulai:string}>={};
    const autoSectionTs=new Date().toISOString();
    const getAutoSection=(pr:string)=>{
      if(autoSectionCache[pr])return autoSectionCache[pr];
      let maxSection=0;
      Object.values(panelsMap).forEach((p:any)=>{
        Object.values(p.checklist||{}).forEach((cl:any)=>{
          (cl?.history?.[pr]||[]).forEach((h:any)=>{
            if(h.tanggal===viewDate&&String(h.shift)===String(shift)&&typeof h.section==="number"&&h.section>maxSection)maxSection=h.section;
          });
        });
      });
      const result={section:maxSection+1,sectionMulai:autoSectionTs};
      autoSectionCache[pr]=result;
      return result;
    };

    for(const [panelId,panel] of Object.entries(panelsMap)){
      const relatedTasks=todayTasks.filter((t:any)=>(t.panel_id||t.panelId)===Number(panelId));
      if(!relatedTasks.length)continue;
      const newChecklist={...panel.checklist};
      const processed=new Set();
      const touchedKode=new Set<string>();
      // FIX (24 Sep 2026) - lockProgress() (tombol bulk) TIDAK PERNAH stop timer komponen yang
      // dikunci, beda dari lockSingleKomponen (autoStopTimerJikaSelesai) & simpanSectionPaintingRendam
      // (stop eksplisit sebelum simpan). Kalau operator lupa pencet "Selesai" sebelum klik "Kunci
      // Progress Hari Ini", timer-nya nyangkut jalan terus - komponen kelihatan "masih aktif" di tab
      // Proses Aktif walau checklist-nya sudah 100%. Dikumpulkan di sini (SEMUA kode+proses yang
      // pct-nya 100 lewat tombol ini, TERMASUK yang checklist-nya gak berubah sama sekali karena
      // sudah tercatat 100% sebelumnya - itu justru kasus paling rawan timer nyangkut, operator udah
      // "selesai" progress-nya tapi belum tentu udah stop timer), di-stop SETELAH checklist berhasil
      // tersimpan (best-effort, sama prinsip autoStopTimerJikaSelesai - gak boleh gagalin progress
      // yang udah kesimpen).
      const timerStopCandidates:{kode:string,proses:string,idsKomp:number[]}[]=[];

      relatedTasks.forEach((task:any)=>{
        (task.komponen||[]).forEach((kode:string)=>{
          const cl=newChecklist[kode];
          if(!cl||cl.qty===0)return;
          myProses.forEach(pr=>{
            if(task.proses!==pr)return;
            const cellKey=`${kode}_${pr}`;
            if(processed.has(cellKey))return;
            if(!canLockKomponen(task,kode,Number(panelId),pr))return;
            const pct=getProgressOnDate(cl,pr,viewDate);
            if(pct===0)return;
            if(pct===100){
              timerStopCandidates.push({kode,proses:pr,idsKomp:(task.pekerja_per_komponen||{})[kode]||[]});
            }
            const prevHist=cl.history?.[pr]||[];
            const batasKoreksi=daftarKoreksiRiwayat(prevHist); // (Tahap 4.2) entri sebelum koreksi/buka kembali admin diabaikan
            const existIdx=prevHist.findIndex((h:any)=>entriRiwayatAktif(h,batasKoreksi)&&h.tanggal===viewDate&&String(h.shift)===String(shift));
            if(existIdx>=0){
              if(prevHist[existIdx].pct!==pct){
                const updatedHist=[...prevHist];
                const patch:any={...updatedHist[existIdx],pct,ts:new Date().toISOString()};
                if(pct===100&&SECTION_PROSES.includes(pr)&&typeof patch.section!=="number"){
                  const auto=getAutoSection(pr);
                  patch.section=auto.section;patch.sectionMulai=auto.sectionMulai;
                }
                updatedHist[existIdx]=patch;
                newChecklist[kode]={...cl,history:{...(cl.history||{}),[pr]:updatedHist}};
                touchedKode.add(kode);
                const idsKomp=(task.pekerja_per_komponen||{})[kode]||[];
                const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
                const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(", "):user.nama;
                checkpointLogEntries.push({
                  panel_id:Number(panelId),
                  kode_komponen:kode,
                  proses:pr,
                  checkpoint:pct,
                  pekerja_nama:pekerjaNamaLog,
                  tanggal:viewDate,
                });
                if(pr==="WIRING CONTROL"||pr==="WIRING POWER"||PROSES_BIASA_CCP.includes(pr)){
                  ccpEntries.push({panelId:Number(panelId),kode,proses:pr,pct,qtyTotal:cl.qty||0,qtyDone:cl.qtyProses?.[pr]??null,operatorNama:pekerjaNamaLog});
                }
              }
              processed.add(cellKey);
              return;
            }
            const newEntry:any={pct,tanggal:viewDate,shift,ts:new Date().toISOString()};
            if(pct===100&&SECTION_PROSES.includes(pr)){
              const auto=getAutoSection(pr);
              newEntry.section=auto.section;newEntry.sectionMulai=auto.sectionMulai;
            }
            newChecklist[kode]={
              ...cl,
              history:{...(cl.history||{}),[pr]:[...prevHist,newEntry]}
            };
            touchedKode.add(kode);
            // FIX (5 Sep 2026): dulu entri PERTAMA di tanggal/shift ini otomatis di-lock (baris ini
            // yang di-hapus dulu set newLocked[...]=true) - beda sama tombol "Simpan Progress"
            // (lockSingleKomponen) yang sengaja TIDAK lock. Gak ada cara unlock/hapus/koreksi sama
            // sekali di UI, jadi operator kejebak gak bisa benerin typo di entri pertama. Sekarang
            // konsisten - field qty progress TETAP bisa diedit terus, gak pernah dikunci otomatis
            // (floor lintas-tanggal via getLockedFloor TETAP jalan, gak kesentuh perubahan ini).
            processed.add(cellKey);
            count++;
            {
              const idsKomp=(task.pekerja_per_komponen||{})[kode]||[];
              const workerObjs=idsKomp.map((wid:number)=>pekerjaList.find((p:any)=>p.id===wid)).filter(Boolean);
              const pekerjaNamaLog=workerObjs.length>0?workerObjs.map((w:any)=>w.nama).join(", "):user.nama;
              checkpointLogEntries.push({
                panel_id:Number(panelId),
                kode_komponen:kode,
                proses:pr,
                checkpoint:pct,
                pekerja_nama:pekerjaNamaLog,
                tanggal:viewDate,
              });
              if(pr==="WIRING CONTROL"||pr==="WIRING POWER"||PROSES_BIASA_CCP.includes(pr)){
                ccpEntries.push({panelId:Number(panelId),kode,proses:pr,pct,qtyTotal:cl.qty||0,qtyDone:cl.qtyProses?.[pr]??null,operatorNama:pekerjaNamaLog});
              }
            }
          });
        });
      });

      // simpan ke Supabase - termasuk busbar_progress
      const busbarTasks=relatedTasks.filter((t:any)=>t.proses==="BUSBAR");
      let busbarProgressUpdate:any=null;
      if(busbarTasks.length>0){
        const newBusbarProgress={...(panel.busbar_progress||{})};
        busbarTasks.forEach((t:any)=>{
          (t.komponen||[]).forEach((komp:string)=>{
            // GUARD (fix 3 Sep 2026, bug nyata: FS.4/FS.9 nyasar jadi key di busbar_progress) -
            // komponen checklist biasa (FS.4/FS.9/dst) JUGA bisa relevan ke proses BUSBAR (via
            // bom_proses_relevan, bener secara fisik - lihat komentar BUSBAR_KOMPONEN_VALID),
            // tapi progress-nya harus nyimpen di checklist[kode].progress.BUSBAR (jalur di bawah),
            // BUKAN di sini - busbar_progress cuma buat 7 nama batang busbar tetap.
            if(!BUSBAR_KOMPONEN_VALID.has(komp))return;
            // Progress busbar disimpan di checklist dengan key nama komponen
            const cl=newChecklist[komp]||panel.checklist?.[komp];
            const pct=cl?.progress?.["BUSBAR"]||getProgressOnDate(cl,"BUSBAR",viewDate)||0;
            // FIX (30 Sep 2026) - JANGAN simpan key bernilai 0: key 0 yang nyangkut (komponen
            // pernah dijadwal lalu dihapus dari jadwal tanpa dikerjakan) dulu muncul sebagai
            // baris BUSBAR "TO DO" hantu di vista-teknik & narik % BUSBAR panel. Key DIHAPUS
            // (bukan dilewati) kalau 0, biar koreksi ke 0 tetap gak ninggalin nilai lama >0 -
            // pembaca (getBusbarProgress) anggap key hilang = 0, sama persis kayak nilai 0.
            if(pct>0) newBusbarProgress[komp]=pct;
            else delete newBusbarProgress[komp];
          });
        });
        busbarProgressUpdate=newBusbarProgress;
      }
      // Retry singkat; kalau tetap gagal, checklist panel ini DILEWATI (bukan dianggap sukses) -
      // angka yang udah dipilih user tetap ada di panelsMap dari langkah pilih persentase
      // sebelumnya (updatePctManual/dkk), cuma checkpoint "terkunci"-nya yang belum tersimpan.
      const partial:Record<string,any>={};
      touchedKode.forEach(kode=>{ partial[kode]=newChecklist[kode]; });
      try{
        if(Object.keys(partial).length>0){
          const{error}=await withRetry(()=>mergePanelChecklistDalam(Number(panelId),Object.fromEntries(Object.keys(partial).map(k=>[k,{lama:panel.checklist?.[k],baru:partial[k]}]))));
          if(error)throw error;
        }
        if(busbarProgressUpdate){
          const{error}=await withRetry(()=>supabase.from("panels").update({busbar_progress:busbarProgressUpdate}).eq("id",Number(panelId)));
          if(error)throw error;
        }
      }catch(err){
        // FIX (29 Sep 2026) - dulu error ditelan (catch polos) & dirangkum jadi "koneksi
        // lambat/putus" apapun penyebabnya. Sekarang detail asli di-log + alasan per panel dibawa
        // ke alert rangkuman. Checkpoint/ccp panel yang GAGAL ini juga dibuang dari antrean flush
        // di akhir fungsi - dulu tetap ke-insert walau checklist-nya ditolak (log palsu).
        console.error(`[Kunci Progress Hari Ini] panel ${panel.nama||panelId} gagal simpan:`,err);
        panelGagal.push({nama:panel.nama||("Panel #"+panelId),err});
        for(let i=checkpointLogEntries.length-1;i>=0;i--)if(checkpointLogEntries[i].panel_id===Number(panelId))checkpointLogEntries.splice(i,1);
        for(let i=ccpEntries.length-1;i>=0;i--)if(ccpEntries[i].panelId===Number(panelId))ccpEntries.splice(i,1);
        continue;
      }
      setPanelsMap(prev=>({...prev,[panelId]:{...panel,checklist:newChecklist,
        ...(busbarProgressUpdate?{busbar_progress:busbarProgressUpdate}:{})}}));

      for(const c of timerStopCandidates){
        await autoStopTimerJikaSelesai(Number(panelId),c.kode,c.proses,100,c.idsKomp);
      }

      // Bersihkan komponen yang sudah 100% selesai dari raw_schedule (khusus WIRING CONTROL/POWER)
      // Best-effort - checklist utama panel ini sudah aman tersimpan di atas.
      // BUG FIX (5 Agu 2026): sama persis pola fix di lockSingleKomponen - (a) tanggal < TODAY
      // dibiarkan utuh (jangan hapus jejak riwayat), (b) token __wiring_ ikut dibersihkan begitu
      // gak ada lagi kode asli yang tersisa di entry itu (biar gak nyangkut jadi "row kosong").
      try{
        for(const proses of myProses){
          if(proses!=="WIRING CONTROL"&&proses!=="WIRING POWER")continue;
          const komponenSelesai=Object.keys(newChecklist).filter(kode=>
            (newChecklist[kode]?.progress?.[proses]||0)>=100
          );
          if(komponenSelesai.length===0)continue;
          const{data:rawRows}=await withRetry(()=>supabase.from("raw_schedule").select("id,schedule").eq("panel_id",Number(panelId)).eq("proses",proses));
          for(const row of rawRows||[]){
            let berubah=false;
            const newSchedule:any={};
            for(const[tglKey,entries] of Object.entries(row.schedule||{}) as [string,any[]][]){
              if(tglKey<TODAY){newSchedule[tglKey]=entries;continue;}
              const newEntries=entries.map((entry:any)=>{
                const filteredKomp=(entry.komponen||[]).filter((k:string)=>!komponenSelesai.includes(k));
                const sisaKodeAsli=filteredKomp.filter((k:string)=>!k.startsWith('__wiring_'));
                const finalKomp=sisaKodeAsli.length>0?filteredKomp:sisaKodeAsli;
                if(finalKomp.length!==(entry.komponen||[]).length)berubah=true;
                return{...entry,komponen:finalKomp};
              }).filter((entry:any)=>(entry.komponen||[]).length>0);
              if(newEntries.length>0)newSchedule[tglKey]=newEntries;
            }
            if(berubah){
              await withRetry(()=>supabase.from("raw_schedule").update({schedule:newSchedule}).eq("id",row.id));
            }
          }
        }
      }catch{ /* best-effort, checklist utama sudah aman */ }
    }

    // simpan checkpoint log - siapa nyampein checkpoint berapa, buat riwayat kontribusi per operator
    // Best-effort - progress utama sudah aman tersimpan di atas, ini cuma histori kontribusi.
    if(checkpointLogEntries.length>0){
      try{ const{error:cpErr}=await catatCheckpoint(checkpointLogEntries); if(cpErr)console.error("[Kunci Progress Hari Ini] insert progress_checkpoint_log gagal:",cpErr); }catch(cpErr){ console.error("[Kunci Progress Hari Ini] insert progress_checkpoint_log gagal (retry habis):",cpErr); }
    }
    // FASE 3 (21 Sep 2026) - flush dual-write component_process_progress. sudahDisimpan100=
    // pct>=100 (baris ini SENDIRI representasi "checkpoint hari ini", sama rumus lockSingleKomponen).
    // Best-effort per baris (console.error, TIDAK gagalin lockProgress) - checklist+checkpoint
    // di atas sudah aman tersimpan duluan.
    if(ccpEntries.length>0){
      await Promise.all(ccpEntries.map(e=>
        upsertComponentProcessProgress({
          panelId:e.panelId,kode:e.kode,proses:e.proses,tahap:null,pct:e.pct,qtyDone:e.qtyDone??null,
          qtyTotal:e.qtyTotal,operatorNama:e.operatorNama,operatorAt:new Date().toISOString(),
          sudahDisimpan100:e.pct>=100,updatedBy:e.operatorNama,
        }).then(({error})=>{if(error)console.error("dual-write component_process_progress gagal (lockProgress):",error);})
          .catch(err=>console.error("dual-write component_process_progress GAGAL TOTAL setelah retry habis (lockProgress) - ccp bisa nyangkut basi:",err))
      ));
    }

    // Catatan kendala per proses (tabel kendala) DIHAPUS 23 Okt 2026 - digantikan menu Kendala (kendala_produksi,
    // TabKendala). Dulu satu catatan disalin ke semua panel prosesnya & hanya tersimpan lewat tombol ini.

    // Hitung busbar tasks juga
    const busbarCount=todayTasks.filter((t:any)=>t.proses==="BUSBAR").length;
    if(count>0||busbarCount>0){
      setLockedCells(newLocked);
      if(panelGagal.length===0){
        setLockMsg(true);
        setTimeout(()=>setLockMsg(false),2500);
      }else{
        const adaDitolakServer=panelGagal.some(g=>klasifikasiErrorSimpan(g.err).jenis==="server");
        alert("Sebagian progress berhasil dikunci. GAGAL simpan "+panelGagal.length+" panel:\n\n"
          +panelGagal.map(g=>"- "+g.nama+": "+ringkasAlasanGagal(g.err)).join("\n")
          +"\n\nData yang sudah dipilih TETAP ADA di layar."
          +(adaDitolakServer?" Panel yang DITOLAK SERVER bukan masalah koneksi - periksa angka yang diisi, atau laporkan ke admin beserta pesan ini.":" Coba tekan Kunci Progress lagi."));
      }
    }
    // Selalu set pernahDikunci=true setiap kali tombol diklik (terlepas ada perubahan atau tidak)
    setPernahDikunci(true);
  };

  const thS:any={background:"#1e3a8a",color:"#fff",padding:"7px 8px",fontWeight:700,fontSize:10,
    whiteSpace:"nowrap",letterSpacing:.3,textAlign:"center",borderRight:"1px solid #ffffff15",
    position:"sticky",top:0,zIndex:3};

  // ── Setup shift screen ──
  if(!shiftSet){
    return(
      <div style={{padding:20,maxWidth:480,margin:"0 auto"}} className="fi">
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:24}}>
          <div style={{width:48,height:48,borderRadius:12,background:cfg.bg,display:"flex",alignItems:"center",justifyContent:"center",fontSize:24}}>{cfg.icon}</div>
          <div>
            <div style={{fontWeight:800,fontSize:17,color:"#1e293b"}}>{cfg.label}</div>
            <div style={{fontSize:12,color:"#64748b"}}>Setup sesi kerja hari ini</div>
          </div>
        </div>
        <Card>
          <div style={{marginBottom:16}}>
            <Lbl>Tanggal</Lbl>
            <Inp type="date" value={viewDate} onChange={(e:any)=>setViewDate(e.target.value)}/>
          </div>
          <div style={{marginBottom:16}}>
            <Lbl>Shift</Lbl>
            <div style={{display:"flex",gap:10}}>
              {["1","2"].map(s=>(
                <button key={s} onClick={()=>setShift(s)}
                  style={{flex:1,padding:"12px",borderRadius:10,border:`2px solid ${shift===s?WARNA.aksen:"#e2e8f0"}`,
                    background:shift===s?WARNA.aksen+"18":"#f8fafc",color:shift===s?WARNA.aksenTeks:"#64748b",
                    cursor:"pointer",fontWeight:800,fontSize:16,transition:"all .15s"}}>
                  Shift {s}
                </button>
              ))}
            </div>
          </div>
          <Btn style={{width:"100%",padding:13,fontSize:15}} onClick={mulaiSesiShift}>
            Mulai Kerja →
          </Btn>
        </Card>
      </div>
    );
  }

  // ── No tasks ──
  if(loadingData){
    return(
      <div style={{padding:40,textAlign:"center",color:"#64748b"}}>
        <div style={{fontSize:24,marginBottom:8}}>⏳</div>
        <div style={{fontWeight:600}}>Memuat data...</div>
      </div>
    );
  }

  if(todayTasks.length===0){
    return(
      <div style={{padding:16,maxWidth:520,margin:"0 auto"}} className="fi">
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <div style={{width:36,height:36,borderRadius:10,background:cfg.bg,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18}}>{cfg.icon}</div>
            <div>
              <div style={{fontWeight:700,fontSize:14,color:"#1e293b"}}>{user.nama} — Shift {shift}</div>
              <div style={{fontSize:11,color:"#64748b"}}>{fmtDate(viewDate)}</div>
            </div>
          </div>
          <button onClick={bukaGantiShift}
            style={{fontSize:11,color:WARNA.redup,background:"none",border:"1px solid #e2e8f0",borderRadius:6,padding:"4px 10px",cursor:"pointer"}}>
            Ganti Shift
          </button>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:20,background:"#fff",borderRadius:12,padding:"10px 14px",border:"1.5px solid #e2e8f0"}}>
          <button onClick={()=>setViewDate(addDays(viewDate,-1))} style={{width:34,height:34,borderRadius:8,border:"1px solid #e2e8f0",background:"#f8fafc",cursor:"pointer",fontSize:16,display:"flex",alignItems:"center",justifyContent:"center",color:"#475569"}}>‹</button>
          <div style={{flex:1,textAlign:"center"}}>
            <div style={{fontWeight:700,fontSize:13,color:"#1e293b"}}>{fmtDate(viewDate)}</div>
            {viewDate===TODAY&&<div style={{fontSize:11,color:WARNA.aksenTeks,fontWeight:600}}>Hari Ini</div>}
          </div>
          <button onClick={()=>setViewDate(addDays(viewDate,1))} style={{width:34,height:34,borderRadius:8,border:"1px solid #e2e8f0",background:"#f8fafc",cursor:"pointer",fontSize:16,display:"flex",alignItems:"center",justifyContent:"center",color:"#475569"}}>›</button>
        </div>
        <div style={{textAlign:"center",padding:"40px 20px"}}>
          <div style={{fontSize:40,marginBottom:10}}>📋</div>
          <div style={{fontWeight:700,fontSize:15,color:"#1e293b",marginBottom:6}}>Tidak ada jadwal</div>
          <div style={{fontSize:13,color:WARNA.redup,marginBottom:16}}>Belum ada rencana kerja untuk tanggal ini</div>
        </div>
      </div>
    );
  }

  // ── Main tabel ──
  return(
    <div style={{padding:16}} className="fi">
      {/* Reminder timer lama - non-blocking, bisa diabaikan (poin #4), gak nutup layar */}
      {timerReminders.length>0&&(
        <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:16}}>
          {timerReminders.map(r=>(
            <div key={r.id} style={{background:"#fffbeb",border:"1px solid #fde68a",borderRadius:10,padding:"10px 12px",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
              <span style={{fontSize:18,flexShrink:0}}>⏰</span>
              <div style={{flex:1,minWidth:180}}>
                <div style={{fontSize:12.5,fontWeight:700,color:"#92400e"}}>{r.catatan}</div>
                <div style={{fontSize:10.5,color:"#a16207"}}>{r.panel_nama} · {r.pekerja_nama}</div>
              </div>
              <div style={{display:"flex",gap:6,flexShrink:0}}>
                <button onClick={()=>dismissReminder(r.id)}
                  style={{fontSize:11,fontWeight:700,color:"#92400e",background:"#fef3c7",border:"1px solid #fde68a",borderRadius:8,padding:"7px 12px",cursor:"pointer"}}>
                  Ya, masih dikerjakan
                </button>
                <button onClick={()=>selesaikanDariReminder(r)}
                  style={{fontSize:11,fontWeight:700,color:"#fff",background:"#d97706",border:"none",borderRadius:8,padding:"7px 12px",cursor:"pointer"}}>
                  Selesai, saya lupa matikan
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {/* header */}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:8}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <div style={{width:40,height:40,borderRadius:10,background:cfg.bg,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20}}>{cfg.icon}</div>
          <div>
            <div style={{fontWeight:800,fontSize:15,color:"#1e293b"}}>{cfg.label} — {fmtDate(viewDate)}</div>
            <div style={{fontSize:12,color:"#64748b"}}>Shift {shift} · {todayTasks.length} tugas</div>
          </div>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <div style={{display:"flex",alignItems:"center",gap:4,background:"#fff",borderRadius:8,padding:"4px 8px",border:"1px solid #e2e8f0"}}>
            <button onClick={()=>setViewDate(addDays(viewDate,-1))} style={{width:26,height:26,borderRadius:6,border:"none",background:"#f8fafc",cursor:"pointer",fontSize:14,color:"#475569"}}>‹</button>
            <span style={{fontSize:11,fontWeight:600,color:"#475569",padding:"0 4px"}}>{fmtShort(viewDate)}</span>
            <button onClick={()=>setViewDate(addDays(viewDate,1))} style={{width:26,height:26,borderRadius:6,border:"none",background:"#f8fafc",cursor:"pointer",fontSize:14,color:"#475569"}}>›</button>
          </div>
          <button onClick={bukaGantiShift}
            style={{fontSize:11,color:WARNA.redup,background:"none",border:"1px solid #e2e8f0",borderRadius:6,padding:"5px 10px",cursor:"pointer"}}>
            Ganti Shift
          </button>
        </div>
      </div>

      <WoUrgentBanner/>
      {FITUR_TIDAK_DIPERLUKAN&&tandaBelumTermuat&&(
        <div role="status" style={{fontSize:11,color:"#92400e",background:"#fffbeb",border:"1px solid #fde68a",borderRadius:8,padding:"6px 10px",marginBottom:10}}>
          {PESAN_TANDA_BELUM_TERMUAT}
        </div>
      )}

      {/* stats per proses */}
      <div style={{display:"flex",gap:8,marginBottom:16,flexWrap:"wrap"}}>
        {myProses.map(pr=>{
          const tasks=tasksByProses[pr]||[];
          if(!tasks.length)return null;
          // Komponen yang selesai SEBELUM viewDate tidak dihitung (sama dgn daftar kartu - 21 Okt 2026).
          const bukanSisaSelesai=(panel:any,k:string)=>pr==="BUSBAR"||!selesaiSebelumTanggal(panel?.checklist?.[k],pr,viewDate);
          // (Rilis B1.1) rumus chip LAMA apa adanya; hanya kode bertanda admin (PROSES_TANDA_OPERATOR, flag nyala) yang dikurangi
          // (lib/tandaOperator kodeBertandaOperator - predikat sama dgn loop kartu). Flag mati / tanpa tanda -> angka sama persis.
          const bukanBertandaChip=(t:{panel_id?:number;panelId?:number},k:string)=>!kodeBertandaOperator(t.panel_id||t.panelId,pr,k,FITUR_TIDAK_DIPERLUKAN);
          const totalKomp=tasks.reduce((a:number,t:any)=>{
            const panel=panelsMap[t.panel_id||t.panelId];
            return a+(t.komponen||[]).filter((k:string)=>(panel?.checklist?.[k]?.qty||0)>0&&bukanSisaSelesai(panel,k)&&bukanBertandaChip(t,k)).length;
          },0);
          const doneKomp=tasks.reduce((a:number,t:any)=>{
            const panel=panelsMap[t.panel_id||t.panelId];
            return a+(t.komponen||[]).filter((k:string)=>getLatestProgress(panel?.checklist?.[k],pr)>=100&&bukanSisaSelesai(panel,k)&&bukanBertandaChip(t,k)).length;
          },0);
          const pc=PROSES_COLOR[pr]||"#64748b";
          return(
            <div key={pr} style={{background:"#fff",borderRadius:8,padding:"6px 12px",border:`1.5px solid ${pc}30`,
              borderLeft:`3px solid ${pc}`,display:"flex",gap:8,alignItems:"center"}}>
              <span style={{fontSize:11,fontWeight:700,color:pc}}>{pr}</span>
              <span style={{fontSize:11,color:WARNA.redup}}>{doneKomp}/{totalKomp} komponen</span>
            </div>
          );
        })}
      </div>

      {/* filter */}
      {(proyekList.length>1||panelList.length>1)&&(
        <div style={{display:"flex",gap:8,marginBottom:12,flexWrap:"wrap",alignItems:"center",
          background:"#fff",borderRadius:10,padding:"8px 12px",border:"1px solid #e2e8f0"}}>
          <span style={{fontSize:11,color:WARNA.redup,fontWeight:600}}>Filter:</span>
          {proyekList.length>1&&(
            <select value={fProyek} onChange={e=>{setFProyek(e.target.value);setFPanel("ALL");}}
              style={{padding:"4px 10px",borderRadius:8,border:"1.5px solid #e2e8f0",
                background:"#f8fafc",fontSize:11,fontWeight:600,color:"#475569",cursor:"pointer"}}>
              <option value="ALL">Semua Proyek</option>
              {proyekList.map((p:any)=><option key={p} value={p}>{p}</option>)}
            </select>
          )}
          {panelList.length>1&&(
            <select value={fPanel} onChange={e=>setFPanel(e.target.value)}
              style={{padding:"4px 10px",borderRadius:8,border:"1.5px solid #e2e8f0",
                background:"#f8fafc",fontSize:11,fontWeight:600,color:"#475569",cursor:"pointer",maxWidth:220}}>
              <option value="ALL">Semua Panel</option>
              {panelList.map((p:any)=><option key={p} value={p}>{p}</option>)}
            </select>
          )}
          {(fProyek!=="ALL"||fPanel!=="ALL")&&(
            <button onClick={()=>{setFProyek("ALL");setFPanel("ALL");}}
              style={{padding:"4px 10px",borderRadius:8,border:"1px solid #fecaca",
                background:"#fef2f2",color:"#dc2626",fontSize:11,fontWeight:600,cursor:"pointer"}}>
              ✕ Reset
            </button>
          )}
        </div>
      )}

      {/* MEKANIK Level 1 - grid pilih proses (Potong/Bending/Stel/Finishing), pola sama persis
          grid BUSBAR (setSelectedBusbarTahap) di bawah. Cuma nampil kalau login "Mekanik"
          gabungan DAN belum pilih proses - begitu dipilih, myProses difilter jadi 1 item di
          bawah dan render per-proses aslinya (myProses.map) jalan APA ADANYA, gak diubah. */}
      {isMekanikConsolidated&&!selectedMekanikProses&&(
        <Card style={{marginBottom:20,padding:16}}>
          <div style={{fontWeight:800,fontSize:14,color:"#1e293b",marginBottom:2}}>MEKANIK</div>
          <div style={{fontSize:11,color:WARNA.redup,marginBottom:14}}>Pilih proses yang mau dikerjakan</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(2,1fr)",gap:10}}>
            {myProses.map((p:string)=>(
              <button key={p} onClick={()=>setSelectedMekanikProses(p)}
                style={{background:"#fff",borderRadius:14,padding:"16px 10px",
                  border:"1.5px solid #e2e8f0",boxShadow:"0 2px 8px #0000000a",
                  display:"flex",flexDirection:"column",alignItems:"center",gap:8,
                  cursor:"pointer",fontFamily:"inherit"}}>
                <div style={{width:44,height:44,borderRadius:12,background:PROSES_COLOR[p]||"#d97706",
                  display:"flex",alignItems:"center",justifyContent:"center"}}>
                  <span style={{fontSize:18,color:"#fff",fontWeight:800}}>{p[0]}</span>
                </div>
                <span style={{fontSize:13,fontWeight:700,color:"#1e293b"}}>{p}</span>
              </button>
            ))}
          </div>
        </Card>
      )}
      {isMekanikConsolidated&&selectedMekanikProses&&(
        <div style={{marginBottom:8}}>
          <button onClick={()=>setSelectedMekanikProses(null)}
            style={{fontSize:11,color:"#64748b",fontWeight:700,background:"#fff",border:"1px solid #e2e8f0",borderRadius:8,padding:"5px 10px",cursor:"pointer"}}>
            ← Kembali ke Pilih Proses
          </button>
        </div>
      )}

      {/* tabel per proses */}
      {(isMekanikConsolidated?(selectedMekanikProses?myProses.filter((p:string)=>p===selectedMekanikProses):[]):myProses).map(proses=>{
        const tasks=tasksByProses[proses]||[];
        if(!tasks.length)return null;
        const pc=PROSES_COLOR[proses]||"#64748b";

        let rows:any[]=[];
        // Safety-net: kalau ada 2 renhar row yang kebetulan sama-sama punya kode komponen yang
        // sama buat panel+proses ini (mis. bug dobel-insert lama, atau data yang belum sempat
        // dibersihin), jangan sampai nongol jadi 2 row/card - ambil yang pertama ketemu aja.
        const seenRowKeys=new Set<string>();
        tasks.forEach((task:any)=>{
          const panelId=task.panel_id||task.panelId;
          const panel=panelsMap[panelId];
          if(!panel)return;
          const panelCfg=getEffCfg(panel.tipe);
          if(!panelCfg)return;
          const allItems=panelCfg.wps.flatMap((w:any)=>w.items);
          const priColor=PRIORITAS_COLOR[task.prioritas||"Sedang"]||"#64748b";

          (task.komponen||[]).forEach((kode:string,ki:number)=>{
            // Handle token wiring khusus: __wiring_{org}org_{bobot}
            if(kode.startsWith("__wiring_")){
              // Token wiring (bobot/jumlah-orang, badge terkait DIHAPUS 20 Sep 2026 - lihat
              // retirement fcs_schedule) - gak bikin baris sendiri, komponen real di bawah yang
              // jadi baris (per-komponen tracking). Token-nya sendiri tetap di-skip di sini.
              return;
            }
            const rowKey=`${panelId}_${kode}`;
            if(seenRowKeys.has(rowKey))return;
            seenRowKeys.add(rowKey);
            const isBusbarKomp=proses==="BUSBAR";
            const item=allItems.find((it:any)=>it.kode===kode);
            // Untuk BUSBAR, komponen adalah nama langsung (H-BUS, INCOMING, dll)
            // (Rilis B1) SATU aturan baris kartu (lib/tandaOperator keadaanBarisTugas, dipakai juga chip statistik): bukan item
            // BOM (non-BUSBAR), qty 0 (non-BUSBAR), atau selesai sebelum viewDate (non-BUSBAR) -> bukan kartu; urutan & isi sama
            // dgn tiga pemeriksaan lama (komentar asalnya di bawah). Flag nyala: bertanda admin -> kartu hanya tampil selama
            // masih ada timer berjalan (KartuTidakDiperlukan: hanya tombol Selesai).
            const keadaanBaris=keadaanBarisTugas({panel,panelId,kode,proses,viewDate,adaItem:!!item,fitur:FITUR_TIDAK_DIPERLUKAN});
            if(keadaanBaris==="buang")return;
            const bertanda=keadaanBaris==="bertanda";
            if(bertanda&&!adaTimerBerjalanKode(timerHariIni,panelId,kode,proses))return;
            const busbarItem=isBusbarKomp?{kode,nama:kode}:null;
            const cl=panel.checklist?.[kode]||{qty:0,qtyProses:{},progress:{},progressByDate:{},qtyProsesByDate:{}};
            const qtyKomp=isBusbarKomp?0:cl.qty||0;
            // BUG FIX (5 Agu 2026): komponen dengan qty 0 (kode ada di BOM/task.komponen tapi gak
            // dibutuhkan buat panel ini) sempat lolos tampil sebagai baris pekerjaan - ketauan dari
            // laporan PANEL MCC SILO AGING (Sekatan Samping/Belakang/Kupingan Tutup Belakang, qty=0
            // di checklist) muncul di PAINTING. Root cause di raw_schedule (kode-nya di-assign manual
            // ke jadwal biarpun qty=0), TAPI filter di sini yang seharusnya jaga-jaga malah gak ada -
            // affect SEMUA proses/divisi yang lewat loop ini (dicek: PACKING/BUSBAR/PAINTING/RENDAM/
            // BENDING/RAKIT/POTONG/QC TEST semua kena di data hari ini). BUSBAR dikecualikan - proses
            // itu emang gak punya konsep qty per-komponen sama sekali (qtyKomp selalu 0 by design).
            // -> pemeriksaan qty kini di keadaanBarisTugas (Rilis B1).
            // (21 Okt 2026, insiden SISWOYO 547 FS.13 STEL) komponen yang SUDAH selesai SEBELUM viewDate bukan
            // pekerjaan hari ini - walau baris renhar masih memuatnya (jadwal terbit ulang / multi-hari selesai
            // lebih cepat). Dulu kartu cuma disembunyikan kalau disimpan 100% PADA viewDate -> operator
            // mengerjakan & menyimpan ulang. Selesai tepat hari ini tetap tampil seperti biasa (aturan B.3).
            // BUSBAR dikecualikan: progress-nya per tahap (busbarTahap), bukan progressByDate per proses.
            // -> pemeriksaan ini kini di keadaanBarisTugas (Rilis B1).
            const qtyProses=isBusbarKomp?0:cl.qtyProsesByDate?.[proses]?.[viewDate]??cl.qtyProses?.[proses]??0;
            const pct=isBusbarKomp?(cl.progress?.[proses]||0):getProgressOnDate(cl,proses,viewDate);
            const wpDef=isBusbarKomp?null:panelCfg.wps.find((w:any)=>w.items.some((it:any)=>it.kode===kode));
            // Sudah disimpan (klik "Simpan Progress") hari ini dengan pct 100 - bukan cuma qty kebetulan penuh.
            const sudahDisimpan100=sudahDisimpan100Pada(cl,proses,viewDate); // (Tahap 4.2) abaikan entri sebelum koreksi admin
            // Timer pernah dimulai (walau udah di-stop lagi) - buat gating input qty di POTONG/BENDING/STEL/FINISHING.
            const idsKompRow=getFlatOperatorIds(task,kode);
            const sudahPernahMulai=idsKompRow.some((pid:number)=>!!timerPernahMulai[`${panelId}_${kode}_${proses}_${pid}`]);
            const relevantProsesKode=getRelevantProsesForKode(kode,panel.tipe,prosesRelevanSet,prosesRelevanHasMapping);
            const petaPipeline=getBestProgressMap(cl);
            // (T2) peta khusus status: proses mekanik bertanda admin = 100 (flag mati -> peta tanda kosong -> peta sama)
            const petaStatus=petaStatusDenganTanda(petaPipeline,panelId,kode,petaDikecualikanGlobal(),proses);
            const relevanStatus=relevanStatusDenganTanda(relevantProsesKode,panelId,kode,petaDikecualikanGlobal(),proses); // (T2b) = pendahulu getUrutanCap
            const pipelineStatus=computeProsesStatus(petaStatus,proses,relevanStatus);
            const alasanStatus=isBusbarKomp?null:alasanNotYet(petaStatus,proses,relevanStatus);
            rows.push({task,panel,panelId,item:item||busbarItem,kode,qtyKomp,qtyProses,pct,priColor,ki,wpDef,
              isFirst:ki===0,rowCount:(task.komponen||[]).length,isBusbar:isBusbarKomp,
              aktualSelesai:getFirstCompletionDate(cl,proses),sudahDisimpan100,sudahPernahMulai,pipelineStatus,alasanStatus,
              ...(bertanda?{bertanda:true}:{})});
          });
        });

        // Urutkan per WP (ascending, WP1 dulu) lalu per urutan komponen dalam WP itu (kolom
        // `urutan` bom_master, sudah kepake buat nyusun panelCfg.wps.items di getEffCfg - di sini
        // tinggal REUSE lewat wpDef.items.findIndex, gak query/hitung ulang). BUSBAR (wpDef null,
        // by-design gak punya struktur WP) sengaja gak ikut kena urut ulang - urutan relatifnya
        // dipertahankan (Array.sort JS stabil). Angka WP diambil dari digit di label ("WP2"->2,
        // bukan localeCompare string biar "WP10" gak nyalip ke depan "WP2").
        const wpSortNum=(wp:any)=>{
          const m=String(wp||"").match(/(\d+)/);
          return m?parseInt(m[1],10):999;
        };
        rows.sort((a:any,b:any)=>{
          const wpA=wpSortNum(a.wpDef?.wp),wpB=wpSortNum(b.wpDef?.wp);
          if(wpA!==wpB)return wpA-wpB;
          const idxA=a.wpDef?.items?.findIndex((it:any)=>it.kode===a.kode)??999;
          const idxB=b.wpDef?.items?.findIndex((it:any)=>it.kode===b.kode)??999;
          return idxA-idxB;
        });

        // SCOPE ke tahap yang dipilih di Level 1 (KOREKSI URUTAN NAVIGASI, 2 Sep 2026) - override
        // pipelineStatus tiap row jadi status TAHAP itu (bukan status BUSBAR gabungan), dan exclude
        // kode yang gak punya tahap ini sama sekali (COUPLER/GROUND gak punya HEATSHRINK). Cukup 1
        // titik override di sini - semua logic hilir (tab status, badge, gating kartu, chip grid)
        // otomatis ikut baca status ter-scope tanpa perlu diubah satu-satu, karena semua baca
        // r.pipelineStatus yang sama.
        if(proses==="BUSBAR"&&selectedBusbarTahap){
          rows=rows.map((r:any)=>{
            const urutanR=getUrutanTahapBusbar(r.kode,panelsMap[r.panelId]?.tipe);
            const tiR=urutanR.indexOf(selectedBusbarTahap);
            if(tiR<0)return null;
            const busbarTahapStateR=getBusbarTahapState(panelsMap[r.panelId]?.checklist?.[r.kode],r.kode,panelsMap[r.panelId]?.tipe);
            return{...r,pipelineStatus:computeBusbarTahapStatus(tiR,urutanR,busbarTahapStateR)};
          }).filter(Boolean);
        }

        const isDone=(r:any)=>r.pct===100;
        const isDrilldownProses=["WIRING CONTROL","WIRING POWER","BUSBAR"].includes(proses);
        const PROSES_KUMPUL_DULU_DESKTOP=["POTONG","RENDAM","PAINTING"];
        // Mobile: titik awal pilih komponen dibalik jadi Jenis Komponen -> Panel buat proses ini.
        const PROSES_PILIH_PER_KOMPONEN=["BENDING","STEL","FINISHING","RENDAM","PAINTING","BUSBAR","RAKIT","PASANG KOMPONEN"];
        const visibleRowsPraStatus=(isDrilldownProses||viewMode==='mobile'||PROSES_KUMPUL_DULU_DESKTOP.includes(proses))?rows.filter((r:any)=>r.bertanda||(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode)):rows; // (B1.1 M3) bertanda ber-timer selalu tampil (tombol Selesai)
        // SCOPE FIX (6 Agu 2026): filter status pipeline itu buat GRID KOMPONEN sebelum collect
        // (chip "jenis komponen"/"panel" di bawah), BUKAN buat area kartu yang udah di-collect ini.
        // visibleRows balik ke murni collect-state kayak semula, gak lagi dipengaruhi statusFilter -
        // begitu operator collect suatu komponen, dia tetap kelihatan di sini apapun tab filter yang
        // lagi aktif. chipSourceRows (dipakai di grid picker di bawah) yang nanggung filtering-nya.
        const visibleRows=visibleRowsPraStatus;
        // Sumber grid picker (chip jenis komponen/panel) SEBELUM collect - filter status di sini,
        // bukan collect-state. "Semua" nunjukin semua rows kayak biasa.
        const chipSourceRows=(statusFilter==="ALL"?rows:rows.filter((r:any)=>r.pipelineStatus===statusFilter)).filter((r)=>!r.bertanda); // (B1.2 K-3) kartu jenis/panel pemilih tanpa baris bertanda
        // AUDIT FIX (6 Agu 2026): komponen NOT YET yang KEBETULAN udah punya timer aktif (mis. dari
        // sebelum fitur status pipeline ini ada, atau dari operator lain di kode yang sama) TIDAK
        // BOLEH ikut di-lock - dicek langsung ke data live: ada 8 timer aktif hari ini di komponen
        // yang kebaca NOT YET, kalau di-lock operator gak akan bisa STOP timer itu sama sekali
        // lewat card manapun. Prefix match ke timerAktif (bukan exact key) biar nangkep operator ID
        // apapun.
        // AUDIT FIX (11 Sep 2026, root cause bug "Heat-Shrink 100% padahal Plating 0%"): buat BUSBAR
        // prefix-match di atas TANPA tahap salah nangkep timer TAHAP LAIN (timerKey formatnya
        // panelId_kode_proses_pekerjaId_TAHAP - prefix panelId_kode_proses_ doang cocok ke tahap
        // apapun) - akibatnya timer Fabrikasi yang masih jalan bisa bikin kartu Heat-Shrink kebaca
        // "punya timer aktif" juga padahal timernya bukan punya Heat-Shrink. Sekarang scoped ke
        // selectedBusbarTahap (tahap yang lagi dibuka operator) - HARUS exact match suffix tahap,
        // bukan cuma prefix. Proses lain (non-BUSBAR, gak punya dimensi tahap) tetap prefix match
        // apa adanya, gak berubah.
        const rowHasActiveTimer=(r:any)=>{
          const prefix=`${r.panelId}_${r.kode}_${proses}_`;
          const tahapNow=proses==="BUSBAR"?selectedBusbarTahap:null;
          return Object.keys(timerAktif).some(k=>k.startsWith(prefix)&&(!tahapNow||k.endsWith(`_${tahapNow}`)));
        };
        // Target aksi massal (Mulai/Simpan Semua/dst) - NOT YET dikeluarkan, KECUALI yang udah
        // punya timer aktif (biar "Selesai Semua" bisa tetap jangkau & stop timer itu). Kartu NOT
        // YET udah di-disable (pointerEvents:none) individual dengan pengecualian yang sama, tapi
        // tombol aksi massal ini beroperasi di luar kartu jadi butuh exclude terpisah - kalau gak,
        // "Simpan Semua Progress" bisa nyimpen progress komponen yang harusnya belum boleh
        // dikerjakan sama sekali.
        // SATU aturan kunci (25 Sep 2026, kasus RENDAM "Groundplate" tab To Do -> PP-ELECTRONIC
        // WM.2 kebuka Not Yet): dulu kartu/tombol massal/tabel desktop masing-masing nulis kondisi
        // sendiri, dan popup pilih panel/komponen GAK ngecek sama sekali - operator bisa collect
        // komponen Not Yet (POTONG/BENDING 0%) lalu kartunya langsung ke-lock di area kerja.
        // - rowNotYetTanpaTimer: aturan dasar (NOT YET & gak ada timer aktif - timer aktif tetap
        //   boleh dijangkau biar bisa di-STOP, lihat AUDIT FIX 6 Agu di atas).
        // - isRowLocked: yang dipakai kartu & popup - BUSBAR dikecualikan (REVISI 11 Sep 2026, cap
        //   dinamis per tahap di tombol PCT_STEPS + trigger DB, bukan lock kartu).
        const rowNotYetTanpaTimer=(r:any)=>r.pipelineStatus==="NOT YET"&&!rowHasActiveTimer(r);
        const isRowLocked=(r:any)=>proses!=="BUSBAR"&&rowNotYetTanpaTimer(r);
        // TANDA MENDESAK (29 Sep 2026) - SATU fungsi dipakai kartu grid PANEL & grid KOMPONEN (lihat
        // lib/urgensiDeadline.ts). Urgensi = Target TERDEKAT di antara baris kartu itu (kartu komponen
        // gabungan banyak panel). bisaNaik=false kalau kartu udah tuntas, atau gak ada satupun baris
        // yang masih bisa dikerjakan (semua Done / Not Yet terkunci) -> tanda tetap tampil (pudar),
        // tapi gak ikut naik ke atas. Prioritas (Tinggi/Sedang/Rendah) TIDAK disentuh sama sekali.
        const infoUrgensiKartu=(groupRows:any[],sudahTuntas:boolean):{urgensi:UrgensiDeadline|null;bisaNaik:boolean}=>{
          const urgensi=getUrgencyBadge(targetTerdekat(groupRows.map((r:any)=>woTargetMap[r.task.wo_id||r.task.woId])));
          const bisaNaik=!sudahTuntas&&groupRows.some((r:any)=>!isRowLocked(r)&&r.pipelineStatus!=="DONE");
          return{urgensi,bisaNaik};
        };
        const badgeMendesak=(u:UrgensiDeadline,pudar:boolean)=>(
          <span title={u.judul} style={{flexShrink:0,background:u.bg,color:u.warna,border:`1px solid ${u.border}`,
            borderRadius:20,padding:"0 6px",fontSize:8.5,fontWeight:800,letterSpacing:.2,lineHeight:"15px",opacity:pudar?0.55:1}}>
            {u.label}
          </span>
        );
        // Garis kiri berwarna lewat box-shadow inset - gak bentrok sama `border` kartu yang sudah ada
        // (selected/tuntas) & gak ngubah ukuran kartu.
        const garisMendesak=(u:UrgensiDeadline|null,pudar:boolean)=>u?`inset 4px 0 0 ${pudar?u.border:u.warna}`:undefined;
        const bulkTargetRows=visibleRows.filter((r:any)=>!rowNotYetTanpaTimer(r)&&!r.bertanda); // (Rilis B1) bertanda: hanya Selesai di kartunya
        // Isi popup pilih komponen/panel ikut tab status aktif (dulu cuma BUSBAR, fix 2 Sep 2026 -
        // sekarang semua proses): yang UDAH dikumpulkan tetap kelihatan apapun tab-nya, sisanya
        // cuma yang statusnya cocok tab. Konsisten dgn kartu grup (chipSourceRows) yang diklik.
        // (T4) kartu bertanda admin (masih ber-timer) bukan pekerjaan -> tidak bisa dipilih di popup (hanya Selesai di kartunya).
        // Flag mati / tanpa tanda -> r.bertanda tidak pernah ada -> sama persis.
        const tampilDiPopup=(r:any)=>!r.bertanda&&(statusFilter==="ALL"
          ||(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode)
          ||r.pipelineStatus===statusFilter);
      const isWiringProses=["WIRING CONTROL","WIRING POWER"].includes(proses);
      // Proses yang operatornya dipilih per-kartu individual (bukan bulk satu grup sekaligus) -
      // WIRING udah dari revisi sebelumnya, RAKIT/PASANG KOMPONEN nyusul sekarang. Dipisah dari
      // isWiringProses karena itu masih dipakai buat hal lain yang genuinely wiring-only
      // (badge bobot/jumlah orang, gating PCT_STEPS desktop) yang gak boleh ikut kena.
      const operatorPerKartu=isWiringProses||proses==="RAKIT"||proses==="PASANG KOMPONEN";
      // Pasang Komponen khusus Assembling Luar pakai mode persentase-check (25/50/75/100),
      // bukan input qty - scoped ke sub_bagian ini aja, gak ganggu proses lain atau
      // sub-bagian lain kalau nanti PASANG KOMPONEN di-assign ke tempat lain juga.
      const cardMode=(proses==="PASANG KOMPONEN"&&user.sub_bagian==="Assembling Luar")?'pct':(PROSES_CARD_MODE[proses]||'qty');

        // LEVEL 1 (KOREKSI URUTAN NAVIGASI, 2 Sep 2026): sebelum tahap dipilih, tampilkan HANYA
        // grid 4 proses BUSBAR - gak ada filter/status/catatan/dll, murni pilihan tahap. Begitu
        // dipilih (setSelectedBusbarTahap), baru layar penuh (filter, grid tipe komponen, dst -
        // Level 2) dirender di bawah, di-scope ke tahap ini lewat override rows di atas.
        if(proses==="BUSBAR"&&!selectedBusbarTahap)return(
          <Card key={proses} style={{marginBottom:20,padding:16}}>
            <div style={{fontWeight:800,fontSize:14,color:"#1e293b",marginBottom:2}}>BUSBAR</div>
            <div style={{fontSize:11,color:WARNA.redup,marginBottom:14}}>Pilih proses yang mau dikerjakan</div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(2,1fr)",gap:10}}>
              {BUSBAR_URUTAN_TAHAP_LENGKAP.map((t:string)=>(
                <button key={t} onClick={()=>setSelectedBusbarTahap(t)}
                  style={{background:"#fff",borderRadius:14,padding:"16px 10px",
                    border:"1.5px solid #e2e8f0",boxShadow:"0 2px 8px #0000000a",
                    display:"flex",flexDirection:"column",alignItems:"center",gap:8,
                    cursor:"pointer",fontFamily:"inherit"}}>
                  <div style={{width:44,height:44,borderRadius:12,background:"#16a34a",
                    display:"flex",alignItems:"center",justifyContent:"center"}}>
                    <i className={`ti ti-${BUSBAR_TAHAP_ICON[t]}`} style={{fontSize:21,color:"#fff"}}/>
                  </div>
                  <span style={{fontSize:13,fontWeight:700,color:"#1e293b"}}>{BUSBAR_TAHAP_LABEL[t]}</span>
                </button>
              ))}
            </div>
          </Card>
        );

        return(
          <Card key={proses} style={{marginBottom:20,padding:0,overflow:"hidden"}}>
            <div style={{background:pc,padding:"10px 16px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{fontWeight:800,fontSize:14,color:"#fff"}}>{proses==="BUSBAR"?`BUSBAR · ${BUSBAR_TAHAP_LABEL[selectedBusbarTahap!]}`:proses}</div>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <span style={{fontSize:12,color:"#ffffff99"}}>Shift {shift}</span>
                <span style={{background:"#ffffff22",color:"#fff",borderRadius:20,padding:"2px 10px",fontSize:11,fontWeight:700}}>
                  {visibleRows.filter((r)=>!r.bertanda&&isDone(r)).length}/{visibleRows.filter((r)=>!r.bertanda).length} selesai{/* (B1.2 K-3) kartu bertanda bukan pekerjaan */}
                </span>
              </div>
            </div>
            {proses==="BUSBAR"&&(
              <div style={{padding:"8px 16px",background:"#f8fafc",borderBottom:"1px solid #f1f5f9"}}>
                <button onClick={()=>setSelectedBusbarTahap(null)}
                  style={{fontSize:11,color:"#64748b",fontWeight:700,background:"#fff",border:"1px solid #e2e8f0",borderRadius:8,padding:"5px 10px",cursor:"pointer"}}>
                  ← Kembali ke Pilih Proses
                </button>
              </div>
            )}
            <div style={{display:"flex",gap:5,flexWrap:"wrap" as const,padding:"8px 16px",background:"#f8fafc",borderBottom:"1px solid #f1f5f9"}}>
              {(["ALL","NOT YET","TO DO","IN PROGRESS","DONE"] as const).map(s=>{
                // BUG FIX (6 Agu 2026): dulu hitung dari visibleRowsPraStatus (dibatasin ke
                // komponen yang UDAH DI-COLLECT operator) - sebelum collect apapun, itu selalu
                // kosong, jadi semua tab kelihatan (0) walau datanya sendiri (pipelineStatus per
                // row) sebenernya udah bener dihitung dari awal fetch. Hitungan tab harus nyerminin
                // SEMUA komponen relevan di proses ini (rows, gak dibatasin status collect) -
                // rendering kartu tetap lewat visibleRows/visibleRowsPraStatus seperti biasa,
                // cuma angka di tab ini yang perlu lihat gambaran penuh.
                const cnt=s==="ALL"?rows.filter((r)=>!r.bertanda).length:rows.filter((r)=>!r.bertanda&&r.pipelineStatus===s).length; // (B1.2 K-3)
                const sc=s==="ALL"?"#475569":STATUS_PIPELINE_STYLE[s].color;
                const isSel=statusFilter===s;
                return(
                  <button key={s} onClick={()=>setStatusFilter(isSel?"ALL":s)}
                    style={{padding:"4px 11px",borderRadius:20,border:`1.5px solid ${isSel?sc:"#e2e8f0"}`,background:isSel?sc+"18":"#fff",color:isSel?sc:"#64748b",cursor:"pointer",fontSize:10.5,fontWeight:700}}>
                    {s==="ALL"?"Semua":STATUS_PIPELINE_LABEL[s]} ({cnt})
                  </button>
                );
              })}
            </div>
            {(isDrilldownProses||viewMode==='mobile'||PROSES_KUMPUL_DULU_DESKTOP.includes(proses))&&(
              proses==="BUSBAR"?(
              // BALIK URUTAN GRID (2 Sep 2026): BUSBAR sekarang grid PROYEK/PANEL dulu (bukan
              // tipe komponen) - klik kartu panel baru munculin daftar komponennya (Outgoing/
              // Netral/Ground/dst) di tahap yang aktif, lewat modal komponenPopup yang SAMA persis
              // dipakai proses lain (POTONG/RENDAM/dst) buat alur panel-dulu - gak bikin modal baru.
              <div style={{display:"grid",gridTemplateColumns:"repeat(2,1fr)",gap:10,padding:"10px 16px",background:"#f8fafc",borderBottom:"1px solid #f1f5f9"}}>
                {(()=>{
                  const seenPanel=new Set();
                  const panelGroupList:any[]=[];
                  chipSourceRows.forEach((r:any)=>{
                    if(!seenPanel.has(r.panelId)){
                      seenPanel.add(r.panelId);
                      panelGroupList.push({panelId:r.panelId,panel:r.panel,proyek:r.task.proyek});
                    }
                  });
                  if(panelGroupList.length===0&&statusFilter!=="ALL"){
                    return(
                      <div style={{fontSize:11,color:WARNA.redup,padding:"4px 0"}}>
                        Gak ada panel dengan status "{STATUS_PIPELINE_LABEL[statusFilter as ProsesStatus]}" di proses ini.
                      </div>
                    );
                  }
                  return panelGroupList.map((pg:any)=>{
                    const groupRows=chipSourceRows.filter((r:any)=>r.panelId===pg.panelId);
                    // Status kartu diagregat dari r.pipelineStatus - UDAH di-scope ke tahap terpilih
                    // (lihat override rows di atas), sama persis logic yang dipakai kartu jenis
                    // komponen sebelumnya, cuma sekarang diagregat per PANEL.
                    const statuses=groupRows.map((r:any)=>r.pipelineStatus as ProsesStatus);
                    const groupStatus:ProsesStatus=
                      statuses.length>0&&statuses.every(s=>s==="DONE")?"DONE"
                      :statuses.some(s=>s==="IN PROGRESS")?"IN PROGRESS"
                      :statuses.length>0&&statuses.every(s=>s==="NOT YET")?"NOT YET"
                      :"TO DO";
                    const locked=groupStatus==="NOT YET";
                    const stStyle=STATUS_PIPELINE_STYLE[groupStatus];
                    const panelKey=`${proses}_${pg.panelId}`;
                    return(
                      <button key={pg.panelId} disabled={locked}
                        onClick={()=>{setKomponenPopup({proses,panelId:pg.panelId});setTempSelectedKomponen(selectedKomponen[panelKey]||[]);}}
                        style={{background:"#fff",borderRadius:14,padding:"14px 8px",
                          border:"1.5px solid #e2e8f0",boxShadow:"0 2px 8px #0000000a",
                          display:"flex",flexDirection:"column",alignItems:"center",gap:6,
                          cursor:locked?"not-allowed":"pointer",fontFamily:"inherit",
                          opacity:locked?0.55:1}}>
                        <div style={{width:36,height:36,borderRadius:10,background:"#16a34a",
                          display:"flex",alignItems:"center",justifyContent:"center"}}>
                          <i className="ti ti-server" style={{fontSize:16,color:"#fff"}}/>
                        </div>
                        <span style={{fontSize:11,fontWeight:700,color:"#1e293b",textAlign:"center"}}>{pg.panel.nama}</span>
                        <span style={{fontSize:9,color:WARNA.redup,textAlign:"center"}}>{pg.proyek}</span>
                        <span style={{background:stStyle.bg,color:stStyle.color,border:`1px solid ${stStyle.border}`,
                          borderRadius:20,padding:"2px 9px",fontSize:9,fontWeight:700}}>
                          {STATUS_PIPELINE_LABEL[groupStatus]}
                        </span>
                      </button>
                    );
                  });
                })()}
              </div>
              ):viewMode==='mobile'&&PROSES_PILIH_PER_KOMPONEN.includes(proses)?(
              <div style={{display:"flex",flexWrap:"wrap",gap:8,padding:"10px 16px",background:"#f8fafc",borderBottom:"1px solid #f1f5f9"}}>
                {(()=>{
                  const seenNama=new Set();
                  const jenisList:any[]=[];
                  chipSourceRows.forEach((r:any)=>{
                    const nama=r.item?.nama||r.kode;
                    if(!seenNama.has(nama)){
                      seenNama.add(nama);
                      jenisList.push({namaKomponen:nama});
                    }
                  });
                  if(jenisList.length===0&&statusFilter!=="ALL"){
                    return(
                      <div style={{fontSize:11,color:WARNA.redup,padding:"4px 0"}}>
                        Gak ada komponen dengan status "{STATUS_PIPELINE_LABEL[statusFilter as ProsesStatus]}" di proses ini.
                      </div>
                    );
                  }
                  // Siapkan per kartu (baris grup + tuntas + urgensi) lalu urutkan: kartu mendesak yang
                  // masih bisa dikerjakan naik ke atas (Target terdekat duluan), sisanya urutan asli.
                  const kartuJenis=jenisList.map((jg:any)=>{
                    const groupRows=chipSourceRows.filter((r:any)=>(r.item?.nama||r.kode)===jg.namaKomponen);
                    // Sama kayak panelSudahTuntas versi lama, cuma sekarang di-agregat per jenis komponen.
                    const groupAllRows=groupRows.filter((r:any)=>r.qtyKomp>0);
                    const groupSudahTuntas=groupAllRows.length>0&&groupAllRows.every((r:any)=>r.pct===100&&r.sudahDisimpan100);
                    return{jg,groupRows,groupSudahTuntas,...infoUrgensiKartu(groupRows,groupSudahTuntas)};
                  });
                  return urutkanKartuMendesak(kartuJenis,(k:any)=>k).map(({jg,groupRows,groupSudahTuntas,urgensi,bisaNaik}:any)=>{
                    const panelCount=new Set(groupRows.map((r:any)=>r.panelId)).size;
                    const selRows=groupRows.filter((r:any)=>(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode));
                    const selCount=selRows.length;
                    const belumDikerjakanCount=selRows.filter((r:any)=>(r.pct||0)===0).length;
                    const dikerjakanRows=selRows.filter((r:any)=>(r.pct||0)>0&&(r.pct||0)<100);
                    const dikerjakanCount=dikerjakanRows.length;
                    const dikerjakanPcs=dikerjakanRows.reduce((s:number,r:any)=>s+(r.qtyProses||0),0);
                    const selesaiCount=selRows.filter((r:any)=>(r.pct||0)>=100).length;
                    return(
                      <button key={jg.namaKomponen} disabled={groupSudahTuntas}
                        onClick={()=>{
                          setKomponenPopupJenis({proses,namaKomponen:jg.namaKomponen});
                          // Centang awal = SEMUA yang udah dikumpulkan dgn nama ini (bukan cuma yang lolos
                          // tab aktif / selRows) - popup selalu nampilin yang udah dikumpulkan, kalau gak
                          // ikut dicentang di sini, Konfirmasi ngeluarin mereka diam-diam (!isSel&&already).
                          setTempSelectedPanelJenis(rows.filter((r:any)=>(r.item?.nama||r.kode)===jg.namaKomponen&&(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode)).map((r:any)=>r.panelId));
                        }}
                        style={{display:"flex",flexDirection:"column",alignItems:"flex-start",gap:2,
                          padding:"6px 12px",borderRadius:8,border:groupSudahTuntas?"1px solid #e2e8f0":selCount>0?`1.5px solid ${WARNA.aksen}`:"1px solid #e2e8f0",
                          background:groupSudahTuntas?"#f8fafc":selCount>0?WARNA.aksen+"18":"#fff",
                          cursor:groupSudahTuntas?"not-allowed":"pointer",textAlign:"left",opacity:groupSudahTuntas?0.5:1,
                          boxShadow:garisMendesak(urgensi,!bisaNaik)}}>
                        {urgensi?(
                          <span style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:6,width:"100%"}}>
                            <span style={{fontSize:9,color:WARNA.redup}}>{panelCount} panel</span>
                            {badgeMendesak(urgensi,!bisaNaik)}
                          </span>
                        ):(
                          <span style={{fontSize:9,color:WARNA.redup}}>{panelCount} panel</span>
                        )}
                        <span style={{fontSize:12,fontWeight:700,color:"#1e293b"}}>{jg.namaKomponen}</span>
                        {groupSudahTuntas?(
                          <span style={{fontSize:9,color:"#16a34a",fontWeight:600}}>✅ Selesai semua</span>
                        ):selCount>0?(
                          <span style={{fontSize:9,color:WARNA.aksenTeks,fontWeight:600,display:"flex",gap:6,flexWrap:"wrap" as const}}>
                            {belumDikerjakanCount>0&&<span>{belumDikerjakanCount} belum</span>}
                            {dikerjakanCount>0&&<span>{dikerjakanCount} dikerjakan{dikerjakanPcs>0?` (${dikerjakanPcs}pcs)`:""}</span>}
                            {selesaiCount>0&&<span style={{color:"#16a34a"}}>{selesaiCount} selesai</span>}
                          </span>
                        ):(
                          <span style={{fontSize:9,color:WARNA.redup,fontWeight:600}}>+ Pilih Panel</span>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
              ):(
              <div style={{display:"flex",flexWrap:"wrap",gap:8,padding:"10px 16px",background:"#f8fafc",borderBottom:"1px solid #f1f5f9"}}>
                {(()=>{
                  const seenPanel=new Set();
                  const panelList:any[]=[];
                  chipSourceRows.forEach((r:any)=>{
                    if(!seenPanel.has(r.panelId)){
                      seenPanel.add(r.panelId);
                      panelList.push({panelId:r.panelId,panel:r.panel,proyek:r.task.proyek});
                    }
                  });
                  if(panelList.length===0&&statusFilter!=="ALL"){
                    return(
                      <div style={{fontSize:11,color:WARNA.redup,padding:"4px 0"}}>
                        Gak ada komponen dengan status "{STATUS_PIPELINE_LABEL[statusFilter as ProsesStatus]}" di proses ini.
                      </div>
                    );
                  }
                  // Siapkan per kartu (tuntas + urgensi) lalu urutkan - pola SAMA grid komponen di atas.
                  const kartuPanel=panelList.map((pg:any)=>{
                    // Panel di-disable kalau SEMUA komponen relevannya (qtyKomp>0) di proses ini
                    // udah 100% DAN sudah disimpan - gak ada kerjaan tersisa. Berlaku semua
                    // proses yang make popup ini (dulu cuma POTONG/BENDING/STEL, proses lain
                    // yang lewat sini - RAKIT/PASANG KOMPONEN/WIRING CONTROL/WIRING POWER/BUSBAR -
                    // gak pernah dapet efek ini).
                    const panelAllRows=chipSourceRows.filter((r:any)=>r.panelId===pg.panelId&&r.qtyKomp>0);
                    const panelSudahTuntas=panelAllRows.length>0&&panelAllRows.every((r:any)=>r.pct===100&&r.sudahDisimpan100);
                    const groupRowsPanel=chipSourceRows.filter((r:any)=>r.panelId===pg.panelId);
                    return{pg,panelSudahTuntas,...infoUrgensiKartu(groupRowsPanel,panelSudahTuntas)};
                  });
                  return urutkanKartuMendesak(kartuPanel,(k:any)=>k).map(({pg,panelSudahTuntas,urgensi,bisaNaik}:any)=>{
                    const panelKey=`${proses}_${pg.panelId}`;
                    const selKodeList=selectedKomponen[panelKey]||[];
                    const selCount=selKodeList.length;
                    const selRows=chipSourceRows.filter((r:any)=>r.panelId===pg.panelId&&selKodeList.includes(r.kode));
                    const belumDikerjakanCount=selRows.filter((r:any)=>(r.pct||0)===0).length;
                    const dikerjakanRows=selRows.filter((r:any)=>(r.pct||0)>0&&(r.pct||0)<100);
                    const dikerjakanCount=dikerjakanRows.length;
                    const dikerjakanPcs=dikerjakanRows.reduce((s:number,r:any)=>s+(r.qtyProses||0),0);
                    const selesaiCount=selRows.filter((r:any)=>(r.pct||0)>=100).length;
                    return(
                      <button key={pg.panelId} disabled={panelSudahTuntas}
                        onClick={()=>{setKomponenPopup({proses,panelId:pg.panelId});setTempSelectedKomponen(selectedKomponen[panelKey]||[]);}}
                        style={{display:"flex",flexDirection:"column",alignItems:"flex-start",gap:2,
                          padding:"6px 12px",borderRadius:8,border:panelSudahTuntas?"1px solid #e2e8f0":selCount>0?`1.5px solid ${WARNA.aksen}`:"1px solid #e2e8f0",
                          background:panelSudahTuntas?"#f8fafc":selCount>0?WARNA.aksen+"18":"#fff",
                          cursor:panelSudahTuntas?"not-allowed":"pointer",textAlign:"left",opacity:panelSudahTuntas?0.5:1,
                          boxShadow:garisMendesak(urgensi,!bisaNaik)}}>
                        {urgensi?(
                          <span style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:6,width:"100%"}}>
                            <span style={{fontSize:9,color:WARNA.redup}}>{pg.proyek}</span>
                            {badgeMendesak(urgensi,!bisaNaik)}
                          </span>
                        ):(
                          <span style={{fontSize:9,color:WARNA.redup}}>{pg.proyek}</span>
                        )}
                        <span style={{fontSize:12,fontWeight:700,color:"#1e293b"}}>{pg.panel.nama}</span>
                        {panelSudahTuntas?(
                          <span style={{fontSize:9,color:"#16a34a",fontWeight:600}}>✅ Selesai semua</span>
                        ):selCount>0?(
                          <span style={{fontSize:9,color:WARNA.aksenTeks,fontWeight:600,display:"flex",gap:6,flexWrap:"wrap" as const}}>
                            {belumDikerjakanCount>0&&<span>{belumDikerjakanCount} belum</span>}
                            {dikerjakanCount>0&&<span>{dikerjakanCount} dikerjakan{dikerjakanPcs>0?` (${dikerjakanPcs}pcs)`:""}</span>}
                            {selesaiCount>0&&<span style={{color:"#16a34a"}}>{selesaiCount} selesai</span>}
                          </span>
                        ):(
                          <span style={{fontSize:9,color:WARNA.redup,fontWeight:600}}>+ Pilih Komponen</span>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
              )
            )}
            {komponenPopup&&komponenPopup.proses===proses&&(()=>{
              // BUG FIX (2 Sep 2026) - modal ini dulu SELALU nampilin SEMUA komponen panel, gak
              // peduli tab status (Not Yet/To Do/In Progress/Done) yang lagi aktif pas kartu
              // panelnya diklik - operator ngira filter "gak ngefek" padahal filternya emang cuma
              // nentuin kartu PANEL mana yang muncul di grid, isi modalnya sendiri gak ikut ke-
              // filter. Dulu scoped ke BUSBAR aja - 25 Sep 2026 diperluas ke semua proses lewat
              // tampilDiPopup (komponen UDAH dikumpulkan tetap kelihatan apapun tab-nya, konsisten
              // sama visibleRows di Level 3). Komponen terkunci (isRowLocked) tampil badge Not Yet
              // & gak bisa dicentang.
              const panelRows=rows.filter((r:any)=>r.panelId===komponenPopup.panelId&&tampilDiPopup(r));
              const panelInfo=panelRows[0];
              return(
                <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:9999,padding:16}}
                  onClick={()=>setKomponenPopup(null)}>
                  <div onClick={(e:any)=>e.stopPropagation()} style={{background:"#fff",borderRadius:12,border:"1.5px solid #e2e8f0",width:"100%",maxWidth:400,maxHeight:"80vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
                    <div style={{padding:"14px 16px",borderBottom:"1.5px solid #e2e8f0",display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10}}>
                      <div style={{minWidth:0}}>
                        <div style={{fontSize:12,fontWeight:600,color:"#64748b"}}>{panelInfo?.task.proyek}</div>
                        <div style={{fontSize:17,fontWeight:800,color:"#1e293b",marginTop:1}}>{panelInfo?.panel.nama}</div>
                        <div style={{fontSize:11,color:WARNA.redup,marginTop:4}}>Pilih komponen yang mau dikerjakan</div>
                      </div>
                      <button onClick={()=>setKomponenPopup(null)}
                        style={{flexShrink:0,width:28,height:28,borderRadius:99,border:"none",background:"#f1f5f9",color:"#64748b",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,fontWeight:700}}>×</button>
                    </div>
                    <div style={{overflowY:"auto",padding:"8px 16px",flex:1}}>
                      {panelRows.map((r:any)=>{
                        const checked=tempSelectedKomponen.includes(r.kode);
                        const panelKeyPopup=`${proses}_${komponenPopup.panelId}`;
                        const alreadyConfirmed=(selectedKomponen[panelKeyPopup]||[]).includes(r.kode);
                        const sudahSelesai=(r.qtyKomp>0||r.isBusbar)&&r.pct===100&&r.sudahDisimpan100;
                        const locked=isRowLocked(r);
                        // Terkunci & belum dikumpulkan -> gak bisa dicentang. Terkunci tapi TERLANJUR
                        // dikumpulkan (sebelum fix ini) -> BOLEH dicentang-lepas: kartunya di area kerja
                        // pointerEvents:none, ini satu-satunya jalan ngeluarin (CLAUDE.md G.3).
                        const isDisabled=(alreadyConfirmed&&!locked)||sudahSelesai||(locked&&!alreadyConfirmed);
                        return(
                          <label key={r.kode} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 4px",borderBottom:"1px solid #f8fafc",
                            cursor:isDisabled?"not-allowed":"pointer",opacity:isDisabled?0.55:1}}>
                            <input type="checkbox" checked={checked} disabled={isDisabled}
                              onChange={()=>{
                                if(isDisabled)return;
                                setTempSelectedKomponen((prev:string[])=>checked?prev.filter(k=>k!==r.kode):[...prev,r.kode]);
                              }}
                              style={{width:16,height:16}}/>
                            <div style={{display:"flex",flexDirection:"column",gap:2,flex:1}}>
                              <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                                <span style={{fontSize:13,fontWeight:600,color:"#374151"}}>{renderNamaKomponen(r.item.nama)}</span>
                                {locked?<BadgeNotYetPopup terkumpul={alreadyConfirmed} alasan={r.alasanStatus}/>:isDisabled&&(()=>{
                                  const pct=r.pct||0;
                                  const statusBadgeLabel=pct>=100?"Selesai":pct>0?`Dikerjakan${r.qtyProses?` ${r.qtyProses}pcs`:""}`:"Belum";
                                  const statusBadgeKey=pct>=100?"selesai":pct>0?"proses":"belum";
                                  const statusBadgeColor=STATUS_TUGAS_NP[statusBadgeKey].color;
                                  const statusBadgeBg=STATUS_TUGAS_NP[statusBadgeKey].bg;
                                  return(
                                    <span style={{fontSize:9,fontWeight:700,background:statusBadgeBg,color:statusBadgeColor,borderRadius:6,padding:"1px 6px"}}>
                                      {statusBadgeLabel}
                                    </span>
                                  );
                                })()}
                              </div>
                              <span style={{fontSize:10,color:WARNA.redup,fontFamily:"'DM Mono',monospace"}}>{r.kode}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                    <div style={{display:"flex",gap:8,padding:"12px 16px",borderTop:"1px solid #f1f5f9"}}>
                      <button onClick={()=>{
                          // DITAMBAH ke centang yang ada (bukan diganti) - Konfirmasi di bawah nyimpen
                          // tempSelectedKomponen apa adanya, jadi dulu yang udah dikumpulkan ikut keluar.
                          const eligible=panelRows.filter((r:any)=>{
                            const alreadyConfirmed=(selectedKomponen[`${proses}_${komponenPopup.panelId}`]||[]).includes(r.kode);
                            const sudahSelesai=(r.qtyKomp>0||r.isBusbar)&&r.pct===100&&r.sudahDisimpan100;
                            return !alreadyConfirmed&&!sudahSelesai&&!isRowLocked(r);
                          }).map((r:any)=>r.kode);
                          setTempSelectedKomponen((prev:string[])=>[...new Set([...prev,...eligible])]);
                        }}
                        style={{fontSize:11,color:WARNA.aksenTeks,background:"none",border:"none",cursor:"pointer",fontWeight:600}}>Pilih Semua</button>
                      <button onClick={()=>setTempSelectedKomponen([])}
                        style={{fontSize:11,color:"#dc2626",background:"none",border:"none",cursor:"pointer",fontWeight:600}}>Kosongkan</button>
                      <div style={{flex:1}}/>
                      <button onClick={()=>setKomponenPopup(null)}
                        style={{padding:"8px 14px",borderRadius:8,border:"1px solid #e2e8f0",background:"#fff",fontSize:12,fontWeight:600,color:"#64748b",cursor:"pointer"}}>Batal</button>
                      <button onClick={()=>{
                          const panelKeyKonfirmasi=`${proses}_${komponenPopup.panelId}`;
                          const prevSelected=selectedKomponen[panelKeyKonfirmasi]||[];
                          const newlyAdded=tempSelectedKomponen.filter(k=>!prevSelected.includes(k));
                          const targetKode=newlyAdded[0]||tempSelectedKomponen[0];
                          const targetRow=panelRows.find((r:any)=>r.kode===targetKode);
                          setSelectedKomponen((prev:any)=>({...prev,[panelKeyKonfirmasi]:tempSelectedKomponen}));
                          setKomponenPopup(null);
                          // Reset filter status ke "ALL" DIHAPUS (7 Sep 2026) - dulu dibutuhkan karena
                          // komponen yang baru dicollect bisa "ilang" dari layar kalau filter masih aktif,
                          // tapi itu sudah gak relevan lagi sejak SCOPE FIX 6 Agu 2026 (visibleRows/area
                          // kartu yang udah di-collect memang udah independen dari statusFilter - lihat
                          // komentar di definisi visibleRows). Operator sekarang tetap di filter yang
                          // sama (mis. "To Do") biar gak perlu klik filter ulang tiap habis pilih komponen.
                          if(targetRow)scrollDanHighlightGroup(proses,targetRow.item?.nama||targetRow.kode);
                        }}
                        style={{padding:"8px 14px",borderRadius:8,border:"none",background:WARNA.aksen,fontSize:12,fontWeight:700,color:"#fff",cursor:"pointer"}}>
                        Konfirmasi ({tempSelectedKomponen.length})
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
            {komponenPopupJenis&&komponenPopupJenis.proses===proses&&(()=>{
              // Ikut tab status aktif + yang udah dikumpulkan tetap tampil (tampilDiPopup, 25 Sep 2026 -
              // dulu `rows` penuh: kartu "Groundplate" di tab To Do mewakili 4 panel To Do tapi popup-nya
              // nampilin 13 panel termasuk Not Yet PP-ELECTRONIC yang bisa dicentang tanpa peringatan).
              // Status pilih per baris (dipakai render checkbox & urutan mendesak di bawah).
              const statusBarisPopup=(r:any)=>{
                const alreadyConfirmed=(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode);
                const sudahSelesai=(r.qtyKomp>0||r.isBusbar)&&r.pct===100&&r.sudahDisimpan100;
                const locked=isRowLocked(r);
                // Sama aturan popup per-panel di atas - terkunci & terlanjur dikumpulkan boleh dilepas.
                const isDisabled=(alreadyConfirmed&&!locked)||sudahSelesai||(locked&&!alreadyConfirmed);
                return{alreadyConfirmed,sudahSelesai,locked,isDisabled};
              };
              // Tanda mendesak per panel (29 Sep 2026) - helper SAMA dgn kartu (lib/urgensiDeadline).
              // Panel mendesak yang bisa dipilih naik ke atas (Target terdekat duluan); yang terkunci/
              // selesai/sudah dikumpulkan badge-nya pudar & tetap di posisi asli. Urutan cuma dari
              // Target + status panel (bukan centang), jadi baris gak lompat pas checkbox diklik.
              const groupRows=urutkanKartuMendesak(
                rows.filter((r:any)=>(r.item?.nama||r.kode)===komponenPopupJenis.namaKomponen&&tampilDiPopup(r)),
                (r:any)=>({urgensi:getUrgencyBadge(woTargetMap[r.task.wo_id||r.task.woId]),bisaNaik:!statusBarisPopup(r).isDisabled}));
              return(
                <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:9999,padding:16}}
                  onClick={()=>setKomponenPopupJenis(null)}>
                  <div onClick={(e:any)=>e.stopPropagation()} style={{background:"#fff",borderRadius:12,border:"1.5px solid #e2e8f0",width:"100%",maxWidth:400,maxHeight:"80vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
                    <div style={{padding:"14px 16px",borderBottom:"1.5px solid #e2e8f0",display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10}}>
                      <div style={{minWidth:0}}>
                        <div style={{fontSize:17,fontWeight:800,color:"#1e293b"}}>{komponenPopupJenis.namaKomponen}</div>
                        <div style={{fontSize:11,color:WARNA.redup,marginTop:4}}>Pilih panel yang mau dikerjakan</div>
                      </div>
                      <button onClick={()=>setKomponenPopupJenis(null)}
                        style={{flexShrink:0,width:28,height:28,borderRadius:99,border:"none",background:"#f1f5f9",color:"#64748b",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,fontWeight:700}}>×</button>
                    </div>
                    <div style={{overflowY:"auto",padding:"8px 16px",flex:1}}>
                      {groupRows.map((r:any)=>{
                        const checked=tempSelectedPanelJenis.includes(r.panelId);
                        const{alreadyConfirmed,locked,isDisabled}=statusBarisPopup(r);
                        const urgensiPanel=getUrgencyBadge(woTargetMap[r.task.wo_id||r.task.woId]);
                        return(
                          <label key={r.panelId} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 4px",borderBottom:"1px solid #f8fafc",
                            cursor:isDisabled?"not-allowed":"pointer",opacity:isDisabled?0.55:1}}>
                            <input type="checkbox" checked={checked} disabled={isDisabled}
                              onChange={()=>{
                                if(isDisabled)return;
                                setTempSelectedPanelJenis((prev:number[])=>checked?prev.filter(id=>id!==r.panelId):[...prev,r.panelId]);
                              }}
                              style={{width:16,height:16}}/>
                            <div style={{display:"flex",flexDirection:"column",gap:2,flex:1}}>
                              <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                                <span style={{fontSize:13,fontWeight:600,color:"#374151"}}>{r.panel.nama}</span>
                                {locked?<BadgeNotYetPopup terkumpul={alreadyConfirmed} alasan={r.alasanStatus}/>:isDisabled&&(()=>{
                                  const pct=r.pct||0;
                                  const statusBadgeLabel=pct>=100?"Selesai":pct>0?`Dikerjakan${r.qtyProses?` ${r.qtyProses}pcs`:""}`:"Belum";
                                  const statusBadgeKey=pct>=100?"selesai":pct>0?"proses":"belum";
                                  const statusBadgeColor=STATUS_TUGAS_NP[statusBadgeKey].color;
                                  const statusBadgeBg=STATUS_TUGAS_NP[statusBadgeKey].bg;
                                  return(
                                    <span style={{fontSize:9,fontWeight:700,background:statusBadgeBg,color:statusBadgeColor,borderRadius:6,padding:"1px 6px"}}>
                                      {statusBadgeLabel}
                                    </span>
                                  );
                                })()}
                              </div>
                              <span style={{fontSize:10,color:WARNA.redup}}>{r.task.proyek}</span>
                            </div>
                            {urgensiPanel&&badgeMendesak(urgensiPanel,isDisabled)}
                          </label>
                        );
                      })}
                    </div>
                    <div style={{display:"flex",gap:8,padding:"12px 16px",borderTop:"1px solid #f1f5f9"}}>
                      <button onClick={()=>{
                          // DITAMBAH ke centang yang ada (bukan diganti) - dulu nimpa, yang udah dikumpulkan
                          // ke-uncheck & ikut keluar pas Konfirmasi. Yang terkunci gak ikut dicentang.
                          const eligible=groupRows.filter((r:any)=>{
                            const alreadyConfirmed=(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode);
                            const sudahSelesai=(r.qtyKomp>0||r.isBusbar)&&r.pct===100&&r.sudahDisimpan100;
                            return !alreadyConfirmed&&!sudahSelesai&&!isRowLocked(r);
                          }).map((r:any)=>r.panelId);
                          setTempSelectedPanelJenis((prev:number[])=>[...new Set([...prev,...eligible])]);
                        }}
                        style={{fontSize:11,color:WARNA.aksenTeks,background:"none",border:"none",cursor:"pointer",fontWeight:600}}>Pilih Semua</button>
                      <button onClick={()=>setTempSelectedPanelJenis([])}
                        style={{fontSize:11,color:"#dc2626",background:"none",border:"none",cursor:"pointer",fontWeight:600}}>Kosongkan</button>
                      <div style={{flex:1}}/>
                      <button onClick={()=>setKomponenPopupJenis(null)}
                        style={{padding:"8px 14px",borderRadius:8,border:"1px solid #e2e8f0",background:"#fff",fontSize:12,fontWeight:600,color:"#64748b",cursor:"pointer"}}>Batal</button>
                      <button onClick={()=>{
                          if(proses==="POTONG"||proses==="RENDAM"||proses==="PAINTING"){
                            // Snapshot progress SEBELUM collect - badge "Lanjutan X%" pakai angka
                            // beku ini, bukan pct yang ikut berubah pas qty diketik ulang.
                            setCarryOverPct((prevCo:any)=>{
                              const nextCo={...prevCo};
                              groupRows.forEach((r:any)=>{
                                const key=`${proses}_${r.panelId}_${r.kode}`;
                                const wasSelected=(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode);
                                const isSel=tempSelectedPanelJenis.includes(r.panelId);
                                if(isSel&&!wasSelected&&r.pct>0)nextCo[key]=r.pct;
                              });
                              return nextCo;
                            });
                          }
                          setSelectedKomponen((prev:any)=>{
                            const next={...prev};
                            groupRows.forEach((r:any)=>{
                              const key=`${proses}_${r.panelId}`;
                              const existing=next[key]||[];
                              const isSel=tempSelectedPanelJenis.includes(r.panelId);
                              const already=existing.includes(r.kode);
                              if(isSel&&!already)next[key]=[...existing,r.kode];
                              else if(!isSel&&already)next[key]=existing.filter((k:string)=>k!==r.kode);
                            });
                            return next;
                          });
                          setKomponenPopupJenis(null);
                          // Reset filter status DIHAPUS (7 Sep 2026) - lihat komentar sama di tombol
                          // Konfirmasi popup per-panel di atas.
                          scrollDanHighlightGroup(proses,komponenPopupJenis.namaKomponen);
                        }}
                        style={{padding:"8px 14px",borderRadius:8,border:"none",background:WARNA.aksen,fontSize:12,fontWeight:700,color:"#fff",cursor:"pointer"}}>
                        Konfirmasi ({tempSelectedPanelJenis.length})
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
            {viewMode==='desktop'&&PROSES_KUMPUL_DULU_DESKTOP.includes(proses)&&bulkTargetRows.length>0&&(
              <div style={{padding:"10px 16px",background:"#f8fafc",borderBottom:"1px solid #f1f5f9"}}>
                {proses==="POTONG"?(
                  <button onClick={()=>startUntukUserSendiri(proses,bulkTargetRows)}
                    style={{padding:"8px 16px",borderRadius:8,border:"none",background:"#16a34a",color:"#fff",fontWeight:700,fontSize:12,cursor:"pointer"}}>
                    ▶ Mulai ({bulkTargetRows.length} komponen)
                  </button>
                ):(
                  <button onClick={()=>{setBulkAssignProses(proses);setTempBulkPekerjaIds([]);}}
                    style={{padding:"8px 16px",borderRadius:8,border:"none",background:WARNA.aksen,color:"#fff",fontWeight:700,fontSize:12,cursor:"pointer"}}>
                    Pilih Operator & Mulai ({bulkTargetRows.length} komponen)
                  </button>
                )}
                {(()=>{
                  const adaTimerJalan=bulkTargetRows.some((r:any)=>{
                    const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
                    return idsKomp.some((pid:number)=>!!timerAktif[`${r.panelId}_${r.kode}_${proses}_${pid}`]);
                  });
                  if(!adaTimerJalan)return null;
                  return(
                    <button onClick={()=>bulkStopDesktop(proses,bulkTargetRows)}
                      style={{marginLeft:8,padding:"8px 16px",borderRadius:8,border:"none",background:"#dc2626",color:"#fff",fontWeight:700,fontSize:12,cursor:"pointer"}}>
                      ⏹ Selesai Semua
                    </button>
                  );
                })()}
                {proses!=="POTONG"&&bulkAssignProses===proses&&viewMode==='desktop'&&(
                  <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}
                    onClick={()=>setBulkAssignProses(null)}>
                    <div style={{background:"#fff",borderRadius:14,border:"1.5px solid #e2e8f0",padding:20,width:"100%",maxWidth:380,maxHeight:"80vh",overflowY:"auto"}}
                      onClick={(e:any)=>e.stopPropagation()}>
                      <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10,marginBottom:4}}>
                        <div style={{fontWeight:800,fontSize:16,color:"#1e293b"}}>Pilih Operator</div>
                        <button onClick={()=>setBulkAssignProses(null)}
                          style={{flexShrink:0,width:26,height:26,borderRadius:99,border:"none",background:"#f1f5f9",color:"#64748b",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700}}>×</button>
                      </div>
                      <div style={{fontSize:11,color:WARNA.redup,marginBottom:14}}>Operator akan di-assign & timer langsung mulai untuk {bulkTargetRows.length} komponen terkumpul di {proses}.</div>
                      <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:16}}>
                        {pekerjaList.filter((p:any)=>p.divisi===user.divisi).map((p:any)=>{
                          const checked=tempBulkPekerjaIds.includes(p.id);
                          return(
                            <label key={p.id} style={{display:"flex",alignItems:"center",gap:10,border:`1.5px solid ${checked?WARNA.aksen:"#e2e8f0"}`,borderRadius:10,padding:"10px 12px",cursor:"pointer",background:checked?"#eff6ff":"#fff"}}>
                              <input type="checkbox" checked={checked}
                                onChange={()=>setTempBulkPekerjaIds((prev:number[])=>checked?prev.filter((id:number)=>id!==p.id):[...prev,p.id])}/>
                              <span style={{fontSize:13,fontWeight:600,color:"#1e293b"}}>{p.nama}</span>
                            </label>
                          );
                        })}
                      </div>
                      <div style={{display:"flex",gap:8}}>
                        <button onClick={()=>setBulkAssignProses(null)}
                          style={{flex:1,padding:"10px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer"}}>Batal</button>
                        <button disabled={tempBulkPekerjaIds.length===0||bulkStarting}
                          onClick={async()=>{
                            setBulkStarting(true);
                            try{
                              await bulkAssignAndStartDesktop(proses,bulkTargetRows,tempBulkPekerjaIds);
                              setBulkAssignProses(null);
                            }finally{
                              setBulkStarting(false);
                            }
                          }}
                          style={{flex:1,padding:"10px",borderRadius:10,border:"none",
                            background:tempBulkPekerjaIds.length===0||bulkStarting?"#94a3b8":"#16a34a",color:"#fff",fontWeight:700,fontSize:13,
                            cursor:tempBulkPekerjaIds.length===0||bulkStarting?"not-allowed":"pointer"}}>
                          {bulkStarting?"Memproses...":`Mulai (${tempBulkPekerjaIds.length})`}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
            {viewMode==='mobile'?(
              <div style={{display:"flex",flexDirection:"column",gap:10,padding:"4px 2px"}}>
  {(()=>{
    // Khusus POTONG/BENDING/STEL/WIRING CONTROL/WIRING POWER: kartu detail komponen
    // disembunyikan dari daftar HANYA setelah progress 100% DAN "Simpan Progress" sudah
    // diklik (sudahDisimpan100) - bukan cuma begitu progress kebetulan penuh. visibleRows
    // (header counter) & rows (chip panel) tetap gak ikut difilter, cuma tampilan kartu ini aja.
    // (25 Nov 2026, insiden 598 FS.4) kartu yang selesai TETAP tampil selama masih ada timer berjalan (tanpa tahap) utk
    // komponen+proses itu, milik siapa pun - dulu kartu hilang bersama tombol "Selesai" sementara timer terus jalan.
    // Hanya tampilan (visibleRows/rumus tuntas tidak berubah). POTONG (tombol timer di toolbar) & BUSBAR (timer per
    // tahap) tidak diubah.
    type TimerKartu={selesai?:string|null;panel_id:number;kode_komponen:string;proses:string;tahap?:string|null};
    const adaTimerJalanKartu=(r:{panelId:number;kode:string})=>proses!=="POTONG"&&proses!=="BUSBAR"&&(timerHariIni as TimerKartu[]).some(t=>!t.selesai&&t.panel_id===r.panelId&&t.kode_komponen===r.kode&&t.proses===proses&&!t.tahap);
    const cardListRows=["POTONG","BENDING","STEL","FINISHING","WIRING CONTROL","WIRING POWER","RENDAM","PAINTING","RAKIT","PASANG KOMPONEN","BUSBAR"].includes(proses)?visibleRows.filter((r:any)=>r.bertanda||!(isDone(r)&&r.sudahDisimpan100)||adaTimerJalanKartu(r)):visibleRows; // (B1.2 K-4) bertanda (selalu ber-timer di rows) SELALU dipertahankan: tombol Selesai
    const komponenGroups:Record<string,{namaKomponen:string,rows:any[]}> = {};
    cardListRows.forEach((r:any)=>{
      const key=r.item?.nama||r.kode;
      if(!komponenGroups[key])komponenGroups[key]={namaKomponen:r.item?.nama||r.kode,rows:[]};
      komponenGroups[key].rows.push(r);
    });
    const groups=Object.values(komponenGroups);
    if(groups.length===0){
      // Area ini murni collect-state (gak dipengaruhi statusFilter lagi - lihat visibleRows di
      // atas), jadi cuma 2 kemungkinan: udah collect tapi semua udah selesai, atau emang belum
      // collect apa-apa sama sekali.
      const semuaSudahSelesai=visibleRows.some((r)=>!r.bertanda)&&cardListRows.length===0; // (B1.2 K-3)
      return(
        <div style={{textAlign:"center",padding:"24px 10px",color:semuaSudahSelesai?"#16a34a":"#94a3b8",fontSize:12}}>
          {semuaSudahSelesai?"✅ Semua komponen di proses ini sudah selesai.":(
            <>Belum ada komponen dikumpulkan.<br/>Tap panel di atas untuk pilih komponen.</>
          )}
        </div>
      );
    }
    const potongTimerInfo=(()=>{
      if(proses!=="POTONG")return{ada:false,label:""};
      for(const r of bulkTargetRows){
        const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
        const runningPid=idsKomp.find((pid:number)=>!!timerAktif[`${r.panelId}_${r.kode}_${proses}_${pid}`]);
        if(runningPid!==undefined){
          const key=`${r.panelId}_${r.kode}_${proses}_${runningPid}`;
          const timer=timerAktif[key];
          // (7 Nov 2026) tombol = sesi yang sedang berjalan saja (lib/durasiTimer), bukan ditambah sesi selesai.
          const label=labelDurasiTimer(menitSesiBerjalan([timer]));
          return{ada:true,label};
        }
      }
      return{ada:false,label:""};
    })();
    const adaTimerJalanPotong=potongTimerInfo.ada;
    // (T4) semua kartu terkumpul bertanda admin (flag nyala; kartu hanya "hentikan timer") -> tombol massal tanpa target dinonaktifkan
    // + keterangan (dulu "▶ Mulai" aktif tanpa efek). Flag mati / tanpa tanda -> false -> tampilan sama persis.
    // (T4, temuan bug-detector M3) WAJIB ada kartu yang DIKUMPULKAN: kartu bertanda ber-timer tampil walau tidak dikumpulkan
    // (visibleRowsPraStatus) - tanpa syarat ini toolbar ikut nonaktif padahal operator belum memilih apa pun.
    const semuaBertanda=visibleRows.length>0&&visibleRows.every((r)=>r.bertanda)&&visibleRows.some((r)=>(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode));
    const mulaiPotongNonaktif=semuaBertanda&&!adaTimerJalanPotong;
    const bulkToolbarPotong=proses==="POTONG"?(
      <div key="bulk-toolbar-potong" style={{display:"flex",gap:8,...(semuaBertanda?{flexWrap:"wrap" as const}:{})}}>
        <button disabled={mulaiPotongNonaktif} onClick={()=>adaTimerJalanPotong?bulkStopDesktop(proses,bulkTargetRows):startUntukUserSendiri(proses,bulkTargetRows)}
          style={{flex:1,minHeight:48,padding:"10px",borderRadius:10,border:"none",
            background:mulaiPotongNonaktif?"#94a3b8":adaTimerJalanPotong?"#dc2626":"#16a34a",color:"#fff",fontWeight:700,fontSize:13,cursor:mulaiPotongNonaktif?"not-allowed":"pointer"}}>
          {adaTimerJalanPotong?`⏹ Selesai ${potongTimerInfo.label}`:"▶ Mulai"}
        </button>
        <button disabled={semuaBertanda} onClick={()=>simpanSectionPaintingRendam(proses,bulkTargetRows)}
          style={{flex:1,minHeight:48,padding:"10px",borderRadius:10,border:"none",background:semuaBertanda?"#94a3b8":WARNA.aksen,color:"#fff",fontWeight:700,fontSize:13,cursor:semuaBertanda?"not-allowed":"pointer"}}>
          💾 Simpan Progress
        </button>
        {semuaBertanda&&<div style={{flexBasis:"100%",fontSize:11,color:"#9a3412",background:"#fff7ed",border:"1px solid #fdba74",borderRadius:8,padding:"8px 10px"}}>{PESAN_SEMUA_BERTANDA}</div>}
      </div>
    ):null;
    // RENDAM/PAINTING: sama seperti POTONG (assign + mulai sekaligus buat semua komponen
    // terkumpul), bedanya operatornya masih harus dipilih manual (gak auto = user login).
    const adaTimerJalanAssignMulai=(proses==="RENDAM"||proses==="PAINTING")&&bulkTargetRows.some((r:any)=>{
      const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
      return idsKomp.some((pid:number)=>!!timerAktif[`${r.panelId}_${r.kode}_${proses}_${pid}`]);
    });
    const bulkToolbarAssignMulai=(proses==="RENDAM"||proses==="PAINTING")?(
      <div key="bulk-toolbar-assignmulai" style={{display:"flex",flexDirection:"column",gap:8}}>
        <div style={{display:"flex",gap:8}}>
          {/* Disable kalau 0 target (25 Sep 2026) - dulu tetap bisa diklik tapi gak ngapa-ngapain
              (semua yang terkumpul Not Yet), operator ngira tombolnya rusak. */}
          <button disabled={bulkTargetRows.length===0} onClick={()=>{setBulkAssignProses(proses);setTempBulkPekerjaIds([]);}}
            style={{flex:1,minHeight:48,padding:"10px",borderRadius:10,border:"none",background:bulkTargetRows.length===0?"#94a3b8":WARNA.aksen,color:"#fff",fontWeight:700,fontSize:13,cursor:bulkTargetRows.length===0?"not-allowed":"pointer"}}>
            Pilih Operator & Mulai ({bulkTargetRows.length})
          </button>
          {adaTimerJalanAssignMulai&&(
            <button onClick={()=>bulkStopDesktop(proses,bulkTargetRows)}
              style={{flex:1,minHeight:48,padding:"10px",borderRadius:10,border:"none",background:"#dc2626",color:"#fff",fontWeight:700,fontSize:13,cursor:"pointer"}}>
              ⏹ Selesai Semua
            </button>
          )}
        </div>
        {semuaBertanda&&<div style={{fontSize:11,color:"#9a3412",background:"#fff7ed",border:"1px solid #fdba74",borderRadius:8,padding:"8px 10px"}}>{PESAN_SEMUA_BERTANDA}</div>/* (T4) bukan Not Yet - kartu bertanda admin */}
        {bulkTargetRows.length===0&&visibleRows.length>0&&!semuaBertanda&&(
          <div style={{fontSize:11,color:"#b45309",background:"#fffbeb",border:"1px solid #fde68a",borderRadius:8,padding:"8px 10px"}}>
            Semua komponen yang dikumpulkan masih <b>Not Yet</b> (proses sebelumnya belum jalan). Keluarkan lewat kartu jenis komponen di atas - hapus centangnya.
          </div>
        )}
        <button disabled={semuaBertanda} onClick={()=>simpanSectionPaintingRendam(proses,bulkTargetRows)}
          style={{minHeight:48,padding:"10px",borderRadius:10,border:"none",background:semuaBertanda?"#94a3b8":WARNA.aksen,color:"#fff",fontWeight:700,fontSize:13,cursor:semuaBertanda?"not-allowed":"pointer"}}>
          💾 Simpan Progress
        </button>
        {bulkAssignProses===proses&&(
          <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}
            onClick={()=>setBulkAssignProses(null)}>
            <div style={{background:"#fff",borderRadius:14,border:"1.5px solid #e2e8f0",padding:20,width:"100%",maxWidth:380,maxHeight:"80vh",overflowY:"auto"}}
              onClick={(e:any)=>e.stopPropagation()}>
              <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10,marginBottom:4}}>
                <div style={{fontWeight:800,fontSize:16,color:"#1e293b"}}>Pilih Operator</div>
                <button onClick={()=>setBulkAssignProses(null)}
                  style={{flexShrink:0,width:26,height:26,borderRadius:99,border:"none",background:"#f1f5f9",color:"#64748b",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700}}>×</button>
              </div>
              <div style={{fontSize:11,color:WARNA.redup,marginBottom:14}}>Operator akan di-assign & timer langsung mulai untuk {bulkTargetRows.length} komponen terkumpul di {proses}.</div>
              <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:16}}>
                {pekerjaList.filter((p:any)=>p.divisi===user.divisi).map((p:any)=>{
                  const checked=tempBulkPekerjaIds.includes(p.id);
                  return(
                    <label key={p.id} style={{display:"flex",alignItems:"center",gap:10,border:`1.5px solid ${checked?WARNA.aksen:"#e2e8f0"}`,borderRadius:10,padding:"10px 12px",cursor:"pointer",background:checked?"#eff6ff":"#fff"}}>
                      <input type="checkbox" checked={checked}
                        onChange={()=>setTempBulkPekerjaIds((prev:number[])=>checked?prev.filter((id:number)=>id!==p.id):[...prev,p.id])}/>
                      <span style={{fontSize:13,fontWeight:600,color:"#1e293b"}}>{p.nama}</span>
                    </label>
                  );
                })}
              </div>
              <div style={{display:"flex",gap:8}}>
                <button onClick={()=>setBulkAssignProses(null)}
                  style={{flex:1,padding:"10px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer"}}>Batal</button>
                <button disabled={tempBulkPekerjaIds.length===0||bulkStarting}
                  onClick={async()=>{
                    // Catat waktu mulai section HANYA kalau section ini belum punya (section yang
                    // udah terbuka lanjut collect+mulai lagi TIDAK menggeser waktu mulainya).
                    const sectionMulaiKey=`${proses}_${viewDate}`;
                    if(!sectionMulaiMap[sectionMulaiKey]){
                      setSectionMulaiMap((prev:any)=>({...prev,[sectionMulaiKey]:new Date().toISOString()}));
                    }
                    setBulkStarting(true);
                    try{
                      await bulkAssignAndStartDesktop(proses,bulkTargetRows,tempBulkPekerjaIds);
                      setBulkAssignProses(null);
                    }finally{
                      setBulkStarting(false);
                    }
                  }}
                  style={{flex:1,padding:"10px",borderRadius:10,border:"none",
                    background:tempBulkPekerjaIds.length===0||bulkStarting?"#94a3b8":"#16a34a",color:"#fff",fontWeight:700,fontSize:13,
                    cursor:tempBulkPekerjaIds.length===0||bulkStarting?"not-allowed":"pointer"}}>
                  {bulkStarting?"Memproses...":`Mulai (${tempBulkPekerjaIds.length})`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    ):null;
    return[bulkToolbarPotong,bulkToolbarAssignMulai,...groups.map(group=>{
      const groupKey=group.namaKomponen;
      const isOpen=expandedPanel[proses]===groupKey;
      const rowsKerjaGrup=group.rows.filter((r)=>!r.bertanda); // (B1.2 K-3) hitungan grup & aksi massal tanpa kartu bertanda
      const nTimerBertandaGrup=group.rows.length-rowsKerjaGrup.length; // flag mati: selalu 0
      const panelCount=new Set(rowsKerjaGrup.map((r:any)=>r.panelId)).size;
      const belumAdaOperatorCount=rowsKerjaGrup.filter((r:any)=>{
        if(proses==="BUSBAR"){
          const ppk=(r.task.pekerja_per_komponen||{})[r.kode];
          return!ppk||!Object.values(ppk).some((ids:any)=>Array.isArray(ids)&&ids.length>0);
        }
        return getFlatOperatorIds(r.task,r.kode).length===0;
      }).length;
      const isHighlighted=highlightGroup===`${proses}_${groupKey}`;
      return(
        <div key={groupKey} ref={(el)=>{accordionRefs.current[`${proses}_${groupKey}`]=el;}}
          style={{background:isHighlighted?"#fefce8":"#fff",border:isHighlighted?"1.5px solid #facc15":"1.5px solid #e2e8f0",
            borderRadius:14,overflow:"hidden",transition:"background .6s ease, border-color .6s ease"}}>
          <div onClick={()=>setExpandedPanel(prev=>({...prev,[proses]:isOpen?null:groupKey}))}
            style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 14px",cursor:"pointer",background:isOpen?"#eff6ff":"#fff"}}>
            <div style={{display:"flex",flexDirection:"column",gap:2}}>
              <span style={{fontWeight:700,fontSize:13,color:"#1e293b"}}>{group.namaKomponen}</span>
              <span style={{fontSize:10,color:WARNA.redup}}>{panelCount} panel · {rowsKerjaGrup.length} komponen{belumAdaOperatorCount>0?` · ${belumAdaOperatorCount} belum ada operator`:""}{nTimerBertandaGrup>0?` · ${nTimerBertandaGrup} timer perlu dihentikan`:""}</span>
            </div>
            <span style={{fontSize:14,color:"#94a3b8",transition:"transform .15s",transform:isOpen?"rotate(180deg)":"none"}}>▾</span>
          </div>
          {isOpen&&(
            <div style={{padding:"0 14px 14px 14px",display:"flex",flexDirection:"column",gap:10}}>
              {proses!=="POTONG"&&proses!=="RENDAM"&&proses!=="PAINTING"&&!operatorPerKartu&&rowsKerjaGrup.length>0&&(
                <button onClick={()=>{setBulkAssignProses(proses);setBulkAssignGroupKey(groupKey);setTempBulkPekerjaIds([]);setBulkAssignTahap(null);}}
                  style={{padding:"10px",minHeight:44,borderRadius:10,border:"none",background:WARNA.aksen,color:"#fff",fontWeight:700,fontSize:13,cursor:"pointer"}}>
                  {proses==="BUSBAR"?`Mulai Bareng (${rowsKerjaGrup.length} komponen)`:`Pilih Operator (${rowsKerjaGrup.length} komponen)`}
                </button>
              )}
              {proses!=="POTONG"&&proses!=="RENDAM"&&proses!=="PAINTING"&&!operatorPerKartu&&bulkAssignProses===proses&&bulkAssignGroupKey===groupKey&&(
                <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}
                  onClick={()=>{setBulkAssignProses(null);setBulkAssignGroupKey(null);setBulkAssignTahap(null);}}>
                  <div style={{background:"#fff",borderRadius:14,border:"1.5px solid #e2e8f0",padding:20,width:"100%",maxWidth:380,maxHeight:"80vh",overflowY:"auto"}}
                    onClick={(e:any)=>e.stopPropagation()}>
                    <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10,marginBottom:4}}>
                      <div style={{fontWeight:800,fontSize:16,color:"#1e293b"}}>{proses==="BUSBAR"?"Mulai Bareng - Pilih Tahap & Operator":"Pilih Operator"}</div>
                      <button onClick={()=>{setBulkAssignProses(null);setBulkAssignGroupKey(null);setBulkAssignTahap(null);}}
                        style={{flexShrink:0,width:26,height:26,borderRadius:99,border:"none",background:"#f1f5f9",color:"#64748b",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700}}>×</button>
                    </div>
                    <div style={{fontSize:11,color:WARNA.redup,marginBottom:14}}>
                      {proses==="BUSBAR"
                        ?`Timer bakal LANGSUNG MULAI buat SATU tahap yang dipilih, di semua "${group.namaKomponen}" (${rowsKerjaGrup.length} komponen, ${panelCount} panel) yang tahap itu belum 100% - gak perlu klik Mulai satu-satu per panel lagi. Cocok buat kerja borongan (misal fabrikasi banyak part sekaligus).`
                        :`Operator akan di-set untuk SEMUA ${rowsKerjaGrup.length} "${group.namaKomponen}" di ${panelCount} panel (menimpa operator lama kalau ada). Timer tetap diklik manual per komponen.`}
                    </div>
                    {proses==="BUSBAR"&&(
                      <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:14}}>
                        <div style={{fontSize:11,fontWeight:700,color:"#475569"}}>Tahap:</div>
                        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                          {getUrutanTahapBusbar(group.rows[0]?.kode,panelsMap[group.rows[0]?.panelId]?.tipe).map((t:string)=>(
                            <button key={t} onClick={()=>setBulkAssignTahap(t)}
                              style={{padding:"8px 12px",borderRadius:8,border:`1.5px solid ${bulkAssignTahap===t?WARNA.aksen:"#e2e8f0"}`,
                                background:bulkAssignTahap===t?"#eff6ff":"#fff",color:bulkAssignTahap===t?WARNA.aksenTeks:"#64748b",fontWeight:700,fontSize:12,cursor:"pointer"}}>
                              {BUSBAR_TAHAP_LABEL[t]}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:16}}>
                      {pekerjaList.filter((p:any)=>p.divisi===user.divisi).map((p:any)=>{
                        const checked=tempBulkPekerjaIds.includes(p.id);
                        return(
                          <label key={p.id} style={{display:"flex",alignItems:"center",gap:10,border:`1.5px solid ${checked?WARNA.aksen:"#e2e8f0"}`,borderRadius:10,padding:"10px 12px",cursor:"pointer",background:checked?"#eff6ff":"#fff"}}>
                            <input type="checkbox" checked={checked}
                              onChange={()=>setTempBulkPekerjaIds((prev:number[])=>checked?prev.filter((id:number)=>id!==p.id):[...prev,p.id])}/>
                            <span style={{fontSize:13,fontWeight:600,color:"#1e293b"}}>{p.nama}</span>
                          </label>
                        );
                      })}
                    </div>
                    {(()=>{
                      if(proses!=="BUSBAR"||!bulkAssignTahap)return null;
                      const kd=rowsKerjaGrup.map((r:{panelId:number;kode:string})=>keadaanTahapBusbar(r,bulkAssignTahap));
                      const dilewati=kd.filter((k:string)=>k==="sudah100").length, tanpaTahap=kd.filter((k:string)=>k==="tidakAda").length;
                      return dilewati+tanpaTahap>0?(
                        <div role="status" style={{fontSize:12,fontWeight:600,color:"#92400e",background:"#fffbeb",border:"1px solid #fde68a",borderRadius:8,padding:"8px 10px",marginBottom:12}}>
                          {dilewati>0&&<div>{dilewati} komponen dilewati karena sudah 100%</div>}
                          {tanpaTahap>0&&<div>{tanpaTahap} komponen dilewati karena tidak punya tahap {BUSBAR_TAHAP_LABEL[bulkAssignTahap]||bulkAssignTahap}</div>}
                        </div>
                      ):null;
                    })()}
                    <div style={{display:"flex",gap:8}}>
                      <button onClick={()=>{setBulkAssignProses(null);setBulkAssignGroupKey(null);setBulkAssignTahap(null);}}
                        style={{flex:1,minHeight:44,padding:"10px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer"}}>Batal</button>
                      {(()=>{
                      const nMulaiBusbar=proses==="BUSBAR"&&bulkAssignTahap?rowsKerjaGrup.filter((r:{panelId:number;kode:string})=>keadaanTahapBusbar(r,bulkAssignTahap)==="belum").length:0;
                      const nonaktif=tempBulkPekerjaIds.length===0||(proses==="BUSBAR"&&(!bulkAssignTahap||nMulaiBusbar===0));
                      return(
                      <button disabled={nonaktif}
                        onClick={async()=>{
                          if(proses==="BUSBAR"&&bulkAssignTahap)await bulkAssignBusbarOperatorAndStart(rowsKerjaGrup,bulkAssignTahap,tempBulkPekerjaIds);
                          else await bulkAssignAndStart(proses,rowsKerjaGrup,tempBulkPekerjaIds);
                          setBulkAssignProses(null);
                          setBulkAssignGroupKey(null);
                          setBulkAssignTahap(null);
                        }}
                        style={{flex:1,minHeight:44,padding:"10px",borderRadius:10,border:"none",
                          background:nonaktif?"#94a3b8":"#16a34a",color:"#fff",fontWeight:700,fontSize:13,
                          cursor:nonaktif?"not-allowed":"pointer"}}>
                        {proses==="BUSBAR"?(bulkAssignTahap?`▶ Mulai (${nMulaiBusbar} komponen)`:"▶ Mulai"):`Simpan (${tempBulkPekerjaIds.length})`}
                      </button>);
                      })()}
                    </div>
                  </div>
                </div>
              )}
              {group.rows.map((r:any)=>{
                const done=isDone(r);
                const bisaEdit=canEditProgressKomponen(r.task,r.kode,r.panelId,proses);
                const kInfo=komponenInfoMap[`${r.panelId}_${proses}_${r.kode}`]||{};
                const fmtD=(d:string)=>d?new Date(d).toLocaleDateString("id-ID",{day:"numeric",month:"short"}):"–";
                const isBusbarProses=proses==="BUSBAR";
                const idsKomp=isBusbarProses?[]:getFlatOperatorIds(r.task,r.kode);
                const workers=idsKomp.map((id:number)=>pekerjaList.find((p:any)=>p.id===id)).filter(Boolean);
                // (22 Okt 2026) daftar operator HARIAN kartu ini (lib/operatorHarian - sama dgn Rencana Harian admin):
                // pengerja = timer komponen+proses tanggal ini (berjalan/selesai), daftar renhar = rencana (redup).
                const daftarK=isBusbarProses?null:daftarOperatorHarian({timer:timerHariIni.filter((t:any)=>t.panel_id===r.panelId&&t.kode_komponen===r.kode&&t.proses===proses&&!t.tahap),
                  rencanaIds:idsKomp,namaById:(id:any)=>pekerjaList.find((p:any)=>Number(p.id)===Number(id))?.nama,tanggal:viewDate,hariIni:getLocalDateStr()});
                const busbarUrutan=isBusbarProses?getUrutanTahapBusbar(r.kode,panelsMap[r.panelId]?.tipe):[];
                const busbarTahapState=isBusbarProses?getBusbarTahapState(panelsMap[r.panelId]?.checklist?.[r.kode],r.kode,panelsMap[r.panelId]?.tipe):null;
                // REVISI 11 Sep 2026 (ganti model gate biner -> cap dinamis): BUSBAR gak lagi kena
                // lock SELURUH kartu berdasarkan status NOT YET (25%) - kartu tetap bisa
                // dibuka/dilihat, operator boleh mulai timer tahap manapun. Pembatasan sebenarnya
                // sekarang di level tombol PCT_STEPS (getBusbarCapTahap, lihat di bawah) + trigger
                // DB, bukan di kartu. Proses lain (WIRING dst) TIDAK berubah, tetap pakai gate lama.
                // (Rilis B1) bertanda admin & timer masih berjalan -> kartu khusus: hanya tombol Selesai (tanpa Mulai/Simpan).
                if(r.bertanda)return(<KartuTidakDiperlukan key={`${r.task.id}-${r.kode}-m`} namaKomponen={r.item?.nama||r.kode} kode={r.kode}
                  namaPanel={r.panel?.nama||r.task.panel||""} proses={proses} sibuk={selesaiBertandaSibuk===`${r.panelId}_${r.kode}_${proses}`}
                  onSelesai={()=>selesaiTimerBertanda(r.panelId,r.kode,proses)}/>);
                const isLocked=isRowLocked(r); // BUSBAR sudah dikecualikan di dalam isRowLocked
                return(
                  <div key={`${r.task.id}-${r.kode}-m`} style={{background:done?"#f0fdf4":"#fff",
                    border:`1.5px solid ${done?"#bbf7d0":"#e2e8f0"}`,borderRadius:14,padding:"12px 14px",
                    display:"flex",flexDirection:"column",gap:10,
                    opacity:isLocked?0.55:1,
                    pointerEvents:isLocked?"none" as const:"auto" as const}}>
                    {isBusbarProses?(()=>{
                      // ── BUSBAR: tahap sudah dipilih di Level 1 (selectedBusbarTahap, lihat grid
                      // di atas header proses) - kartu komponen langsung ke detail SATU tahap itu,
                      // gak ada lagi grid/pilihan tahap di sini (KOREKSI URUTAN NAVIGASI, 2 Sep 2026:
                      // pemilihan tahap dipindah ke Level 1 global, sebelum layar ini/Level 2/3).
                      const t=selectedBusbarTahap as string;
                      const ti=busbarUrutan.indexOf(t);
                      {
                          const idsKompTahap=(r.task.pekerja_per_komponen?.[r.kode]?.[t])||[];
                          const workersTahap=idsKompTahap.map((id:number)=>pekerjaList.find((p:any)=>p.id===id)).filter(Boolean);
                          // (22 Okt 2026) status operator harian per tahap (lib/operatorHarian, sama dgn kartu proses lain)
                          const daftarTahap=daftarOperatorHarian({timer:timerHariIni.filter((x:any)=>x.panel_id===r.panelId&&x.kode_komponen===r.kode&&x.proses==="BUSBAR"&&x.tahap===t),
                            rencanaIds:idsKompTahap,namaById:(id:any)=>pekerjaList.find((p:any)=>Number(p.id)===Number(id))?.nama,tanggal:viewDate,hariIni:getLocalDateStr()});
                          const stTahap=busbarTahapState?.[t]||{progress:0,sudahDisimpan100:false};
                          const pctTahap=stTahap.progress||0;
                          const bisaEditTahap=canSimpanBusbarTahap(r.task,r.panelId,r.kode,t);
                          // Cap dinamis (11 Sep 2026) - progress tahap ini gak boleh lebih dari tahap
                          // sebelumnya (getBusbarCapTahap, 100 kalau ini tahap pertama). Tahap
                          // sebelumnya buat label tooltip tombol yang ke-disable karena cap.
                          const capTahap=getBusbarCapTahap(busbarTahapState,busbarUrutan,t);
                          const tahapSebelumnyaLabel=ti>0?BUSBAR_TAHAP_LABEL[busbarUrutan[ti-1]]:null;
                          const timerKeysTahap=workersTahap.map((w:any)=>timerKey(r.panelId,r.kode,"BUSBAR",w.id,t));
                          const anyTimerRunningTahap=timerKeysTahap.some((k:string)=>!!timerAktif[k])||timerHariIni.some((x:any)=>!x.selesai&&x.panel_id===r.panelId&&x.kode_komponen===r.kode&&x.proses==="BUSBAR"&&x.tahap===t); // (22 Okt) termasuk di luar daftar
                          const anyLoadingTahap=timerKeysTahap.some((k:string)=>timerLoading===k||cekMulaiKartu.has(k));
                          // (7 Nov 2026) tombol = sesi tahap ini yang sedang berjalan, dari mulai paling awal (sama dgn pil admin
                          // "berjalan sejak"); dulu ditambah sesi selesai milik kartu -> shift malam kemarin ikut terhitung.
                          const sesiJalanTahap=[...timerKeysTahap.map((k:string)=>timerAktif[k]).filter(Boolean),
                            ...timerHariIni.filter((x:any)=>!x.selesai&&x.panel_id===r.panelId&&x.kode_komponen===r.kode&&x.proses==="BUSBAR"&&x.tahap===t)];
                          const durasiLabelTahap=sesiJalanTahap.length?labelDurasiTimer(menitSesiBerjalan(sesiJalanTahap)):"";
                          const flashKeyTahap=`${r.panelId}_${r.kode}_BUSBAR_${t}`;
                          const flashingTahap=!!savedFlash[flashKeyTahap];
                          return(
                            <div style={{border:"1.5px solid #e2e8f0",borderRadius:10,padding:"8px 10px",
                              background:stTahap.sudahDisimpan100?"#f0fdf4":"#fafafa",display:"flex",flexDirection:"column",gap:6}}>
                              <div style={{fontSize:11,fontWeight:800,color:stTahap.sudahDisimpan100?"#16a34a":"#374151"}}>
                                {stTahap.sudahDisimpan100?"✅ ":""}{ti+1}. {BUSBAR_TAHAP_LABEL[t]}
                              </div>
                              {workersTahap.length===0&&daftarTahap.pengerja.length===0?(
                                <button onClick={()=>{setOperatorModal({taskId:r.task.id,kode:r.kode,tahap:t});setTempPekerjaIds(idsKompTahap);}}
                                  style={{fontSize:11,color:WARNA.aksenTeks,fontWeight:700,background:"#eff6ff",border:"1.5px dashed #93c5fd",borderRadius:8,padding:"8px 10px",cursor:"pointer",textAlign:"center"}}>
                                  + Pilih Operator {BUSBAR_TAHAP_LABEL[t]}
                                </button>
                              ):(
                                <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
                                  {daftarTahap.entri.map(e=>{
                                    const w=pekerjaList.find((p:any)=>Number(p.id)===Number(e.id));
                                    const redup=e.status==="belum_mulai"||e.status==="tidak_mulai";
                                    return(
                                    <span key={String(e.id)+e.status} title={judulOperatorHarian(e,timerHariIni.filter((x:any)=>x.panel_id===r.panelId&&x.kode_komponen===r.kode&&x.proses==="BUSBAR"&&x.tahap===t))}
                                      style={{display:"inline-flex",alignItems:"center",gap:4,fontSize:10,fontWeight:700,
                                      color:redup?"#94a3b8":(DIVISI_CONFIG[w?.divisi]?.color||"#64748b"),background:redup?"#fff":(DIVISI_CONFIG[w?.divisi]?.bg||"#f1f5f9"),
                                      border:redup?"1px dashed #cbd5e1":"1px solid transparent",borderRadius:20,padding:"3px 8px"}}>
                                      {e.status==="berjalan"?"●":e.status==="selesai"?"✓":"○"} {e.nama}{e.status==="belum_mulai"?" · belum mulai":e.status==="tidak_mulai"?" · tidak mulai":""}
                                    </span>);
                                  })}
                                  <button onClick={()=>{setOperatorModal({taskId:r.task.id,kode:r.kode,tahap:t});setTempPekerjaIds(idsKompTahap);}}
                                    style={{fontSize:9,color:"#64748b",fontWeight:700,background:"none",border:"1px dashed #cbd5e1",borderRadius:8,padding:"3px 7px",cursor:"pointer"}}>
                                    ✏️ Edit
                                  </button>
                                </div>
                              )}
                              {(workersTahap.length>0||anyTimerRunningTahap)&&(
                                <button disabled={anyLoadingTahap}
                                  onClick={()=>{
                                    if(anyTimerRunningTahap){
                                      selesaiSemuaTimer(r.panelId,r.kode,"BUSBAR",t); // (22 Okt) semua timer tahap ini, milik siapa pun
                                    } else {
                                      // (4 Des 2026) tahap yang sudah 100% tetap boleh dimulai lagi, tapi dikonfirmasi dulu - insiden
                                      // SDP-POMPA: PLATING dimulai ulang sesudah selesai lalu timer tertinggal jalan.
                                      if((stTahap.sudahDisimpan100||pctTahap>=100)&&!window.confirm("Tahap ini sudah 100%. Mulai lagi?"))return;
                                      workersTahap.forEach((w:any)=>startTimer(w.id,r.panelId,r.kode,"BUSBAR",viewDate,t));
                                    }
                                  }}
                                  style={{fontSize:12,fontWeight:700,border:"none",borderRadius:8,padding:"9px 10px",minHeight:38,cursor:anyLoadingTahap?"not-allowed":"pointer",
                                    background:anyTimerRunningTahap?"#fef2f2":"#f0fdf4",color:anyTimerRunningTahap?"#dc2626":"#16a34a"}}>
                                  {anyLoadingTahap?"...":anyTimerRunningTahap?`⏹ Selesai ${durasiLabelTahap}`:"▶ Mulai"}
                                </button>
                              )}
                              {tahapSebelumnyaLabel&&capTahap<100&&(
                                <div style={{fontSize:10,color:"#b45309",background:"#fffbeb",border:"1px solid #fde68a",borderRadius:6,padding:"4px 7px"}}>
                                  ⚠️ Maks {capTahap}% dulu - selesaikan {tahapSebelumnyaLabel} sampai lebih tinggi buat buka step berikutnya
                                </div>
                              )}
                              <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                                {PCT_STEPS.map((s:number)=>{
                                  const reached=pctTahap>=s;
                                  const isNext=s===PCT_STEPS.find((x:number)=>x>pctTahap);
                                  const prevStep=PCT_STEPS[PCT_STEPS.indexOf(s)-1]||0;
                                  // Cap dinamis (11 Sep 2026): step di atas progress tahap sebelumnya
                                  // ikut didisable, TERLEPAS dari bisaEditTahap (operator+timer check).
                                  const overCap=s>capTahap;
                                  const stepDisabled=!bisaEditTahap||overCap;
                                  const titleAttr=overCap?`Selesaikan ${tahapSebelumnyaLabel} dulu sampai ${s}% buat buka step ini (sekarang maks ${capTahap}%)`:undefined;
                                  return(
                                    <button key={s} disabled={stepDisabled} title={titleAttr}
                                      onClick={()=>{if(!stepDisabled)updatePctManualBusbarTahap(r.panelId,r.kode,t,reached?prevStep:s);}}
                                      style={{flex:1,minWidth:36,padding:"7px 3px",borderRadius:7,border:"none",
                                        cursor:stepDisabled?"not-allowed":"pointer",
                                        background:reached?pColor(s):overCap?"#f8fafc":isNext?"#eff6ff":"#f1f5f9",
                                        color:reached?"#fff":overCap?"#cbd5e1":isNext?pc:"#94a3b8",
                                        opacity:overCap?0.6:1,
                                        fontWeight:700,fontSize:10,outline:isNext&&!stepDisabled?`2px solid ${pc}`:"none"}}>
                                      {reached?"✓":overCap?`🔒${s}%`:`${s}%`}
                                    </button>
                                  );
                                })}
                              </div>
                              <button disabled={pctTahap===0||savingTahap[flashKeyTahap]} onClick={async()=>{
                                  const berhasil=await simpanProgressTahapBusbar(r.panelId,r.kode,t);
                                  // FIX (1 Sep 2026) - dulu flash "Tersimpan" cuma muncul kalau pctTahap<100,
                                  // asumsinya di 100% badge checklist hijau di label section udah cukup jadi
                                  // feedback. Tapi itu gak ngasih tau HASIL KLIK spesifik - begitu request
                                  // (yang seringkali cepet banget) selesai, tombol balik ke teks semula tanpa
                                  // konfirmasi apa pun, keliatan kayak "gak ada reaksi sama sekali" padahal
                                  // sebenarnya berhasil. Sekarang flash tetap muncul di 100% juga.
                                  if(berhasil){
                                    setSavedFlash(prev=>({...prev,[flashKeyTahap]:true}));
                                    setTimeout(()=>setSavedFlash(prev=>({...prev,[flashKeyTahap]:false})),1500);
                                  }
                                }}
                                style={{fontSize:11,fontWeight:700,border:"none",borderRadius:8,padding:"9px 10px",minHeight:38,
                                  cursor:(pctTahap===0||savingTahap[flashKeyTahap])?"not-allowed":"pointer",
                                  background:flashingTahap?"#16a34a":"#eff6ff",color:flashingTahap?"#fff":WARNA.aksenTeks}}>
                                {savingTahap[flashKeyTahap]?"⏳ Menyimpan...":flashingTahap?"✅ Tersimpan":`💾 Simpan ${BUSBAR_TAHAP_LABEL[t]}`}
                              </button>
                            </div>
                          );
                      }
                    })():(
                    <div style={{display:"flex",flexDirection:"column",gap:6}}>
                      {workers.length===0&&!(daftarK&&daftarK.pengerja.length>0)&&(
                        operatorPerKartu?(
                          <button onClick={()=>{setOperatorModal({taskId:r.task.id,kode:r.kode});setTempPekerjaIds(idsKomp);}}
                            style={{fontSize:12,color:WARNA.aksenTeks,fontWeight:700,background:"#eff6ff",border:"1.5px dashed #93c5fd",borderRadius:10,padding:"10px 12px",cursor:"pointer",textAlign:"center"}}>
                            + Pilih Operator
                          </button>
                        ):(
                          <div style={{fontSize:11,color:WARNA.redup,fontStyle:"italic",padding:"6px 0"}}>
                            {proses==="POTONG"?'Belum dimulai - klik "▶ Mulai Semua" di atas.':'Belum ada operator - klik "Pilih Operator" di atas.'}
                          </div>
                        )
                      )}
                      {workers.length>0&&proses==="POTONG"&&(
                        <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
                          {workers.map((w:any)=>(
                            <span key={w.id} style={{display:"inline-flex",alignItems:"center",gap:4,fontSize:11,fontWeight:700,
                              color:DIVISI_CONFIG[w.divisi]?.color||"#64748b",background:DIVISI_CONFIG[w.divisi]?.bg||"#f1f5f9",
                              borderRadius:20,padding:"4px 10px"}}>
                              {DIVISI_CONFIG[w.divisi]?.icon} {w.nama}
                            </span>
                          ))}
                        </div>
                      )}
                      {(workers.length>0||(daftarK?.pengerja.length||0)>0)&&proses!=="POTONG"&&daftarK&&(()=>{
                        // (22 Okt 2026) status & tombol dari SEMUA timer komponen ini hari ini (bukan hanya orang di daftar):
                        // Selesai menghentikan semuanya (dulu timer orang yang dikeluarkan dari daftar terus berjalan).
                        const timerKeys=workers.map((w:any)=>timerKey(r.panelId,r.kode,proses,w.id));
                        const anyTimerRunning=daftarK.entri.some(e=>e.status==="berjalan");
                        const anyLoading=timerKeys.some((k:string)=>timerLoading===k||cekMulaiKartu.has(k));
                        // (7 Nov 2026) tombol = sesi yang sedang berjalan (lib/durasiTimer), bukan total hari per operator.
                        const sesiJalanK=timerHariIni.filter((x:any)=>!x.selesai&&x.panel_id===r.panelId&&x.kode_komponen===r.kode&&x.proses===proses&&!x.tahap);
                        const durasiLabel=sesiJalanK.length?labelDurasiTimer(menitSesiBerjalan(sesiJalanK)):"";
                        return(
                          <div style={{display:"flex",flexDirection:"column",gap:6}}>
                            <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
                              {daftarK.entri.map(e=>{
                                const w=pekerjaList.find((p:any)=>Number(p.id)===Number(e.id));
                                const redup=e.status==="belum_mulai"||e.status==="tidak_mulai";
                                return(
                                <span key={String(e.id)+e.status} title={judulOperatorHarian(e,timerHariIni.filter((x:any)=>x.panel_id===r.panelId&&x.kode_komponen===r.kode&&x.proses===proses&&!x.tahap))}
                                  style={{display:"inline-flex",alignItems:"center",gap:4,fontSize:11,fontWeight:700,
                                  color:redup?"#94a3b8":(DIVISI_CONFIG[w?.divisi]?.color||"#64748b"),background:redup?"#fff":(DIVISI_CONFIG[w?.divisi]?.bg||"#f1f5f9"),
                                  border:redup?"1px dashed #cbd5e1":"1px solid transparent",
                                  borderRadius:20,padding:"4px 10px"}}>
                                  {e.status==="berjalan"?"●":e.status==="selesai"?"✓":"○"} {e.nama}{e.status==="belum_mulai"?" · belum mulai":e.status==="tidak_mulai"?" · tidak mulai":""}
                                </span>);
                              })}
                              {operatorPerKartu&&(
                                <button onClick={()=>{setOperatorModal({taskId:r.task.id,kode:r.kode});setTempPekerjaIds(idsKomp);}}
                                  style={{fontSize:10,color:"#64748b",fontWeight:700,background:"none",border:"1px dashed #cbd5e1",borderRadius:8,padding:"4px 8px",cursor:"pointer"}}>
                                  ✏️ Edit Operator
                                </button>
                              )}
                            </div>
                            <button disabled={anyLoading||(!anyTimerRunning&&workers.length===0)}
                              onClick={()=>{
                                if(anyTimerRunning){
                                  selesaiSemuaTimer(r.panelId,r.kode,proses);
                                } else {
                                  workers.forEach((w:any)=>startTimer(w.id,r.panelId,r.kode,proses,viewDate));
                                }
                              }}
                              style={{fontSize:13,fontWeight:700,border:"none",borderRadius:10,padding:"12px 14px",minHeight:44,cursor:anyLoading?"not-allowed":"pointer",
                                background:anyTimerRunning?"#fef2f2":"#f0fdf4",color:anyTimerRunning?"#dc2626":"#16a34a"}}>
                              {anyLoading?"...":anyTimerRunning?`⏹ Selesai ${durasiLabel}`:"▶ Mulai"}
                            </button>
                          </div>
                        );
                      })()}
                      {/* HAPUS (7 Agu 2026): tombol Simpan Progress per-card individual dihapus KHUSUS
                          RENDAM/PAINTING - sistem Section (simpanSectionPaintingRendam, toolbar bulk di
                          atas) udah nyakup simpan semua komponen sekaligus dari r.pct yang sama persis,
                          2 cara simpan buat hal yang sama bikin operator bingung. Proses lain (BENDING/
                          STEL/FINISHING/RAKIT/dll) TETAP pakai tombol ini, gak ada flow section-nya. */}
                      {proses!=="POTONG"&&proses!=="RENDAM"&&proses!=="PAINTING"&&(()=>{
                        const flashKey=`${r.panelId}_${r.kode}_${proses}`;
                        const flashing=!!savedFlash[flashKey];
                        const disabledBtn=r.pct===0;
                        return(
                        <button disabled={disabledBtn} onClick={async()=>{
                            const berhasil=await lockSingleKomponen(r.panelId,r.kode,proses);
                            if(berhasil&&r.pct<100&&PROSES_FLASH_TERSIMPAN.includes(proses)){
                              setSavedFlash(prev=>({...prev,[flashKey]:true}));
                              setTimeout(()=>setSavedFlash(prev=>({...prev,[flashKey]:false})),1500);
                            }
                          }}
                          style={{fontSize:12,fontWeight:700,border:"none",borderRadius:10,padding:"12px 14px",minHeight:44,
                            cursor:disabledBtn?"not-allowed":"pointer",
                            background:flashing?"#16a34a":"#eff6ff",color:flashing?"#fff":WARNA.aksenTeks}}>
                          {flashing?"✅ Tersimpan":"💾 Simpan Progress"}
                        </button>
                        );
                      })()}
                    </div>
                    )}

                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
                      <div style={{display:"flex",flexDirection:"column",gap:3}}>
                        <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                          {r.wpDef&&<span style={{background:r.wpDef.color+"18",color:r.wpDef.color,border:`1px solid ${r.wpDef.color}33`,borderRadius:4,padding:"1px 6px",fontSize:10,fontWeight:700}}>{r.wpDef.wp}</span>}
                          <span title={r.alasanStatus||undefined} style={{background:STATUS_PIPELINE_STYLE[r.pipelineStatus as ProsesStatus].bg,color:STATUS_PIPELINE_STYLE[r.pipelineStatus as ProsesStatus].color,border:`1px solid ${STATUS_PIPELINE_STYLE[r.pipelineStatus as ProsesStatus].border}`,borderRadius:4,padding:"1px 6px",fontSize:9,fontWeight:700}}>{STATUS_PIPELINE_LABEL[r.pipelineStatus as ProsesStatus]}</span>
                          <span style={{fontWeight:700,fontSize:13,color:"#374151"}}>{renderNamaKomponen(r.item.nama)}</span>
                        </div>
                        <div style={{fontSize:11,fontWeight:600,color:"#64748b"}}>{r.task.proyek} · <span style={{color:"#334155",fontWeight:700}}>{r.panel.nama}</span></div>
                        {r.pipelineStatus==="NOT YET"&&r.alasanStatus&&<div style={{fontSize:11,fontWeight:600,color:WARNA.redup}}>{r.alasanStatus}</div>}
                        <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                          <span style={{fontSize:10,color:WARNA.redup,fontFamily:"'DM Mono',monospace"}}>{r.kode}</span>
                          <Badge label={r.task.prioritas||"Sedang"} color={r.priColor}/>
                        </div>
                      </div>
                      {r.pct===100
                        ?<Badge label="TERCAPAI" color="#16a34a" bg="#dcfce7"/>
                        :r.pct===0
                        ?<Badge label="BELUM MULAI" color="#94a3b8" bg="#f1f5f9"/>
                        :<Badge label="ON PROGRESS" color="#2563eb" bg="#dbeafe"/>
                      }
                    </div>

                    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:5,fontSize:10,color:"#64748b"}}>
                      <div>QTY KOMP: <b style={{color:"#475569"}}>{r.qtyKomp} 🔒</b></div>
                      <div>CREATE BY: <b style={{color:"#475569"}}>{kInfo.createdBy||"–"}</b></div>
                      <div>TARGET: <b style={{color:WARNA.aksenTeks}}>{fmtD(kInfo.targetSelesai)}</b></div>
                      <div>AKTUAL: <b style={{color:r.pct>=100?"#16a34a":"#94a3b8"}}>{r.pct>=100?fmtD(r.aktualSelesai):"–"}</b></div>
                    </div>

                    {/* Kartu tahap ASSEMBLING (Box Control/Pintu) DIHAPUS (7 Agu 2026) - pindah ke
                        tab "Komponen" terpisah (KomponenPasangView). PASANG KOMPONEN sekarang
                        fallback ke branch pct-mode di bawah (di-null-kan di situ juga - progress
                        Pasang Komponen full pindah ke tab baru, gak lagi diisi dari sini). */}
                    {cardMode==='qty'?(()=>{
                      const locked=isCellLocked(r.panelId,r.kode,proses);
                      const floor=getLockedFloor(r.panelId,r.kode,proses);
                      const qtyLocked=PROSES_QTY_LOCK_SEBELUM_MULAI.includes(proses)&&!r.sudahPernahMulai;
                      const capMek=capQtyMekanik(r.panelId,r.kode,proses);
                      const bawahMek=batasBawahMekanik(r.panelId,r.kode,proses);
                      const lanjutanPct=(proses==="POTONG"||proses==="RENDAM"||proses==="PAINTING")?carryOverPct[`${proses}_${r.panelId}_${r.kode}`]:undefined;
                      return(
                        <>
                        {lanjutanPct!==undefined&&(
                          <div style={{marginBottom:6}}>
                            <span style={{fontSize:10,fontWeight:700,color:WARNA.aksenTeks,background:WARNA.aksenLembut,border:"1px solid #bfdbfe",borderRadius:20,padding:"2px 8px"}}>
                              ↻ Lanjutan {lanjutanPct}%
                            </span>
                          </div>
                        )}
                        <div style={{display:"flex",alignItems:"center",gap:10}}>
                          {locked?(
                            <span style={{padding:"7px 10px",borderRadius:8,border:"1.5px solid #16a34a",background:"#f0fdf4",fontSize:13,fontWeight:700,color:"#16a34a"}}>{r.qtyProses} 🔒</span>
                          ):(
                            <div style={{display:"flex",flexDirection:"column",gap:2,alignItems:"center"}}>
                              <input type="number" min={floor} max={capMek?capMek.capQty:r.qtyKomp} value={r.qtyProses===0?"":r.qtyProses}
                                onChange={(e:any)=>{
                                  if(PROSES_AUTO_ASSIGN_SAAT_QTY.includes(proses)&&!((r.task.pekerja_per_komponen||{})[r.kode]?.length)){
                                    startUntukUserSendiri(proses,[r]);
                                  }
                                  updateQtyProses(r.panelId,r.kode,proses,Number(e.target.value),{skipFloor:true});
                                }}
                                onBlur={(e:any)=>commitQtyFloorCheck(r.panelId,r.kode,proses,Number(e.target.value)||0)}
                                disabled={r.qtyKomp===0||qtyLocked}
                                placeholder={qtyLocked?"–":undefined}
                                style={{width:78,minHeight:44,padding:"8px",borderRadius:8,
                                  border:`1.5px solid ${r.qtyKomp===0||qtyLocked?"#e2e8f0":floor>0?"#f59e0b":WARNA.aksen}`,
                                  background:r.qtyKomp===0||qtyLocked?"#f8fafc":floor>0?"#fffbeb":"#eff6ff",
                                  fontSize:16,textAlign:"center",fontWeight:700,fontFamily:"'DM Mono',monospace",
                                  color:r.qtyKomp===0?"#cbd5e1":floor>0?"#b45309":WARNA.aksenTeks}}/>
                              {qtyLocked&&<span style={{fontSize:9,color:WARNA.redup,fontWeight:600,whiteSpace:"nowrap"}}>Klik Mulai dulu</span>}
                              {!qtyLocked&&capMek&&capMek.capQty<r.qtyKomp&&(
                                <span style={{fontSize:9,color:"#b45309",fontWeight:700,whiteSpace:"nowrap"}} title={`Tidak boleh melebihi progress ${capMek.prosesSebelum}`}>
                                  maks {capMek.capQty} · {capMek.prosesSebelum} {capMek.pctSebelum}%
                                </span>
                              )}
                              {!qtyLocked&&bawahMek&&r.qtyProses<r.qtyKomp&&(
                                <span style={{fontSize:9,color:"#b45309",fontWeight:700,whiteSpace:"nowrap"}} title={`Tidak boleh di bawah progress ${bawahMek.prosesSesudah} - koreksi turun: turunkan ${bawahMek.prosesSesudah} dulu`}>
                                  min {bawahMek.minQty} · {bawahMek.prosesSesudah} {bawahMek.pctSesudah}%
                                </span>
                              )}
                            </div>
                          )}
                          <div style={{flex:1,background:"#e2e8f0",borderRadius:99,height:8,overflow:"hidden"}}>
                            <div style={{width:`${r.pct}%`,height:"100%",background:pColor(r.pct),borderRadius:99}}/>
                          </div>
                          <span style={{fontWeight:800,color:pColor(r.pct),fontFamily:"'DM Mono',monospace",fontSize:13,minWidth:34}}>{r.pct}%</span>
                        </div>
                        </>
                      );
                    })():(isBusbarProses||proses==="PASANG KOMPONEN")?null:(()=>{
                      return(
                      <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                        {PCT_STEPS.map((s:number)=>{
                          const reached=r.pct>=s;
                          const isNext=!done&&s===PCT_STEPS.find((x:number)=>x>r.pct);
                          const prevStep=PCT_STEPS[PCT_STEPS.indexOf(s)-1]||0;
                          return(
                            <button key={s} disabled={!bisaEdit}
                              onClick={()=>{if(bisaEdit)updatePctManual(r.panelId,r.kode,proses,reached?prevStep:s);}}
                              style={{flex:1,minWidth:40,padding:"9px 4px",borderRadius:8,border:"none",
                                cursor:bisaEdit?"pointer":"not-allowed",
                                background:reached?pColor(s):isNext?"#eff6ff":"#f1f5f9",
                                color:reached?"#fff":isNext?pc:"#94a3b8",
                                fontWeight:700,fontSize:11,outline:isNext&&bisaEdit?`2px solid ${pc}`:"none"}}>
                              {reached?"✓":`${s}%`}
                            </button>
                          );
                        })}
                      </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    })];
  })()}
</div>
            ):(
            <div style={{overflowX:"auto"}}>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
                <thead>
                  <tr>
                    <th style={{...thS,textAlign:"left",minWidth:40,position:"sticky",left:0,zIndex:4}}>NO</th>
                    <th style={{...thS,textAlign:"left",minWidth:100,position:"sticky",left:40,zIndex:4}}>PROYEK</th>
                    <th style={{...thS,textAlign:"left",minWidth:160,position:"sticky",left:140,zIndex:4}}>NAMA PANEL</th>
                    {(
                      <>
                        <th style={{...thS,minWidth:50}}>WP</th>
                        <th style={{...thS,textAlign:"left",minWidth:160}}>KOMPONEN</th>
                        <th style={{...thS,minWidth:50}}>KODE</th>
                        <th style={{...thS,minWidth:70}}>PRIORITAS</th>
                        <th style={{...thS,minWidth:60}}>QTY KOMP</th>
                        {isQtyBased&&<th style={{...thS,minWidth:70}}>QTY PROSES</th>}
                        <th style={{...thS,minWidth:100}}>CREATE BY</th>
                        <th style={{...thS,minWidth:100}}>CREATE ON</th>
                        <th style={{...thS,minWidth:110}}>TARGET SELESAI</th>
                        <th style={{...thS,minWidth:110}}>AKTUAL SELESAI</th>
                      </>
                    )}
                    <th style={{...thS,minWidth:70}}>PROGRESS</th>
                    <th style={{...thS,textAlign:"left",minWidth:140}}>OPERATOR</th>
                    {!isWiringProses&&!isQtyBased&&PCT_STEPS.map(s=>(
                      <th key={s} style={{...thS,minWidth:50,borderBottom:`2px solid ${pc}`}}>{s}%</th>
                    ))}
                    {isWiringProses&&PCT_STEPS.map(s=>(
                      <th key={s} style={{...thS,minWidth:50,borderBottom:`2px solid ${pc}`}}>{s}%</th>
                    ))}
                    <th style={{...thS,minWidth:80}}>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r:any,ri:number)=>{
                    const done=isDone(r);
                    const rBg=done?"#f0fdf4":ri%2===0?"#fff":"#f8fafc";
                    const td:any={padding:"6px 8px",borderBottom:"1px solid #f1f5f9",borderRight:"1px solid #f1f5f9",
                      background:rBg,verticalAlign:"middle"};
                    // (Rilis B1) bertanda admin & timer masih berjalan -> satu sel lebar: label + tombol Selesai saja.
                    if(r.bertanda)return(<tr key={`${r.task.id}-${r.kode}`}><td colSpan={100} style={td}>
                      <div style={{position:"sticky",left:0,width:"fit-content",maxWidth:"calc(100vw - 48px)"}}>{/* (B1.1) menempel kiri saat tabel digeser */}
                      <KartuTidakDiperlukan baris namaKomponen={r.item?.nama||r.kode} kode={r.kode} namaPanel={r.panel?.nama||r.task.panel||""} proses={proses}
                        sibuk={selesaiBertandaSibuk===`${r.panelId}_${r.kode}_${proses}`} onSelesai={()=>selesaiTimerBertanda(r.panelId,r.kode,proses)}/>
                      </div>
                    </td></tr>);
                    const isLockedRow=rowNotYetTanpaTimer(r);
                    return(
                      <tr key={`${r.task.id}-${r.kode}`}
                        style={isLockedRow?{opacity:0.55,pointerEvents:"none" as const}:undefined}>
                        <td style={{...td,position:"sticky",left:0,zIndex:1,textAlign:"center",fontFamily:"'DM Mono',monospace",color:WARNA.redup,fontWeight:700}}>{ri+1}</td>
                        <td style={{...td,position:"sticky",left:40,zIndex:1,fontWeight:600,fontSize:11,color:"#475569",whiteSpace:"nowrap"}}>
                          {(()=>{
                            const urg=getUrgensi(r.task.wo_id||r.task.woId);
                            const warnaMap:Record<string,{bg:string,color:string}>={
                              telat:{bg:"#fef2f2",color:"#dc2626"},
                              mendesak:{bg:"#fff7ed",color:"#ea580c"},
                              perhatian:{bg:"#fefce8",color:"#ca8a04"},
                              normal:{bg:"",color:""},
                            };
                            const w=warnaMap[urg.level];
                            return(
                              <div style={{display:"flex",flexDirection:"column",gap:2}}>
                                <span>{r.task.proyek}</span>
                                {urg.label&&urg.level!=="normal"&&(
                                  <span style={{fontSize:8,fontWeight:700,background:w.bg,color:w.color,borderRadius:4,padding:"1px 5px",width:"fit-content"}}>
                                    {urg.level==="telat"?"⚠️ ":"⏰ "}{urg.label}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td style={{...td,position:"sticky",left:140,zIndex:1,fontWeight:600,fontSize:11,color:"#1e293b",whiteSpace:"nowrap"}}>
                          <span style={{fontSize:10,color:WARNA.redup,marginRight:4}}>#{r.panel.no_pnl||r.panel.noPnl}</span>{r.panel.nama}
                          {r.task.carryOver&&r.isFirst&&(
                            <span style={{marginLeft:6,background:"#fef9c3",border:"1px solid #fde047",color:"#92400e",
                              borderRadius:4,padding:"1px 6px",fontSize:9,fontWeight:700}}>↩ Lanjutan</span>
                          )}
                        </td>
                        {(
                          <>
                            <td style={{...td,textAlign:"center"}}>
                              <div style={{display:"flex",flexDirection:"column",gap:2,alignItems:"center"}}>
                                {r.wpDef&&<span style={{background:r.wpDef.color+"18",color:r.wpDef.color,border:`1px solid ${r.wpDef.color}33`,borderRadius:4,padding:"1px 6px",fontSize:10,fontWeight:700}}>{r.wpDef.wp}</span>}
                                <span title={r.alasanStatus||undefined} style={{background:STATUS_PIPELINE_STYLE[r.pipelineStatus as ProsesStatus].bg,color:STATUS_PIPELINE_STYLE[r.pipelineStatus as ProsesStatus].color,border:`1px solid ${STATUS_PIPELINE_STYLE[r.pipelineStatus as ProsesStatus].border}`,borderRadius:4,padding:"1px 6px",fontSize:9,fontWeight:700,whiteSpace:"nowrap" as const}}>{STATUS_PIPELINE_LABEL[r.pipelineStatus as ProsesStatus]}</span>
                              </div>
                            </td>
                            <td style={{...td,fontWeight:600,color:"#374151",whiteSpace:"nowrap"}}>
                              {renderNamaKomponen(r.item.nama)}
                            </td>
                            <td style={{...td,textAlign:"center",fontFamily:"'DM Mono',monospace",fontSize:10,color:WARNA.redup}}>{r.kode}</td>
                            <td style={{...td,textAlign:"center"}}>
                              <Badge label={r.task.prioritas||"Sedang"} color={r.priColor}/>
                            </td>
                            <td style={{...td,textAlign:"center"}}>
                              <span style={{fontWeight:800,fontFamily:"'DM Mono',monospace",color:r.qtyKomp===0?"#fca5a5":"#475569",
                                background:r.qtyKomp===0?"#fef2f2":"#f1f5f9",borderRadius:6,padding:"3px 8px",fontSize:12}}>
                                {r.qtyKomp} 🔒
                              </span>
                            </td>
                            {(()=>{
                              const kInfo=komponenInfoMap[`${r.panelId}_${proses}_${r.kode}`]||{};
                              const fmtDate=(d:string)=>d?new Date(d).toLocaleDateString("id-ID",{day:"numeric",month:"short",year:"numeric"}):"–";
                              const locked=isCellLocked(r.panelId,r.kode,proses);
                              const floor=getLockedFloor(r.panelId,r.kode,proses);
                              const qtyLocked=PROSES_QTY_LOCK_SEBELUM_MULAI.includes(proses)&&!r.sudahPernahMulai;
                              const capMek=capQtyMekanik(r.panelId,r.kode,proses);
                              const bawahMek=batasBawahMekanik(r.panelId,r.kode,proses);
                              return(
                                <>
                                  {isQtyBased&&(
                                    <td style={{...td,textAlign:"center"}}>
                                      {locked?(
                                        <span style={{width:60,padding:"4px 6px",borderRadius:7,border:"1.5px solid #16a34a",
                                          background:"#f0fdf4",fontSize:12,textAlign:"center",fontWeight:700,
                                          fontFamily:"'DM Mono',monospace",color:"#16a34a",display:"inline-block"}}>
                                          {r.qtyProses} 🔒
                                        </span>
                                      ):(
                                        <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:2}}>
                                          <input type="number" min={floor} max={capMek?capMek.capQty:r.qtyKomp} value={r.qtyProses===0?"":r.qtyProses}
                                            onChange={e=>{
                                              if(PROSES_AUTO_ASSIGN_SAAT_QTY.includes(proses)&&!((r.task.pekerja_per_komponen||{})[r.kode]?.length)){
                                                startUntukUserSendiri(proses,[r]);
                                              }
                                              updateQtyProses(r.panelId,r.kode,proses,Number(e.target.value),{skipFloor:true});
                                            }}
                                            onBlur={e=>commitQtyFloorCheck(r.panelId,r.kode,proses,Number(e.target.value)||0)}
                                            disabled={r.qtyKomp===0||qtyLocked}
                                            placeholder={qtyLocked?"–":undefined}
                                            style={{width:60,padding:"4px 6px",borderRadius:7,
                                              border:`1.5px solid ${r.qtyKomp===0||qtyLocked?"#e2e8f0":floor>0?"#f59e0b":WARNA.aksen}`,
                                              background:r.qtyKomp===0||qtyLocked?"#f8fafc":floor>0?"#fffbeb":"#eff6ff",
                                              fontSize:12,textAlign:"center",fontWeight:700,
                                              fontFamily:"'DM Mono',monospace",
                                              color:r.qtyKomp===0?"#cbd5e1":floor>0?"#b45309":WARNA.aksenTeks}}/>
                                          {qtyLocked?(
                                            <span style={{fontSize:9,color:WARNA.redup,fontWeight:600,whiteSpace:"nowrap"}}>Klik Mulai dulu</span>
                                          ):floor>0&&<span style={{fontSize:9,color:"#f59e0b",fontWeight:700}}>min {floor} 🔒</span>}
                                          {!qtyLocked&&capMek&&capMek.capQty<r.qtyKomp&&(
                                            <span style={{fontSize:9,color:"#b45309",fontWeight:700,whiteSpace:"nowrap"}} title={`Tidak boleh melebihi progress ${capMek.prosesSebelum}`}>
                                              maks {capMek.capQty} · {capMek.prosesSebelum} {capMek.pctSebelum}%
                                            </span>
                                          )}
                                          {!qtyLocked&&bawahMek&&r.qtyProses<r.qtyKomp&&(
                                            <span style={{fontSize:9,color:"#b45309",fontWeight:700,whiteSpace:"nowrap"}} title={`Tidak boleh di bawah progress ${bawahMek.prosesSesudah} - koreksi turun: turunkan ${bawahMek.prosesSesudah} dulu`}>
                                              min {bawahMek.minQty} · {bawahMek.prosesSesudah} {bawahMek.pctSesudah}%
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  )}
                                  <td style={{...td,fontSize:10,color:"#475569"}}>{kInfo.createdBy||"–"}</td>
                                  <td style={{...td,fontSize:10,color:"#64748b"}}>{fmtDate(kInfo.createdAt)}</td>
                                  <td style={{...td,fontSize:10,fontWeight:600,color:WARNA.aksenTeks}}>{fmtDate(kInfo.targetSelesai)}</td>
                                  <td style={{...td,fontSize:10,fontWeight:600,color:r.pct>=100?"#16a34a":"#94a3b8"}}>{r.pct>=100?fmtDate(r.aktualSelesai):"–"}</td>
                                </>
                              );
                            })()}
                          </>
                        )}
                        <td style={{...td,textAlign:"center"}}>
                          {isQtyBased?(
                            <div style={{display:"flex",alignItems:"center",gap:5,justifyContent:"center"}}>
                              <div style={{width:50,background:"#e2e8f0",borderRadius:99,height:5,overflow:"hidden"}}>
                                <div style={{width:`${r.pct}%`,height:"100%",background:pColor(r.pct),borderRadius:99}}/>
                              </div>
                              <span style={{fontWeight:800,color:pColor(r.pct),fontFamily:"'DM Mono',monospace",fontSize:11,minWidth:28}}>{r.pct}%</span>
                            </div>
                          ):(
                            <span style={{fontWeight:800,color:pColor(r.pct),fontFamily:"'DM Mono',monospace",fontSize:11}}>{r.pct}%</span>
                          )}
                        </td>
                        {/* OPERATOR */}
                        <td style={{...td,verticalAlign:"middle"}}>
                          {(()=>{
                            const idsKomp=(r.task.pekerja_per_komponen||{})[r.kode]||[];
                            const workers=idsKomp
                              .map((id:number)=>pekerjaList.find((p:any)=>p.id===id))
                              .filter(Boolean);
                            return(
                              <div style={{display:"flex",flexDirection:"column",gap:3}}>
                                {workers.map((w:any)=>{
                                  const key=`${r.panelId}_${r.kode}_${proses}_${w.id}`;
                                  const timer=timerAktif[key];
                                  const loading=timerLoading===key||cekMulaiKartu.has(key);
                                  const durasiLabel=timer?labelDurasiTimer(menitSesiBerjalan([timer])):""; // (7 Nov 2026) sesi berjalan saja
                                  return(
                                    <div key={w.id} style={{display:"flex",alignItems:"center",gap:5,
                                      background:DIVISI_CONFIG[w.divisi]?.bg||"#f1f5f9",
                                      borderRadius:20,padding:"2px 6px 2px 8px",whiteSpace:"nowrap"}}>
                                      <span style={{fontSize:10}}>{DIVISI_CONFIG[w.divisi]?.icon}</span>
                                      <span style={{fontSize:10,fontWeight:700,color:DIVISI_CONFIG[w.divisi]?.color||"#64748b"}}>{w.nama}</span>
                                      <button disabled={loading||proses==="BUSBAR"}
                                        title={proses==="BUSBAR"?"BUSBAR (per-tahap) cuma bisa dikerjakan lewat mobile":undefined}
                                        onClick={()=>timer?stopTimer(w.id,r.panelId,r.kode,proses):startTimer(w.id,r.panelId,r.kode,proses,viewDate)}
                                        style={{fontSize:8,fontWeight:700,border:"none",borderRadius:10,padding:"2px 6px",cursor:(loading||proses==="BUSBAR")?"not-allowed":"pointer",
                                          background:timer?"#fef2f2":"#f0fdf4",color:timer?"#dc2626":"#16a34a"}}>
                                        {loading?"...":proses==="BUSBAR"?"📱 Mobile":timer?`⏹ ${durasiLabel}`:"▶ Mulai"}
                                      </button>
                                    </div>
                                  );
                                })}
                                {proses!=="POTONG"&&(
                                  <button onClick={()=>{setOperatorModal({taskId:r.task.id,kode:r.kode});setTempPekerjaIds(idsKomp);}}
                                    style={{fontSize:9,color:WARNA.redup,fontWeight:600,background:"none",border:"1px dashed #cbd5e1",borderRadius:8,padding:"2px 6px",cursor:"pointer"}}>
                                    {workers.length>0?"+ Edit":"+ Pilih Operator"}
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        {/* STEP checkmarks */}
                        {!isQtyBased&&(()=>{
                          const bisaEdit=canEditProgressKomponen(r.task,r.kode,r.panelId,proses);
                          return PCT_STEPS.map(s=>{
                          const reached=r.pct>=s;
                          const isNext=!done&&s===PCT_STEPS.find(x=>x>r.pct);
                          const prevStep=PCT_STEPS[PCT_STEPS.indexOf(s)-1]||0;
                          return(
                            <td key={s} style={{...td,textAlign:"center",padding:"4px",
                              background:reached?pBg(s)+"cc":rBg,opacity:bisaEdit?1:0.4}}>
                              <button disabled={!bisaEdit}
                                onClick={()=>{if(bisaEdit)updatePctManual(r.panelId,r.kode,proses,reached?prevStep:s);}}
                                title={!bisaEdit?(proses==="PACKING"?"QC checklist belum lolos semua":"Pilih operator dan klik Mulai dulu"):reached?`Batalkan ${s}%`:`Set ${s}%`}
                                style={{width:22,height:22,borderRadius:5,border:"none",cursor:bisaEdit?"pointer":"not-allowed",
                                  background:reached?pColor(s):isNext?"#eff6ff":"transparent",
                                  display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto",
                                  outline:isNext&&bisaEdit?`2px solid ${pc}`:"none",transition:"all .12s"}}>
                                {reached
                                  ?<span style={{color:"#fff",fontSize:12,fontWeight:700}}>✓</span>
                                  :isNext?<span style={{color:pc,fontSize:11,fontWeight:700}}>→</span>
                                  :<span style={{color:"#e2e8f0",fontSize:11}}>·</span>
                                }
                              </button>
                            </td>
                          );
                          });
                        })()}
                        <td style={{...td,textAlign:"center"}}>
                          {r.pct===100
                            ?<Badge label="TERCAPAI" color="#16a34a" bg="#dcfce7"/>
                            :r.pct===0
                            ?<Badge label="BELUM MULAI" color="#94a3b8" bg="#f1f5f9"/>
                            :<Badge label="ON PROGRESS" color="#2563eb" bg="#dbeafe"/>
                          }
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
            {/* catatan per proses DIHAPUS 23 Okt 2026 - kendala dicatat di menu Kendala */}
            <div style={{padding:"8px 16px",borderTop:"1px solid #f1f5f9",background:"#fafafa",fontSize:11,color:"#64748b"}}>
              Ada kendala? Catat di menu <b>Kendala</b> (per proyek &amp; panel).
            </div>
          </Card>
        );
      })}

      {/* Band "Kontribusi Pasang Komponen" DIHAPUS (7 Agu 2026) - pindah ke tab "Komponen"
          terpisah (KomponenPasangView), lihat App.tsx. Data yang dibaca/ditulis SAMA PERSIS
          (checklist[kode].pasangKomponenTahap.WIRING, fotoPemasangan) - gak ada migrasi data. */}

      {/* TOMBOL KUNCI PROGRESS */}
      {todayTasks.length>0&&(
        <div style={{marginTop:16,marginBottom:8}}>
          <button onClick={lockProgress}
            style={{width:"100%",padding:"14px",borderRadius:12,border:"none",
              cursor:"pointer",fontWeight:800,fontSize:14,
              background:lockMsg||pernahDikunci?"#16a34a":WARNA.aksen,color:"#fff",
              boxShadow:`0 4px 14px ${WARNA.aksen}33`,transition:"all .2s",
              display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
            {lockMsg?"✅ Progress hari ini berhasil dikunci & tersimpan!":pernahDikunci?"✅ Sudah Dikunci — Kunci Ulang":"🔒 Kunci Progress Hari Ini"}
          </button>
          <div style={{fontSize:11,color:WARNA.redup,textAlign:"center",marginTop:8,lineHeight:1.5}}>
            Klik di akhir shift untuk menyimpan progress hari ini sebagai catatan permanen.<br/>
            Bisa diklik lagi jika ada update di shift berikutnya (tersimpan terpisah).
          </div>
        </div>
      )}

      {operatorModal&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:200,
          display:"flex",alignItems:"center",justifyContent:"center",padding:16}}
          onClick={()=>setOperatorModal(null)}>
          <div style={{background:"#fff",borderRadius:14,border:"1.5px solid #e2e8f0",padding:20,width:"100%",maxWidth:380,maxHeight:"80vh",overflowY:"auto"}}
            onClick={(e:any)=>e.stopPropagation()}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10,marginBottom:4}}>
              <div style={{fontWeight:800,fontSize:16,color:"#1e293b"}}>Pilih Operator</div>
              <button onClick={()=>setOperatorModal(null)}
                style={{flexShrink:0,width:26,height:26,borderRadius:99,border:"none",background:"#f1f5f9",color:"#64748b",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700}}>×</button>
            </div>
            <div style={{fontSize:11,color:WARNA.redup,marginBottom:14}}>Bisa pilih lebih dari satu orang</div>
            <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:16}}>
              {pekerjaList.filter((p:any)=>p.divisi===user.divisi).map((p:any)=>{
                const checked=tempPekerjaIds.includes(p.id);
                return(
                  <label key={p.id} style={{display:"flex",alignItems:"center",gap:10,border:`1.5px solid ${checked?WARNA.aksen:"#e2e8f0"}`,
                    borderRadius:10,padding:"10px 12px",cursor:"pointer",background:checked?"#eff6ff":"#fff"}}>
                    <input type="checkbox" checked={checked}
                      onChange={()=>setTempPekerjaIds(prev=>checked?prev.filter(id=>id!==p.id):[...prev,p.id])}/>
                    <span style={{fontSize:13,fontWeight:600,color:"#1e293b"}}>{p.nama}</span>
                    {terakhirKerjaPekerjaId===p.id&&(
                      <span title="Terakhir kerja komponen ini" style={{width:8,height:8,borderRadius:99,background:"#eab308",marginLeft:"auto"}}/>
                    )}
                  </label>
                );
              })}
            </div>
            <div style={{display:"flex",gap:8}}>
              <button onClick={()=>setOperatorModal(null)}
                style={{flex:1,padding:"10px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer"}}>Batal</button>
              <button onClick={async()=>{
                  await simpanEditOperator(operatorModal.taskId,operatorModal.kode,operatorModal.tahap||null,tempPekerjaIds); // (22 Okt) hentikan/salah pilih + log
                  setOperatorModal(null);
                }}
                style={{flex:1,padding:"10px",borderRadius:10,border:"none",background:WARNA.aksen,color:"#fff",fontWeight:700,fontSize:13,cursor:"pointer"}}>Simpan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
