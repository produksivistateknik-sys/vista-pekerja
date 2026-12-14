import { useState } from "react";
import { WARNA } from "../../lib/warnaTema";
import { KoneksiBadge } from "../ui/Primitives";
import { useStatusGudang } from "../../lib/useStatusGudang";
import { LembarJadwalGudang } from "./LembarJadwalGudang";
import { ubahKunciManual, KONFIRMASI_KUNCI } from "../../lib/kunciGudangManual";

export { SectionCard, EmptyState, DatePickerField } from "../ui/Primitives";

// ─────────────────────────────────────────────────────────────────────────────
// KOMPONEN UI REUSABLE - KHUSUS divisi Gudang (5 tab: Permintaan/Tarik/Database/
// Progress/Riwayat). Dipisah dari GudangHome.tsx biar bisa dipakai ulang di tiap
// tab tanpa copy-paste style manual. GudangHeader/SegmentedControl tetap di sini
// (Gudang-spesifik) - SectionCard/EmptyState (14 Agu 2026) dipindah ke
// ui/Primitives.tsx karena sekarang dipakai juga di form Permintaan operator
// (semua divisi), di-re-export di sini biar import lama (./gudang/GudangUI)
// tetap jalan tanpa ubah tiap file tab Gudang satu-satu.
// ─────────────────────────────────────────────────────────────────────────────

// ── HEADER (Gudang-only, ganti header global App.tsx yang dilewati khusus buat divisi ini) ──
export function GudangHeader({subtitle,notifCount,onBellClick,onLogout,adminName}:{
  subtitle:string;notifCount:number;onBellClick:()=>void;onLogout:()=>void;adminName:string;
}){
  return(
    <div style={{background:"#fff",borderBottom:"1.5px solid #e2e8f0",padding:"10px 16px",
      paddingTop:"max(10px, env(safe-area-inset-top))",flexShrink:0,boxShadow:"0 1px 4px #00000008"}}>
      <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:10}}>
        <div style={{minWidth:0}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <span style={{fontSize:19}}>⚡</span>
            <span style={{fontWeight:800,fontSize:17,color:"#0f172a",letterSpacing:-.2}}>PROSES PRODUKSI</span>
          </div>
          <div style={{fontSize:12,color:WARNA.redup,marginTop:2,marginLeft:27}}>{subtitle}</div>
        </div>
        <button onClick={onBellClick} title="Notifikasi" style={{position:"relative",flexShrink:0,width:38,height:38,
          border:"1px solid #e2e8f0",borderRadius:10,background:"#f8fafc",display:"flex",
          alignItems:"center",justifyContent:"center",cursor:"pointer",fontSize:16,color:"#64748b"}}>
          🔔
          {notifCount>0&&<span style={{position:"absolute",top:6,right:7,width:8,height:8,
            borderRadius:"50%",background:"#f97316",border:"1.5px solid #fff"}}/>}
        </button>
      </div>
      <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap" as const,rowGap:6,marginTop:10}}>
        <KoneksiBadge/>
        <span style={{display:"inline-flex",alignItems:"center",gap:4,background:"#eff6ff",color:WARNA.aksenTeks,
          border:"1px solid #0369a130",borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:700}}>🚚 Gudang</span>
        <div style={{flex:1}}/>
        {/* (14 Des 2026) kelompok tombol kanan TIDAK terpecah: di layar sempit (<412px, sejak gembok 44px + tombol Jadwal)
            seluruh kelompok turun utuh ke baris kedua rata kanan, bukan "Keluar" sendirian. */}
        <div style={{display:"flex",alignItems:"center",gap:6,flexShrink:0,marginLeft:"auto"}}>
        <LockIconButton adminName={adminName}/>
        <button onClick={()=>window.location.reload()} title="Refresh" style={{width:34,height:34,
          border:"1px solid #e2e8f0",borderRadius:8,background:"#f8fafc",display:"flex",alignItems:"center",
          justifyContent:"center",cursor:"pointer",fontSize:13,color:"#64748b"}}>🔄</button>
        <button onClick={onLogout} style={{display:"flex",alignItems:"center",gap:5,background:"#fef2f2",
          border:"1.5px solid #fecaca",color:"#dc2626",borderRadius:8,padding:"8px 12px",cursor:"pointer",
          fontSize:12,fontWeight:700,fontFamily:"inherit"}}>
          <span>⏻</span> Keluar
        </button>
        </div>
      </div>
    </div>
  );
}

// ── SEGMENTED CONTROL (icon-in-circle + underline di opsi aktif) ─────────────
// `dot` opsional per opsi (2 Sep 2026) - titik merah kecil di pojok icon, dipakai buat notifikasi
// "belum dibaca" (mis. tab BBMB/BBMU di PermintaanGudangTab) - generik, gak spesifik ke 1 fitur.
// `badge` opsional (5 Sep 2026, fitur Hutang) - angka bulat merah di pojok icon (beda dari `dot`
// yang cuma titik biner) - dipakai buat "jumlah item outstanding" (mis. subtab HUTANG), cuma
// tampil kalau >0. Kalau keduanya di-set, `badge` menang (dot gak dirender bareng).
export function SegmentedControl<T extends string>({options,value,onChange}:{
  options:{key:T;label:string;icon:string;dot?:boolean;badge?:number}[];value:T;onChange:(k:T)=>void;
}){
  return(
    <div style={{display:"flex",gap:6,marginBottom:14,background:"#f1f5f9",borderRadius:14,padding:4}}>
      {options.map(o=>{
        const active=value===o.key;
        return(
          <button key={o.key} onClick={()=>onChange(o.key)} style={{flex:1,display:"flex",alignItems:"center",
            justifyContent:"center",gap:7,padding:"8px 6px",border:"none",
            borderBottom:active?`3px solid ${WARNA.aksen}`:"3px solid transparent",borderRadius:"10px 10px 0 0",
            cursor:"pointer",fontFamily:"inherit",background:active?"#eff6ff":"transparent",
            color:active?WARNA.aksenTeks:"#64748b",transition:"all .15s"}}>
            <span style={{width:22,height:22,borderRadius:"50%",background:"#fff",display:"flex",
              alignItems:"center",justifyContent:"center",fontSize:12,flexShrink:0,position:"relative",
              boxShadow:active?"0 1px 3px rgba(0,0,0,0.1)":"none"}}>
              {o.icon}
              {o.badge?o.badge>0&&<span style={{position:"absolute",top:-6,right:-6,minWidth:16,height:16,borderRadius:8,
                background:"#dc2626",border:"1.5px solid #fff",color:"#fff",fontSize:9,fontWeight:800,
                display:"flex",alignItems:"center",justifyContent:"center",padding:"0 3px"}}>{o.badge}</span>
                :(o.dot&&<span style={{position:"absolute",top:-2,right:-2,width:8,height:8,borderRadius:"50%",background:"#dc2626",border:"1.5px solid #fff"}}/>)}
            </span>
            <span style={{fontWeight:700,fontSize:12.5}}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ── LOCK/UNLOCK PERMINTAAN (2 Sep 2026, jadi icon 3 Sep 2026) ─────────────────
// Gudang bisa "tutup" penerimaan permintaan baru dari operator - baca/tulis gudang_lock_status
// (1 baris, id=1). Realtime supaya kalau di-toggle dari 1 device Gudang, device Gudang lain yang
// kebetulan login bareng ikut ke-update tampilannya juga (bukan cuma operator).
// REVISI (3 Sep 2026) - dulu card besar terpisah di body GudangHome, sekarang icon kecil di header
// (sebelah tombol refresh) - logic fetch/realtime/toggle/confirm sama persis, cuma tampilannya.
// (14 Des 2026, jadwal otomatis tahap 2) status dari useStatusGudang (satu sumber dgn layar operator). Mode Manual: ketuk gembok
// = perilaku lama (konfirmasi hanya saat mengunci), kini galat diperiksa. Mode Otomatis: ketuk gembok membuka lembar pengaturan.
// Tombol "Jadwal" (penanda Manual/Otomatis di dalamnya) membuka lembar yang sama di kedua mode. Ukuran 44px (target sentuh).
function LockIconButton({adminName}:{adminName:string}){
  const st=useStatusGudang();
  const[loading,setLoading]=useState(false);
  const[lembar,setLembar]=useState(false);
  const s=st.status;
  const locked=s?!s.terbuka:null;
  const otomatis=s?.mode==="otomatis"&&!s.cadangan;

  const toggle=async()=>{
    if(!s||otomatis){setLembar(true);return;} // belum termuat/galat -> lembar menampilkan pesan & "Coba lagi"
    const next=!locked;
    if(next&&!window.confirm(KONFIRMASI_KUNCI))return;
    setLoading(true);
    let galat:string|null;
    try{galat=await ubahKunciManual(next,adminName,!s.cadangan);}
    catch(e){console.error("[Gudang] ubah kunci melempar:",e);galat="Gagal mengubah kunci gudang - periksa sinyal lalu coba lagi.";}
    finally{setLoading(false);}
    if(galat){alert(galat);st.segarkan();return;} // segarkan: mis. mode sudah diubah perangkat lain
    st.segarkan();
  };

  const judul=!s?(st.galat||"Memuat status gudang…")
    :`Permintaan ${locked?"Terkunci":"Terbuka"}${otomatis?" (otomatis) - ketuk untuk pengaturan":` - ketuk untuk ${locked?"buka":"kunci"}`}`;
  return(
    <>
      <button onClick={toggle} disabled={loading} title={judul} aria-label={judul}
        style={{width:44,height:44,flexShrink:0,border:`1px solid ${locked==null?"#e2e8f0":locked?"#fecaca":"#bbf7d0"}`,borderRadius:10,
          background:locked==null?"#f8fafc":locked?"#fef2f2":"#f0fdf4",display:"flex",alignItems:"center",justifyContent:"center",
          cursor:loading?"default":"pointer",fontSize:17,color:locked==null?"#64748b":locked?"#dc2626":"#16a34a"}}>
        {locked==null?<span style={{fontSize:14,fontWeight:800}}>{st.galat?"!":"…"}</span>:<i className={`ti ti-lock${locked?"":"-open"}`}/>}
      </button>
      <button onClick={()=>setLembar(true)} title="Pengaturan buka/tutup gudang" aria-haspopup="dialog"
        aria-label={`Pengaturan buka/tutup gudang, mode ${otomatis?"Otomatis":"Manual"}`}
        style={{height:44,flexShrink:0,border:"1px solid #e2e8f0",borderRadius:10,background:"#f8fafc",padding:"0 7px",cursor:"pointer",
          display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:1,fontFamily:"inherit"}}>
        <span style={{fontSize:12,fontWeight:800,color:"#334155"}}>Jadwal</span>
        <span style={{fontSize:10,fontWeight:800,borderRadius:20,padding:"0 6px",
          background:otomatis?"#dbeafe":"#f1f5f9",color:otomatis?WARNA.aksenTeks:"#475569"}}>{otomatis?"Otomatis":"Manual"}</span>
      </button>
      {lembar&&<LembarJadwalGudang st={st} adminName={adminName} onTutup={()=>setLembar(false)}/>}
    </>
  );
}
