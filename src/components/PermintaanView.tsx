import { useState, useEffect, useRef, useMemo } from "react";
import { WARNA } from "../lib/warnaTema";
import { supabase } from "../lib/supabase";
import { Lbl, Card, SectionCard, EmptyState, CardToggle, SearchableSelect } from "./ui/Primitives";
import { DIVISI_CONFIG } from "../lib/panelTypes";
import { fetchAllPaged, bacaSemuaPerPotongan } from "../lib/bacaSemua";
import { ringkasAlasanGagal, alertGagalSimpan } from "../lib/koneksi";
import { buatJedaGabung, buatPenandaTulisanSendiri, namaKanalUnik, pantauStatusKanal, type PayloadRealtime } from "../lib/jedaGabung";
import { penyebabTanpaRincian, sudahCukupUmurTanpaRincian } from "../lib/rekapPermintaanArsip";
import { getLocalDateStr, rentangHariLokal } from "../lib/dateHelpers";
import { BarisMerk } from "./MerkPermintaanTampil"; // (3 Des 2026) baris ringan bila merk diganti Gudang
import { useStatusGudang } from "../lib/useStatusGudang";
import { teksOperator } from "../lib/statusGudang";

// ─────────────────────────────────────────────────────────────────────────────
// TAB PERMINTAAN BARANG (BBMB & BBMU) - sistem request/approve pengeluaran
// komponen. Independen total dari modul lama (komponen_stok/Warehouse progress
// panel) - tabel sendiri permintaan/permintaan_item.
// BBMB & BBMU sekarang STRUKTUR SAMA PERSIS (REVISI 2 Sep 2026 - lihat sejarah di bawah), komponen
// dari komponen_master (kategori BBMB/BBMU, hasil import DATABASE_BARU - REVISI.xlsx: 550 BBMB +
// 1.424 BBMU). Satuan TIDAK bebas ketik - dipilih dari satuan_list komponen itu (dropdown kalau
// >1 opsi, label otomatis read-only kalau cuma 1) - field ini reaktif: begitu komponen dipilih/
// diganti di dropdown "Pilih Komponen", satuanList & satuanDipilih ikut update/reset otomatis.
//
// RIWAYAT: BBMB awalnya (dan sampai 2 Sep 2026) sumbernya tabel LAMA komponen_bbmb_master
// (satuan cuma teks bebas, gak ada satuan_list) - dipindah ke komponen_master supaya field
// Satuan bisa reaktif kayak di atas (permintaan operator eksplisit: "field Satuan otomatis dari
// master, bukan input manual"). Tabel lama TIDAK dihapus, sekarang beneran gak dipakai sama
// sekali (sisi Database Gudang juga sudah pindah duluan).
// BBMU sempat DISEDERHANAKAN 14 Agu 2026 jadi 1 row header/catatan bebas (TIDAK pakai
// permintaan_item), tapi gak pernah ada data yang kepakai format itu (0 baris BBMU waktu
// direvisi balik 2 Sep 2026) - jadi gak ada migrasi data yang diperlukan.
//
// PENYATUAN PENUH (3 Sep 2026) - KEPUTUSAN FINAL: BBMB & BBMU PERSIS SAMA di semua sisi, satu-
// satunya beda adalah kategori data komponen (master BBMB vs BBMU), BUKAN status/layout. Status
// BBMU dulu beda vocab (tersedia/belum_lengkap/belum_datang, gak ada reject) - sekarang SAMA
// PERSIS BBMB (pending/submit/reject), disimpan di kolom permintaan_item.status yang sama (kolom
// text bebas, gak ada enum constraint - konfirmasi langsung ke migration, gak perlu migrasi DB).
// Konfirmasi "sudah diambil" sekarang berlaku BBMU juga, bukan BBMB doang.
// Tab ini SENGAJA muncul buat SEMUA divisi (gak dikondisikan kayak tab Komponen/Arsip), jadi
// App.tsx render ini tanpa cek user.divisi.
// ─────────────────────────────────────────────────────────────────────────────

// KOREKSI (subtab pengajuan koreksi qty dari Gudang) DIHAPUS dari sini (13 Sep 2026, "approval
// koreksi qty diarahkan ke Admin") - dulu diputuskan siapa pun yang login di divisi peminta
// (target_divisi), sekarang SELALU ke Admin (PermintaanAdminTab.tsx di vista-teknik, tab
// "Koreksi Qty"). Alur PENGAJUAN-nya (Gudang klik "Ajukan Koreksi Qty" di RiwayatGudangTab.tsx)
// TIDAK berubah sama sekali - cuma titik PERSETUJUAN yang pindah, jadi gak ada yang perlu
// disentuh di form/riwayat operator di sini selain jenis "KOREKSI" ini sendiri (gak pernah lagi
// ada yang perlu diputuskan operator/divisi peminta).
type Jenis="BBMB"|"BBMU"|"HUTANG";
type ItemRow={value:string;namaKomponen:string;qty:number;satuanList:string[];satuanDipilih:string};

// Status SAMA PERSIS buat BBMB & BBMU (REVISI 3 Sep 2026) - dulu Record<Jenis,...> per jenis
// (vocab beda), sekarang cuma 1 mapping generik dipakai keduanya.
// menunggu_admin/ditolak_admin (7 Sep 2026, fitur approval admin) - SENGAJA beda dari
// pending/reject yang tetap berarti tahap Gudang, biar gak ambigu di tampilan.
const STATUS_LABEL:Record<string,string>={menunggu_admin:"⏳ Menunggu Admin",ditolak_admin:"✕ Ditolak Admin",pending:"Menunggu",submit:"✓ Sudah Siap",reject:"✕ Ditolak"};
const STATUS_COLOR:Record<string,string>={menunggu_admin:"#d97706",ditolak_admin:"#b91c1c",pending:"#94a3b8",submit:"#16a34a",reject:"#dc2626"};

const emptyItem=():ItemRow=>({value:"",namaKomponen:"",qty:1,satuanList:[],satuanDipilih:""});

// Supabase/PostgREST default cap 1000 baris tanpa .range() - komponen_master kategori BBMU
// sendirian udah 1.424 baris (lebih dari cap), jadi WAJIB paginasi penuh di sini, bukan
// .select() polos (persis kasus renhar/activity_log yang pernah kejadian sebelumnya).

const selStyle:any={width:"100%",padding:"10px 12px",borderRadius:10,border:"1.5px solid #cbd5e1",fontSize:14,fontWeight:600,color:"#0f172a",background:"#fff",fontFamily:"inherit"};
const inpStyle:any={width:"100%",padding:"8px 10px",borderRadius:8,border:"1.5px solid #cbd5e1",fontSize:13,fontWeight:600,color:"#0f172a",background:"#fff",fontFamily:"inherit"};

export function PermintaanView({user,registerBackHandler,navTarget,onNavTargetConsumed}:{user:any,registerBackHandler?:(fn:(()=>boolean)|null)=>void,navTarget?:{id:number,jenis:string,tanggal:string}[]|null,onNavTargetConsumed?:()=>void}){
  const namaOperator=user?.nama||user?.name||"Operator";
  const divisi:string=user?.divisi||"";
  const subBagian:string|null=user?.sub_bagian||null;
  const cfg=(DIVISI_CONFIG as any)[divisi];
  const accent:string=WARNA.aksen;

  const[jenisTab,setJenisTab]=useState<Jenis>("BBMB");

  const[woList,setWoList]=useState<any[]>([]);
  const[selectedWoId,setSelectedWoId]=useState<number|null>(null);
  const[panelList,setPanelList]=useState<any[]>([]);
  const[selectedPanelId,setSelectedPanelId]=useState<number|null>(null);
  // Navigasi Kembali per-level (7 Sep 2026) - lihat komentar sama di KomponenPasangView.tsx.
  useEffect(()=>{
    registerBackHandler?.(()=>{
      if(selectedPanelId){setSelectedPanelId(null);return true;}
      if(selectedWoId){setSelectedWoId(null);return true;}
      return false;
    });
    return()=>registerBackHandler?.(null);
  },[selectedWoId,selectedPanelId]);

  const[masterList,setMasterList]=useState<any[]>([]); // komponen_master, di-scope ke kategori=jenisTab
  // Guard race condition (2 Sep 2026, pola sama kayak DatabaseGudangTab.tsx - ketemu bug nyata di
  // situ) - toggle BBMB/BBMU cepat bisa bikin fetch lama nyampe belakangan & nimpa hasil fetch
  // yang lebih baru. Ref nyimpen jenis TERAKHIR yang diminta, response yang gak match lagi dibuang.
  const latestJenisRef=useRef<Jenis>("BBMB");

  const[items,setItems]=useState<ItemRow[]>([emptyItem()]); // BBMB & BBMU (REVISI 2 Sep 2026 - dulu BBMU cuma catatan bebas)
  const[submitting,setSubmitting]=useState(false);

  const[riwayat,setRiwayat]=useState<any[]>([]);
  const[loadingRiwayat,setLoadingRiwayat]=useState(true);
  const[errRiwayat,setErrRiwayat]=useState<string|null>(null); // (18 Okt 2026) gagal baca -> spanduk, bukan kartu kosong diam-diam
  const[confirmingId,setConfirmingId]=useState<number|null>(null);
  // (2 Des 2026, "memuat terus") tulisan HP ini sendiri (konfirmasi diambil, tanda dibaca) - event realtime-nya diabaikan,
  // tampilan sudah diperbarui di tempat. Event lain digabung per semburan (lib/jedaGabung).
  const tulisanSendiri=useRef(buatPenandaTulisanSendiri("permintaan_item")).current;
  // Tanda dibaca: hanya event yang isinya sama dgn baris lokal (status/qty/diambil tidak berubah) yang dianggap tulisan sendiri.
  type BarisDibaca={id:number;status?:string;qty?:number|string;sudah_diambil?:boolean|null};
  const cocokTandaDibaca=(lokal:Map<number,BarisDibaca>)=>(id:number,baru:Record<string,unknown>)=>{
    const l=lokal.get(id);
    return !!l&&baru.dilihat_operator===true&&baru.status===l.status&&Number(baru.qty)===Number(l.qty)&&!!baru.sudah_diambil===!!l.sudah_diambil;
  };
  const sudahDikirimDibacaRef=useRef<Set<number>>(new Set()); // tanda dibaca yang sudah dikirim - tidak dikirim ulang
  const muatDiamRef=useRef<{riwayat:()=>void;hutang:()=>void}>({riwayat:()=>{},hutang:()=>{}}); // tab/tanggal TERKINI
  const riwayatSeqRef=useRef(0); // hanya hasil muat TERBARU yang dipakai (muat diam-diam bisa tumpang tindih)
  // Filter tanggal per hari (REVISI 2 Sep 2026, pola sama persis kayak RiwayatGudangTab.tsx sisi
  // Gudang) - Riwayat Permintaan operator dulu cuma nampilin 30 terakhir tanpa filter waktu.
  const[tanggal,setTanggal]=useState(getLocalDateStr());

  // Navigasi spesifik dari kartu notifikasi "X permintaan butuh perhatian" di Akun (7 Sep 2026) -
  // dulu tap kartu itu cuma pindah ke tab ini secara umum, operator harus cari sendiri. navTarget
  // dari App.tsx berisi {id,jenis,tanggal} tiap permintaan yang jadi alasan notifikasi. Kalau
  // target-nya tersebar di jenis/tanggal BEDA (BBMB vs BBMU, atau lintas hari), gak mungkin
  // "mendarat" di semua sekaligus (Riwayat di sini di-scope 1 jenisTab + 1 tanggal) - dipilih yang
  // PALING BARU (index 0, notifTargets sumbernya sudah urut created_at desc), sisanya tetap bisa
  // dicari manual (gak lebih buruk dari kondisi sebelum fitur ini ada).
  const[highlightIds,setHighlightIds]=useState<Set<number>>(new Set());
  const highlightScrolledRef=useRef(false);
  useEffect(()=>{
    if(!navTarget||navTarget.length===0)return;
    const target=navTarget[0];
    if(target.jenis==="BBMB"||target.jenis==="BBMU")setJenisTab(target.jenis as Jenis);
    if(target.tanggal)setTanggal(target.tanggal);
    setHighlightIds(new Set(navTarget.filter(t=>t.jenis===target.jenis).map(t=>t.id)));
    highlightScrolledRef.current=false;
    onNavTargetConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[navTarget]);

  // Lock permintaan dari Gudang (2 Sep 2026) - gudang_lock_status (1 baris, id=1). Realtime supaya
  // begitu Gudang kunci, form kirim langsung ke-block di semua device operator tanpa perlu refresh.
  // Riwayat Permintaan di bawah TETAP bisa dilihat walau terkunci - cuma form kirim baru yang diblokir.
  // (14 Des 2026, jadwal otomatis) status dari useStatusGudang - satu sumber dgn gembok Gudang: RPC status_gudang_efektif()
  // (mode Manual = is_locked, mode Otomatis = jadwal), realtime + tersambung ulang + layar menyala + SATU timer ke jam berubah
  // berikutnya (tanpa polling). RPC belum ada di server -> kembali ke is_locked. Belum termuat -> form tampil (perilaku lama).
  const statusGudang=useStatusGudang();
  const gudangLocked=statusGudang.status?!statusGudang.status.terbuka:false;
  const teksJadwalGudang=teksOperator(statusGudang.status,statusGudang.jamServerMs);

  useEffect(()=>{
    supabase.from("work_orders").select("id,wo,proyek").eq("is_archived",false).order("created_at",{ascending:false})
      .then(({data,error})=>{
        if(error){console.error("[PermintaanView] gagal muat daftar WO:",error);alert("Gagal memuat daftar WO - periksa sinyal lalu buka ulang menu ini.\n"+(error.message||error));return;}
        setWoList(data??[]);
      });
  },[]);

  useEffect(()=>{
    // HUTANG bukan kategori komponen_master asli (cuma BBMB/BBMU) - skip fetch, gak ada
    // form pengajuan buat mode ini sama sekali (lihat render di bawah).
    if(jenisTab==="HUTANG"){setMasterList([]);return;}
    const jenisDiminta=jenisTab;
    latestJenisRef.current=jenisDiminta;
    // merk (1 Des 2026): tampil di kanan nama tiap baris pilihan - nama yang punya beberapa merk jadi beberapa baris.
    fetchAllPaged((from,to)=>supabase.from("komponen_master").select("id,nama,merk,satuan_utama,satuan_list").eq("kategori",jenisDiminta).order("nama",{ascending:true}).order("merk",{ascending:true,nullsFirst:true}).order("id",{ascending:true}).range(from,to))
      .then(data=>{ if(latestJenisRef.current===jenisDiminta)setMasterList(data); })
      .catch(err=>{
        console.error("[PermintaanView] gagal muat daftar komponen:",err);
        if(latestJenisRef.current===jenisDiminta)alert("Gagal memuat daftar komponen - periksa sinyal lalu buka ulang tab ini.\n"+(err?.message||err));
      });
  },[jenisTab]);

  useEffect(()=>{
    setSelectedPanelId(null);
    setItems([emptyItem()]);
    if(selectedWoId){
      supabase.from("panels").select("id,no_pnl,nama,tipe,wo_id,checklist").eq("wo_id",selectedWoId).is("deleted_at",null)
        .order("no_pnl",{ascending:true}).then(({data,error})=>{
          if(error){console.error("[PermintaanView] gagal muat daftar panel:",error);alert("Gagal memuat daftar panel WO ini - periksa sinyal lalu pilih WO lagi.\n"+(error.message||error));return;}
          setPanelList(data??[]);
        });
    } else {
      setPanelList([]);
    }
  },[selectedWoId]);

  useEffect(()=>{
    setItems([emptyItem()]);
  },[selectedPanelId,jenisTab]);

  // Riwayat SE-DIVISI (bukan cuma milik operator yang sedang login) - siapapun yang login di
  // divisi yang sama bisa lihat & konfirmasi pengambilan permintaan siapa saja di divisi itu,
  // gak dibatasi harus operator yang sama dengan yang minta.
  // "Aktif" = masih pending (belum diproses Gudang), baru berubah status dan belum dilihat, ATAU
  // (BBMB) sudah disiapkan tapi belum dikonfirmasi diambil - dipakai buat ngurutin (yang butuh
  // perhatian naik ke atas) DAN nentuin mana yang ditandai "sudah dibaca" begitu list ini tampil.
  // Urutan riwayat: kartu yang masih butuh perhatian di atas, lalu terbaru (dipakai saat muat & setelah konfirmasi di tempat).
  const urutkanRiwayat=<T extends {items?:{status?:string;dilihat_operator?:boolean;sudah_diambil?:boolean}[];created_at?:string}>(rows:T[]):T[]=>{
    const isAktif=(p:T)=>(p.items||[]).some(it=>it.status==="pending"||!it.dilihat_operator||(it.status==="submit"&&!it.sudah_diambil));
    return [...rows].sort((a,b)=>{const diff=Number(isAktif(b))-Number(isAktif(a));return diff!==0?diff:(b.created_at||"").localeCompare(a.created_at||"");});
  };
  // diam=true (muat ulang karena realtime): "Memuat..." TIDAK ditampilkan, daftar lama tetap tampil sampai data baru siap.
  const fetchRiwayat=async(diam=false)=>{
    if(jenisTab==="HUTANG")return; // Hutang punya fetch+state sendiri
    const seq=++riwayatSeqRef.current;
    const basi=()=>seq!==riwayatSeqRef.current;
    if(!diam)setLoadingRiwayat(true);
    const{startIso,endIso}=rentangHariLokal(tanggal); // (18 Okt 2026) hari menurut jam HP (WIB), bukan UTC
    // (18 Okt 2026, audit K5) - dulu .limit(30) tanpa cek error & item tanpa paginasi: gagal baca = kartu
    // kosong tanpa pesan, permintaan ke-31 dst di hari itu tersembunyi. Sekarang semua permintaan hari itu
    // (urut stabil), item dibaca per potongan 200 id + semua halaman, error -> spanduk (data lama tetap tampil).
    try{
    const perms=await fetchAllPaged((from,to)=>supabase.from("permintaan").select("*")
      .eq("jenis",jenisTab).eq("divisi",divisi)
      .gte("created_at",startIso).lte("created_at",endIso)
      .order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to));
    // REVISI (2 Sep 2026) - BBMB & BBMU sekarang SAMA-SAMA per-item lewat permintaan_item, gak
    // ada lagi cabang terpisah header-only buat BBMU. Bedanya cuma di definisi "aktif" (BBMB
    // punya tahap sudah_diambil, BBMU enggak - BBMU beres begitu Gudang set status non-pending).
    if(perms.length>0){
      const ids=perms.map((p:any)=>p.id);
      // is_hutang=false (5 Sep 2026) - row hutang (sisa belum terpenuhi) SENGAJA dikecualikan,
      // dia punya permintaan_id yang SAMA dengan item asli tapi harus muncul di subtab HUTANG
      // terpisah (fetchHutang di bawah), bukan tercampur di riwayat BBMB/BBMU biasa.
      const itemRows=await bacaSemuaPerPotongan(ids,(bagian,from,to)=>supabase.from("permintaan_item").select("*")
        .in("permintaan_id",bagian).eq("is_hutang",false).order("id").range(from,to));
      const map:Record<number,any[]>={};
      (itemRows||[]).forEach((it:any)=>{(map[it.permintaan_id]=map[it.permintaan_id]||[]).push(it);});
      if(basi())return;
      const merged=perms.map((p:any)=>({...p,items:map[p.id]||[]}));
      // PENYATUAN PENUH (3 Sep 2026) - dulu gate jenisTab==="BBMB" di kondisi terakhir (BBMU
      // dikecualikan dari "masih aktif nunggu diambil"). Sekarang BBMU juga punya tahap
      // pengambilan fisik sama seperti BBMB, jadi kondisinya berlaku buat keduanya.
      setRiwayat(urutkanRiwayat(merged));
      const unreadRows:BarisDibaca[]=(itemRows||[]).filter(it=>it.status!=="pending"&&!it.dilihat_operator&&!sudahDikirimDibacaRef.current.has(it.id));
      const unreadIds=unreadRows.map(it=>it.id);
      // (2 Des 2026) hanya baris yang MASIH belum dibaca di server (.eq dilihat_operator false) - tidak menulis ulang yang sudah
      // ditandai HP lain; event dari tulisan ini sendiri diabaikan (tulisanSendiri) supaya tidak memicu muat ulang lagi.
      if(unreadIds.length>0){
        unreadIds.forEach(id=>sudahDikirimDibacaRef.current.add(id));
        tulisanSendiri.tandai(unreadIds,cocokTandaDibaca(new Map(unreadRows.map(it=>[it.id,it]))));
        supabase.from("permintaan_item").update({dilihat_operator:true}).in("id",unreadIds).eq("dilihat_operator",false)
          .then(({error})=>{if(error){unreadIds.forEach(id=>sudahDikirimDibacaRef.current.delete(id));console.error("[PermintaanView] gagal tandai sudah dilihat:",error);}});
      }
    } else {
      if(basi())return;
      setRiwayat([]);
    }
    setErrRiwayat(null);
    }catch(e:any){
      if(basi())return;
      console.error("[PermintaanView] gagal memuat riwayat permintaan:",e);
      setErrRiwayat(ringkasAlasanGagal(e));
    }
    setLoadingRiwayat(false);
  };

  useEffect(()=>{
    fetchRiwayat();
    // (2 Des 2026) semburan event digabung jadi satu muat ulang diam-diam; event dari tulisan HP ini sendiri diabaikan.
    const jeda=buatJedaGabung(()=>fetchRiwayat(true));
    muatDiamRef.current.riwayat=()=>fetchRiwayat(true);
    const pantau=pantauStatusKanal(()=>jeda.panggil()); // tersambung ULANG / setelah gagal -> muat diam
    const saatEvent=(payload:PayloadRealtime)=>{if(!tulisanSendiri.dariSendiri(payload))jeda.panggil();};
    const ch=supabase.channel(namaKanalUnik(`realtime-permintaan-${jenisTab}-${divisi}`)) // nama unik: lihat lib/jedaGabung
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},saatEvent)
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan"},saatEvent)
      .subscribe((status:string)=>pantau.status(status));
    return()=>{pantau.lepas();jeda.batal();supabase.removeChannel(ch);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[jenisTab,divisi,tanggal]);

  // Auto-scroll SEKALI ke Card permintaan pertama yang di-highlight, begitu riwayat (di jenisTab+
  // tanggal yang sudah dipindah otomatis di atas) selesai di-fetch. Guard highlightScrolledRef -
  // biar gak scroll ULANG tiap kali riwayat refetch normal (realtime update dari operator lain).
  const cardRefs=useRef<Record<number,HTMLDivElement|null>>({});
  useEffect(()=>{
    if(highlightIds.size===0||highlightScrolledRef.current||loadingRiwayat)return;
    const firstMatch=riwayat.find((r:any)=>highlightIds.has(r.id));
    if(firstMatch&&cardRefs.current[firstMatch.id]){
      cardRefs.current[firstMatch.id]!.scrollIntoView({behavior:"smooth",block:"center"});
      highlightScrolledRef.current=true;
    }
  },[riwayat,loadingRiwayat,highlightIds]);

  // ── HUTANG (5 Sep 2026) - subtab terpisah, read-only (operator gak mengajukan hutang, itu
  // muncul otomatis dari Gudang yang cuma bisa penuhi sebagian). TANPA filter tanggal - hutang
  // bisa lintas hari, harus tetap muncul sampai lunas. Query SEMUA status (bukan cuma pending)
  // biar operator lihat histori penuh (termasuk yang udah disiapkan/ditolak), badge counter di
  // CardToggle di bawah tetap cuma hitung yang is_hutang=true+pending (outstanding). ──
  const[hutangList,setHutangList]=useState<any[]>([]);
  const[loadingHutang,setLoadingHutang]=useState(true);
  const[errHutang,setErrHutang]=useState<string|null>(null);
  const[hutangCount,setHutangCount]=useState(0);
  const hutangSeqRef=useRef(0);
  const fetchHutang=async(diam=false)=>{
    const seq=++hutangSeqRef.current;
    const basi=()=>seq!==hutangSeqRef.current;
    if(!diam)setLoadingHutang(true);
    // Pola sama fetchRiwayat di atas - fetch permintaan (filter divisi) dulu, baru item-nya,
    // gabung manual di JS - bukan embedded-filter PostgREST yang belum pernah dipakai di proyek
    // ini, biar konsisten & gak spekulatif soal versi PostgREST yang dukung sintaks itu.
    // Paginasi penuh (BUG FIX 5 Sep 2026, pola sama fetchAllPaged komponen_master di atas) - dulu
    // .select("*") polos tanpa .range(). Hutang SENGAJA gak difilter tanggal (bisa lintas hari,
    // lihat komentar di atas), jadi `perms` di sini adalah akumulasi SELURUH permintaan divisi
    // sejak awal sistem - begitu itu tembus cap default Supabase 1000 baris, permintaan LAMA
    // ke-cut diam-diam, dan hutang lama yang permintaan_id-nya udah gak ada di permMap ikut
    // ke-filter habis di bawah (.filter(it=>it.perm)) - hutang outstanding hilang dari tampilan
    // operator tanpa pesan error apa pun.
    // (18 Okt 2026) urut stabil + item per potongan 200 id (daftar id divisi terus tumbuh sejak reset bulanan
    // dihentikan 17 Okt) + error -> spanduk, bukan loading menggantung.
    try{
    // (2 Des 2026) hanya kolom yang dipakai kartu Hutang (dulu select * = ±186 KB utk divisi terbesar, tiap event).
    const perms=await fetchAllPaged((from,to)=>supabase.from("permintaan").select("id,proyek,panel_nama,wo_number,operator_nama,created_at").eq("divisi",divisi).order("id").range(from,to));
    if(basi())return;
    if(perms.length===0){setHutangList([]);setHutangCount(0);setErrHutang(null);setLoadingHutang(false);return;}
    const permMap:Record<number,any>={};
    perms.forEach((p:any)=>{permMap[p.id]=p;});
    // order by id (bukan updated_at) - row hutang BARU (belum pernah diproses lagi) punya
    // updated_at NULL, bakal nyasar ke bawah list padahal itu yang paling perlu diperhatikan.
    // id selalu terisi & mencerminkan urutan pembuatan akurat, gak ada masalah null-ordering.
    const items=await bacaSemuaPerPotongan(perms.map((p:any)=>p.id),(bagian,from,to)=>supabase.from("permintaan_item")
      .select("id,permintaan_id,nama_komponen,qty,qty_diminta_awal,satuan,status,sudah_diambil,diambil_at,diambil_oleh,catatan_reject,updated_at,dilihat_operator")
      .in("permintaan_id",bagian).eq("is_hutang",true).order("id",{ascending:false}).range(from,to));
    if(basi())return;
    items.sort((a:any,b:any)=>b.id-a.id); // urutan id menurun berlaku per potongan -> diurut ulang gabungannya
    const merged=items.map((it:any)=>({...it,perm:permMap[it.permintaan_id]})).filter((it:any)=>it.perm);
    setHutangList(merged);
    setHutangCount(merged.filter((it:any)=>it.status==="pending").length);
    setErrHutang(null);
    }catch(e:any){
      if(basi())return;
      console.error("[PermintaanView] gagal memuat hutang:",e);
      setErrHutang(ringkasAlasanGagal(e));
    }
    setLoadingHutang(false);
  };
  useEffect(()=>{
    fetchHutang();
    const jeda=buatJedaGabung(()=>fetchHutang(true)); // (2 Des 2026) semburan digabung, muat ulang diam-diam
    muatDiamRef.current.hutang=()=>fetchHutang(true);
    const pantau=pantauStatusKanal(()=>jeda.panggil());
    const ch=supabase.channel(namaKanalUnik(`realtime-permintaan-hutang-${divisi}`))
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},(payload:PayloadRealtime)=>{if(!tulisanSendiri.dariSendiri(payload))jeda.panggil();})
      .subscribe((status:string)=>pantau.status(status));
    return()=>{pantau.lepas();jeda.batal();supabase.removeChannel(ch);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[divisi]);

  // FIX (5 Sep 2026) - fetchHutang di atas SELALU jalan (badge counter harus akurat walau
  // operator lagi di tab lain), makanya SENGAJA gak mark-as-read di situ. Tapi badge notifikasi
  // GLOBAL di App.tsx baca dilihat_operator - tanpa effect ini, badge itu macet nyala terus buat
  // item hutang yang status-nya berubah (submit/reject), padahal operator udah buka tab Hutang &
  // lihat sendiri (ketemu bug nyata dari data live: row hutang dilihat_operator tetap false
  // walau udah diproses gudang). Effect ini KHUSUS jalan begitu tab Hutang beneran dibuka - pola
  // sama persis fetchRiwayat buat BBMB/BBMU di atas.
  useEffect(()=>{
    if(jenisTab!=="HUTANG")return;
    const unreadRows:BarisDibaca[]=hutangList.filter(it=>it.status!=="pending"&&!it.dilihat_operator&&!sudahDikirimDibacaRef.current.has(it.id));
    const unreadIds=unreadRows.map(it=>it.id);
    if(unreadIds.length>0){ // (2 Des 2026) hanya yang masih belum dibaca & belum dikirim; event tulisan sendiri diabaikan; galat dicatat
      unreadIds.forEach(id=>sudahDikirimDibacaRef.current.add(id));
      tulisanSendiri.tandai(unreadIds,cocokTandaDibaca(new Map(unreadRows.map(it=>[it.id,it]))));
      supabase.from("permintaan_item").update({dilihat_operator:true}).in("id",unreadIds).eq("dilihat_operator",false)
        .then(({error})=>{if(error){unreadIds.forEach(id=>sudahDikirimDibacaRef.current.delete(id));console.error("[PermintaanView] gagal tandai hutang sudah dilihat:",error);}});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[jenisTab,hutangList]);

  // State/fetch/putuskan KOREKSI (dulu di sini, per-divisi) DIHAPUS (13 Sep 2026, "approval
  // koreksi qty diarahkan ke Admin") - keputusan approve/tolak sekarang murni di
  // PermintaanAdminTab.tsx (vista-teknik), gak ada lagi yang perlu diputuskan di app operator.

  // Konfirmasi pengambilan fisik - SEKARANG dari sisi operator (bukan Gudang lagi, lihat
  // TarikGudangTab.tsx yang sudah jadi read-only). Siapapun yang login saat ini yang
  // mengonfirmasi (dicatat di diambil_oleh), gak harus operator yang sama dengan operator_nama
  // permintaan aslinya. Berlaku BBMB & BBMU (PENYATUAN PENUH 3 Sep 2026 - dulu BBMB saja), dan
  // Hutang (5 Sep 2026, item Hutang yang udah Sudah Siap tetap butuh konfirmasi ambil fisik).
  // (2 Des 2026, "memuat terus") tampilan diperbarui DI TEMPAT (tanpa muat ulang daftar), galat dicek (dulu diam), event
  // realtime dari tulisan ini diabaikan. Gagal -> pesan + daftar dimuat ulang diam-diam (kembali ke keadaan server).
  const konfirmasiDiambil=async(itemId:number)=>{
    if(confirmingId!==null)return;
    setConfirmingId(itemId);
    const patch={sudah_diambil:true,diambil_oleh:namaOperator,diambil_at:new Date().toISOString()};
    tulisanSendiri.tandai([itemId],(_id,baru)=>baru.sudah_diambil===true&&baru.diambil_oleh===patch.diambil_oleh&&baru.diambil_at!=null);
    // .eq sudah_diambil false: tidak menimpa konfirmasi orang lain (diambil_oleh/diambil_at pertama tetap)
    const{data,error}=await supabase.from("permintaan_item").update(patch).eq("id",itemId).eq("sudah_diambil",false).select("id");
    setConfirmingId(null);
    if(error){
      alertGagalSimpan(error,`Konfirmasi diambil item ${itemId}`,{aksi:"mengonfirmasi barang sudah diambil",
        catatanKoneksi:"Status belum pasti (jawaban server tidak sampai) - daftar dimuat ulang. Kalau tombol masih ada, tekan lagi."});
      muatDiamRef.current.riwayat();muatDiamRef.current.hutang();
      return;
    }
    if(!data||data.length===0){ // tidak ada baris yang berubah - sudah dikonfirmasi orang lain / item berubah
      alert("Barang ini sudah dikonfirmasi diambil (mungkin oleh HP lain). Daftar dimuat ulang.");
      muatDiamRef.current.riwayat();muatDiamRef.current.hutang();
      return;
    }
    setRiwayat(prev=>urutkanRiwayat(prev.map(r=>(r.items||[]).some((it:{id:number})=>it.id===itemId)?{...r,items:r.items.map((it:{id:number})=>it.id===itemId?{...it,...patch}:it)}:r)));
    setHutangList(prev=>prev.map(it=>it.id===itemId?{...it,...patch}:it));
  };

  const updateItem=(idx:number,patch:Partial<ItemRow>)=>{
    setItems(prev=>prev.map((it,i)=>i===idx?{...it,...patch}:it));
  };
  const tambahBaris=()=>setItems(prev=>[...prev,emptyItem()]);
  const hapusBaris=(idx:number)=>setItems(prev=>prev.length<=1?prev:prev.filter((_,i)=>i!==idx));

  // Komponen dari komponen_master (BBMB & BBMU sama-sama, REVISI 2 Sep 2026 - field Satuan
  // sekarang OTOMATIS dari satuan_list komponen yang dipilih, operator gak bisa ketik manual lagi
  // sama sekali) - default satuanDipilih = satuan_utama (kalau valid ada di satuan_list), fallback
  // opsi pertama. Ganti komponen -> satuanList/satuanDipilih OTOMATIS reset ke komponen baru
  // (overwrite penuh tiap kali dipanggil, gak ada sisa dari komponen sebelumnya).
  // Opsi daftar pilihan (nama + merk), dibuat sekali per daftar master - bukan tiap render/ketikan.
  const opsiKomponen=useMemo(()=>masterList.map((m:any)=>({id:String(m.id),label:m.nama,sub:m.merk??""})),[masterList]);
  const onPilihKomponen=(idx:number,id:string,label:string)=>{
    const m=masterList.find((x:any)=>String(x.id)===id);
    const satuanList:string[]=m?.satuan_list||[];
    const satuanDefault=m?.satuan_utama&&satuanList.includes(m.satuan_utama)?m.satuan_utama:(satuanList[0]||"");
    updateItem(idx,{value:id,namaKomponen:label,satuanList,satuanDipilih:satuanDefault});
  };

  const submitPermintaan=async()=>{
    if(gudangLocked){alert("Gudang sedang tutup - permintaan tidak bisa dikirim saat ini.");return;}
    if(!selectedWoId){alert("Pilih Work Order dulu");return;}
    if(!selectedPanelId){alert("Pilih Panel dulu");return;}
    const itemsValid=items.filter(it=>it.namaKomponen&&Number(it.qty)>0);
    if(itemsValid.length===0){alert("Isi minimal 1 komponen dengan qty lebih dari 0");return;}
    setSubmitting(true);
    const woObj=woList.find((w:any)=>w.id===selectedWoId);
    const panelObj=panelList.find((p:any)=>p.id===selectedPanelId);
    const{data:perm,error:permErr}=await supabase.from("permintaan").insert({
      jenis:jenisTab,operator_nama:namaOperator,divisi,sub_bagian:subBagian,
      wo_id:selectedWoId,panel_id:selectedPanelId,
      wo_number:woObj?.wo||null,proyek:woObj?.proyek||null,panel_nama:panelObj?.nama||null,
    }).select().single();
    if(permErr||!perm){
      // (14 Des 2026) Isian form SENGAJA tidak dikosongkan pada kegagalan apa pun. Bila server menolak karena gudang tutup
      // (penjaga sisi server, tahap 3 jadwal otomatis) pesan server ditampilkan & status gudang dibaca ulang supaya kartu
      // "Gudang Sedang Tutup" langsung muncul.
      const tolakTutup=/gudang/i.test(permErr?.message||"")&&/tutup/i.test(permErr?.message||"");
      if(tolakTutup){
        alert(`${permErr?.message}\n\nPermintaan BELUM terkirim. Isian Anda tetap ada - kirim lagi saat gudang buka.`);
        statusGudang.segarkan();
      }else alert("Gagal mengirim permintaan: "+(permErr?.message||"unknown error")+"\n\nIsian Anda tetap ada - coba kirim lagi.");
      setSubmitting(false);
      return;
    }
    // REVISI (2 Sep 2026) - BBMB & BBMU sekarang SAMA PERSIS strukturnya, satu bentuk row buat
    // keduanya (dulu 2 cabang beda FK/sumber satuan). komponen_bbmb_master_id (kolom lama) gak
    // pernah ditulis lagi - kedua jenis sekarang eksklusif referensi komponen_master_id.
    // status="menunggu_admin" (7 Sep 2026, fitur approval admin) - GANTI dari "pending" langsung.
    // Item baru muncul di alur Gudang setelah admin (Vista Teknik) setuju - lihat
    // PermintaanAdminTab.tsx, geser status jadi "pending" biasa begitu disetujui.
    const rows=itemsValid.map(it=>({
      permintaan_id:perm.id,
      komponen_master_id:it.value?Number(it.value):null,
      nama_komponen:it.namaKomponen,
      qty:Number(it.qty),
      satuan:it.satuanDipilih||null,
      satuan_dipilih:it.satuanDipilih||null,
      status:"menunggu_admin",
      // (1 Des 2026) barang dipilih dari daftar ber-merk -> merk pasti pilihan operator. Merk sendiri diisi trigger
      // isi_merk_permintaan_item dari master (migrations/20261201010000). Lihat penanda di tampilan Admin/Gudang.
      merk_belum_dipilih:false,
    }));
    const{error:itemErr}=await supabase.from("permintaan_item").insert(rows);
    if(itemErr){
      alert("Permintaan tersimpan tapi gagal simpan komponen: "+itemErr.message);
      setSubmitting(false);
      return;
    }
    // Push notif ke ADMIN (REVISI 7 Sep 2026 - dulu langsung ke Gudang, sekarang Gudang belum
    // boleh tau apa-apa sampai admin setuju, server-side notify-permintaan yang nentuin target
    // 'baru'->admin sekarang). Fitur tambahan, GAGAL DI SINI TIDAK BOLEH gagalin permintaan yang
    // udah tersimpan di atas, makanya dibungkus try/catch sendiri & gak di-await sebagai kondisi.
    try{
      await supabase.functions.invoke("notify-permintaan",{body:{
        trigger:"baru",jenis:jenisTab,operatorNama:namaOperator,divisi,
        proyek:woObj?.proyek||null,panelNama:panelObj?.nama||null,jumlahItem:itemsValid.length,
      }});
    }catch{/* notifikasi gagal - diabaikan, permintaan tetap tersimpan */}
    setSubmitting(false);
    setSelectedWoId(null);
    setItems([emptyItem()]);
    alert("Permintaan berhasil dikirim!");
    fetchRiwayat();
  };

  const fmtDateTime=(d:string)=>d?new Date(d).toLocaleString("id-ID",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"-";

  return(
    <div style={{padding:16}} className="fi">
      <SectionCard icon="📥" iconBg={cfg?.bg} title="Permintaan Barang" subtitle="Ajukan permintaan komponen bantu atau utama.">
        <CardToggle options={[
          {key:"BBMB",label:"BBMB (Bantu)",icon:"🧰"},
          {key:"BBMU",label:"BBMU (Utama)",icon:"⚙️"},
          {key:"HUTANG",label:"Hutang",icon:"🧾",badge:hutangCount},
        ]} value={jenisTab} onChange={setJenisTab} color={accent}/>
      </SectionCard>

      <div style={{marginBottom:14,display:"flex",alignItems:"center",gap:12,background:"#fff",border:"1.5px solid #e2e8f0",borderRadius:12,padding:"12px 16px"}}>
        <div style={{width:40,height:40,borderRadius:10,background:cfg?.color||"#0d9488",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:17,color:"#fff",fontWeight:800}}>
          {namaOperator.charAt(0).toUpperCase()}
        </div>
        <div style={{flex:1,minWidth:0}}>
          <Lbl>Operator · Divisi</Lbl>
          <div style={{fontSize:14,fontWeight:800,color:"#0f172a"}}>{namaOperator} · {divisi}</div>
        </div>
        <span style={{background:accent+"18",color:WARNA.aksenTeks,border:`1px solid ${accent}30`,borderRadius:20,
          padding:"3px 10px",fontSize:11,fontWeight:700,whiteSpace:"nowrap" as const,flexShrink:0}}>
          {cfg?.icon} {subBagian||cfg?.label||divisi}
        </span>
      </div>

      {/* HUTANG (5 Sep 2026) - subtab terpisah, read-only+approval, gak ada form pengajuan sama
          sekali (muncul otomatis dari Gudang, operator gak "minta" secara manual di sini). */}
      {jenisTab==="HUTANG"?null:(
      <>
      {/* Lock permintaan (2 Sep 2026) - Gudang bisa "tutup" penerimaan baru, form WO/Panel/Komponen
          diganti catatan ini. Riwayat di bawah TETAP tampil apa adanya - cuma form kirim yang diblokir. */}
      {gudangLocked?(
        <div role="status" style={{marginBottom:20,padding:"16px",borderRadius:14,background:"#fef2f2",border:"1.5px solid #fecaca",display:"flex",alignItems:"center",gap:12}}>
          <span aria-hidden style={{fontSize:24,flexShrink:0}}>🔒</span>
          <div style={{minWidth:0,overflowWrap:"anywhere"}}>
            <div style={{fontWeight:800,fontSize:14,color:"#991b1b"}}>Gudang Sedang Tutup</div>
            <div style={{fontSize:12,color:"#b91c1c",marginTop:2}}>Permintaan tidak bisa dikirim saat ini. Coba lagi nanti.</div>
            {/* (14 Des 2026) mode Otomatis: kapan buka lagi (null di mode Manual -> teks lama saja) */}
            {teksJadwalGudang&&<div style={{fontSize:13,fontWeight:800,color:"#991b1b",marginTop:6}}>{teksJadwalGudang}</div>}
            {statusGudang.galat&&<div role="alert" style={{fontSize:11.5,color:"#92400e",marginTop:6}}>{statusGudang.galat}</div>}
          </div>
        </div>
      ):(
      <>
      {teksJadwalGudang&&(
        <div role="status" style={{marginBottom:14,padding:"8px 12px",borderRadius:10,background:"#f0fdf4",border:"1px solid #bbf7d0",
          fontSize:12.5,fontWeight:700,color:"#166534",display:"flex",alignItems:"center",gap:8}}>
          <span aria-hidden>🕒</span><span style={{minWidth:0}}>{teksJadwalGudang}</span>
        </div>
      )}
      {statusGudang.galat&&(
        <div role="alert" style={{marginBottom:14,padding:"8px 12px",borderRadius:10,background:"#fffbeb",border:"1px solid #fde68a",
          fontSize:12,fontWeight:600,color:"#92400e"}}>{statusGudang.galat}</div>
      )}
      <div style={{marginBottom:14}}>
        <Lbl>Work Order</Lbl>
        <select value={selectedWoId??""} onChange={(e:any)=>setSelectedWoId(e.target.value?Number(e.target.value):null)} style={selStyle}>
          <option value="">Pilih Work Order...</option>
          {woList.map((w:any)=><option key={w.id} value={w.id}>{w.wo} — {w.proyek}</option>)}
        </select>
      </div>

      {selectedWoId&&(
        <div style={{marginBottom:14}}>
          <Lbl>Panel</Lbl>
          <select value={selectedPanelId??""} onChange={(e:any)=>setSelectedPanelId(e.target.value?Number(e.target.value):null)} style={selStyle}>
            <option value="">Pilih Panel...</option>
            {panelList.map((p:any)=><option key={p.id} value={p.id}>#{p.no_pnl} {p.nama} ({p.tipe})</option>)}
          </select>
          {panelList.length===0&&<div style={{fontSize:12,color:WARNA.redup,marginTop:6}}>Belum ada panel untuk WO ini</div>}
        </div>
      )}

      {/* BBMB & BBMU sekarang 1 blok form yang sama persis (REVISI 2 Sep 2026 - dulu 2 blok
          terpisah, BBMB satuan ketik bebas + BBMU dari dropdown). Satuan SELALU dari
          komponen_master.satuan_list (masterList di-scope per jenisTab di useEffect atas),
          operator gak bisa ketik satuan manual lagi sama sekali di jenis manapun. */}
      {selectedWoId&&selectedPanelId&&(
        <>
          <Lbl>Daftar Komponen</Lbl>
          <div style={{display:"flex",flexDirection:"column" as const,gap:12,marginBottom:10}}>
            {items.map((it,idx)=>(
              <div key={idx} style={{background:"#fff",border:"1.5px solid #e2e8f0",borderRadius:12,padding:14}}>
                <SearchableSelect options={opsiKomponen} value={it.value} subKosong="-"
                  onChange={(id,label)=>onPilihKomponen(idx,id,label)} placeholder="Ketik nama atau merk komponen..."/>
                <div style={{display:"flex",alignItems:"flex-end",gap:8,marginTop:10}}>
                  <div style={{flex:1}}>
                    <Lbl>Satuan</Lbl>
                    {it.satuanList.length>1?(
                      <select value={it.satuanDipilih} onChange={(e:any)=>updateItem(idx,{satuanDipilih:e.target.value})} style={inpStyle}>
                        {it.satuanList.map((s:string)=><option key={s} value={s}>{s}</option>)}
                      </select>
                    ):(
                      <div style={{...inpStyle,display:"flex",alignItems:"center",color:it.satuanDipilih?"#0f172a":"#94a3b8",background:"#f8fafc"}}>
                        {it.satuanDipilih||"— pilih komponen dulu —"}
                      </div>
                    )}
                  </div>
                  <div style={{display:"flex",alignItems:"center",border:"1.5px solid #cbd5e1",borderRadius:8,overflow:"hidden",flexShrink:0}}>
                    <button onClick={()=>updateItem(idx,{qty:Math.max(1,it.qty-1)})}
                      style={{width:32,height:34,border:"none",background:"#f8fafc",color:"#475569",fontSize:16,fontWeight:700,cursor:"pointer"}}>−</button>
                    <input type="number" min="1" value={it.qty} onChange={(e:any)=>updateItem(idx,{qty:Math.max(1,Number(e.target.value))})}
                      style={{width:40,height:34,border:"none",borderLeft:"1px solid #e2e8f0",borderRight:"1px solid #e2e8f0",textAlign:"center" as const,fontSize:14,fontWeight:700,color:"#0f172a",background:"#fff",fontFamily:"inherit"}}/>
                    <button onClick={()=>updateItem(idx,{qty:it.qty+1})}
                      style={{width:32,height:34,border:"none",background:"#f8fafc",color:"#475569",fontSize:16,fontWeight:700,cursor:"pointer"}}>+</button>
                  </div>
                  <button onClick={()=>hapusBaris(idx)} disabled={items.length<=1}
                    style={{width:34,height:34,borderRadius:8,border:"1px solid #fecaca",background:items.length<=1?"#f8fafc":"#fef2f2",
                      color:items.length<=1?"#cbd5e1":"#dc2626",cursor:items.length<=1?"default":"pointer",fontSize:15,fontWeight:700,flexShrink:0}}>×</button>
                </div>
              </div>
            ))}
          </div>
          <button onClick={tambahBaris} style={{width:"100%",padding:"10px",borderRadius:10,border:"1.5px dashed #cbd5e1",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit",marginBottom:16}}>
            + Tambah Komponen Lagi
          </button>

          <button onClick={submitPermintaan} disabled={submitting}
            style={{width:"100%",padding:"14px",borderRadius:10,border:"none",
              background:submitting?"#94a3b8":accent,
              color:"#fff",fontSize:15,fontWeight:700,cursor:submitting?"default":"pointer",fontFamily:"inherit",marginBottom:20}}>
            {submitting?"Mengirim...":"Kirim Permintaan"}
          </button>
        </>
      )}
      </>
      )}
      </>
      )}

      {jenisTab==="HUTANG"?(
        <>
          <div style={{height:1,background:"#f1f5f9",margin:"4px 0 16px"}}/>
          <Lbl>Hutang Divisi ({divisi})</Lbl>
          <div style={{fontSize:11.5,color:WARNA.redup,marginBottom:12}}>Sisa permintaan yang belum sepenuhnya dipenuhi Gudang - dicicil otomatis sampai lunas.</div>
          {errHutang&&<div style={{fontSize:11.5,color:"#b91c1c",background:"#fef2f2",border:"1px solid #fecaca",borderRadius:8,padding:"8px 10px",marginBottom:10}}>Gagal memuat hutang ({errHutang}). {hutangList.length?"Yang tampil mungkin belum terbaru.":""} Buka ulang tab ini; kalau tetap gagal, laporkan ke admin.</div>}
          {!(errHutang&&hutangList.length===0)&&<HutangBlock hutangList={hutangList} loading={loadingHutang} accent={accent} confirmingId={confirmingId} konfirmasiDiambil={konfirmasiDiambil} fmtDateTime={fmtDateTime}/>}
        </>
      ):(
      <>
      <div style={{height:1,background:"#f1f5f9",margin:"4px 0 16px"}}/>

      <Lbl>Riwayat Permintaan Divisi ({jenisTab})</Lbl>
      <input type="date" value={tanggal} onChange={(e:any)=>setTanggal(e.target.value)}
        style={{width:"100%",padding:"10px 12px",borderRadius:10,border:"1.5px solid #cbd5e1",fontSize:14,fontWeight:600,color:"#0f172a",background:"#fff",fontFamily:"inherit",marginBottom:12}}/>
      {errRiwayat&&<div style={{fontSize:11.5,color:"#b91c1c",background:"#fef2f2",border:"1px solid #fecaca",borderRadius:8,padding:"8px 10px",marginBottom:10}}>Gagal memuat riwayat ({errRiwayat}). {riwayat.length?"Yang tampil mungkin belum terbaru.":""} Ganti tanggal/tab atau buka ulang; kalau tetap gagal, laporkan ke admin.</div>}
      {loadingRiwayat?(
        <div style={{textAlign:"center" as const,padding:30,color:WARNA.redup,fontSize:13}}>Memuat...</div>
      ):riwayat.length===0?(errRiwayat?null:
        <EmptyState variant="box-paper" title={`Belum ada permintaan ${jenisTab}`}
          description="Permintaan dari divisi ini akan muncul di sini."/>
      ):(
        <div style={{display:"flex",flexDirection:"column" as const,gap:10}}>
          {riwayat.map((r:any)=>(
            <div key={r.id} ref={el=>{cardRefs.current[r.id]=el;}}>
            <Card style={{padding:"14px 16px",...(highlightIds.has(r.id)?{border:"2px solid #f97316",boxShadow:"0 0 0 3px #fed7aa66"}:{})}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
                <div>
                  <div style={{fontWeight:800,fontSize:13,color:"#0f172a"}}>{r.proyek||"-"} · {r.panel_nama||"-"}</div>
                  <div style={{fontSize:10.5,color:WARNA.redup}}>{r.wo_number||"-"}</div>
                </div>
                <span style={{fontSize:10.5,fontWeight:600,color:WARNA.redup,whiteSpace:"nowrap" as const}}>{fmtDateTime(r.created_at)}</span>
              </div>
              {/* PENYATUAN PENUH (3 Sep 2026) - dulu 2 blok terpisah (BBMB ada tombol konfirmasi
                  diambil, BBMU cuma badge status). Sekarang 1 blok yang sama buat keduanya -
                  konfirmasi "sudah diambil" berlaku BBMU juga, bukan BBMB doang. */}
              <div style={{display:"flex",flexDirection:"column" as const,gap:6}}>
                {/* (18 Okt 2026) kepala tanpa satu pun item -> keterangan, bukan kartu kosong (aturan sama Rekap & K15) */}
                {(r.items||[]).length===0&&sudahCukupUmurTanpaRincian(r.created_at)&&(
                  <div style={{background:"#fffbeb",border:"1px solid #fcd34d",borderRadius:8,padding:"6px 10px",fontSize:11.5,color:"#92400e",fontWeight:700}}>
                    ⚠️ Permintaan tanpa rincian ({penyebabTanpaRincian(r.created_at)}) · #{r.id}
                  </div>
                )}
                {(r.items||[]).map((it:any)=>(
                  <div key={it.id} style={{background:"#f8fafc",borderRadius:8,padding:"6px 10px"}}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                      <span style={{fontSize:12.5,fontWeight:600,color:"#334155",flex:1,minWidth:0}}>{it.nama_komponen} <span style={{color:"#64748b",fontWeight:500}}>×{it.qty}{it.satuan?` ${it.satuan}`:""}</span><BarisMerk it={it} ringan/></span>
                      {/* REVISI (2 Sep 2026) - badge dulu macet di "Disiapkan" walau sudah_diambil
                          udah true (baris "Sudah diambil oleh..." di bawah cuma nambah, badge
                          atas gak ikut ganti). Sekarang badge nunjukin status TERKINI - begitu
                          sudah_diambil, badge BERUBAH jadi "Sudah Diambil" (gantiin, bukan numpuk). */}
                      {(()=>{
                        const badgeLabel=it.sudah_diambil?"✓ Sudah Diambil":(STATUS_LABEL[it.status]||it.status);
                        const badgeColor=it.sudah_diambil?"#0369a1":STATUS_COLOR[it.status];
                        return(
                          <span style={{background:badgeColor+"18",color:badgeColor,
                            borderRadius:20,padding:"2px 9px",fontSize:10,fontWeight:700,whiteSpace:"nowrap" as const}}>
                            {badgeLabel}
                          </span>
                        );
                      })()}
                    </div>
                    {it.status==="submit"&&!it.sudah_diambil&&(
                      <button onClick={()=>konfirmasiDiambil(it.id)} disabled={confirmingId===it.id}
                        style={{width:"100%",marginTop:6,padding:"7px",borderRadius:7,border:"none",
                          background:confirmingId===it.id?"#94a3b8":accent,color:"#fff",fontWeight:700,fontSize:11,
                          cursor:confirmingId===it.id?"default":"pointer",fontFamily:"inherit"}}>
                        {confirmingId===it.id?"Menyimpan...":"Konfirmasi Sudah Diambil"}
                      </button>
                    )}
                    {it.sudah_diambil&&(
                      <div style={{marginTop:6,fontSize:10.5,color:"#16a34a",fontWeight:700}}>
                        ✓ Sudah diambil oleh {it.diambil_oleh||"-"} — {fmtDateTime(it.diambil_at)}
                      </div>
                    )}
                  </div>
                ))}
                {(r.items||[]).some((it:any)=>(it.status==="reject"||it.status==="ditolak_admin")&&it.catatan_reject)&&(
                  <div style={{fontSize:11,color:"#dc2626",marginTop:2}}>
                    {(r.items||[]).filter((it:any)=>(it.status==="reject"||it.status==="ditolak_admin")&&it.catatan_reject).map((it:any)=>(
                      <div key={it.id}>⚠ {it.nama_komponen}: {it.catatan_reject}</div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}

// ── Blok list Hutang (5 Sep 2026, sisi Operator - read-only) ─────────────────────────────
function HutangBlock({hutangList,loading,accent,confirmingId,konfirmasiDiambil,fmtDateTime}:{
  hutangList:any[];loading:boolean;accent:string;confirmingId:number|null;
  konfirmasiDiambil:(id:number)=>void;fmtDateTime:(d:string)=>string;
}){
  if(loading)return<div style={{textAlign:"center" as const,padding:30,color:WARNA.redup,fontSize:13}}>Memuat...</div>;
  if(hutangList.length===0)return<EmptyState variant="box-paper" title="Tidak ada Hutang"
    description="Hutang muncul otomatis kalau Gudang cuma bisa penuhi sebagian permintaan. Belum ada untuk divisi ini."/>;
  return(
    <div style={{display:"flex",flexDirection:"column" as const,gap:10}}>
      {hutangList.map((it:any)=>{
        const badgeLabel=it.sudah_diambil?"✓ Sudah Diambil":(STATUS_LABEL[it.status]||it.status);
        const badgeColor=it.sudah_diambil?"#0369a1":STATUS_COLOR[it.status];
        return(
          <Card key={it.id} style={{padding:"14px 16px",borderColor:"#fecaca"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
              <div style={{minWidth:0}}>
                <div style={{fontWeight:800,fontSize:13,color:"#0f172a"}}>{it.perm?.proyek||"-"} · {it.perm?.panel_nama||"-"}</div>
                <div style={{fontSize:10.5,color:WARNA.redup}}>{it.perm?.wo_number||"-"} · diminta oleh {it.perm?.operator_nama||"-"}</div>
              </div>
              <span style={{fontSize:10.5,fontWeight:600,color:WARNA.redup,whiteSpace:"nowrap" as const}}>{fmtDateTime(it.updated_at||it.perm?.created_at)}</span>
            </div>
            <div style={{background:"#fef2f2",borderRadius:8,padding:"6px 10px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                <span style={{fontSize:12.5,fontWeight:600,color:"#334155",flex:1,minWidth:0}}>
                  {it.nama_komponen} <span style={{color:"#dc2626",fontWeight:700}}>Hutang ×{it.qty}{it.satuan?` ${it.satuan}`:""}</span>
                  {it.qty_diminta_awal&&<span style={{color:WARNA.redup,fontWeight:500}}> (dari {it.qty_diminta_awal})</span>}
                </span>
                <span style={{background:badgeColor+"18",color:badgeColor,borderRadius:20,padding:"2px 9px",fontSize:10,fontWeight:700,whiteSpace:"nowrap" as const}}>{badgeLabel}</span>
              </div>
              {it.status==="submit"&&!it.sudah_diambil&&(
                <button onClick={()=>konfirmasiDiambil(it.id)} disabled={confirmingId===it.id}
                  style={{width:"100%",marginTop:6,padding:"7px",borderRadius:7,border:"none",
                    background:confirmingId===it.id?"#94a3b8":accent,color:"#fff",fontWeight:700,fontSize:11,
                    cursor:confirmingId===it.id?"default":"pointer",fontFamily:"inherit"}}>
                  {confirmingId===it.id?"Menyimpan...":"Konfirmasi Sudah Diambil"}
                </button>
              )}
              {it.sudah_diambil&&(
                <div style={{marginTop:6,fontSize:10.5,color:"#16a34a",fontWeight:700}}>
                  ✓ Sudah diambil oleh {it.diambil_oleh||"-"} — {fmtDateTime(it.diambil_at)}
                </div>
              )}
              {it.status==="reject"&&it.catatan_reject&&(
                <div style={{marginTop:6,fontSize:11,color:"#dc2626"}}>⚠ {it.catatan_reject}</div>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

// KoreksiBlock (UI approval per-divisi) DIHAPUS (13 Sep 2026) - lihat komentar di atas type Jenis.
