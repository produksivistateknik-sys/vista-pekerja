import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import type { HasilStatusGudang } from "../../lib/useStatusGudang";
import { ubahKunciManual, KONFIRMASI_KUNCI } from "../../lib/kunciGudangManual";
import {
  HARI_PENDEK, namaHari, menitKeJam, dariBarisTabel, keArgumenRpc, kunciJadwal, validasiJadwal, segmenHari, ringkasHari,
  rentangBaru, salinHari, opsiMenit, terbukaMenurutJadwal, teksBannerLembar, jadwalKosong, hariIsoWib, MAKS_RENTANG_PER_HARI,
  type JadwalMinggu, type Rentang,
} from "../../lib/statusGudang";

// ─────────────────────────────────────────────────────────────────────────────
// LEMBAR "Pengaturan buka/tutup gudang" (14 Des 2026, tahap 2 jadwal otomatis) - dibuka dari tombol "Jadwal" di header Gudang
// (dan dari gembok saat mode Otomatis). Status/mode dari useStatusGudang (satu sumber dgn gembok & layar operator).
//  - Manual: tombol besar Buka/Tutup (menulis gudang_lock_status.is_locked, sama dgn gembok lama), jadwal tidak dipakai.
//  - Otomatis: atur rentang BUKA per hari (langkah 30 menit, sampai 24.00) lalu "Simpan jadwal" = SATU panggilan
//    atur_jadwal_gudang (server memvalidasi ulang; pesan galat server ditampilkan apa adanya).
//  - Pindah ke Otomatis lewat konfirmasi; pindah ke Manual langsung (status saat itu dipertahankan server).
// Warna: variabel CSS sendiri + prefers-color-scheme (aplikasi belum punya tema gelap; tanpa ini <select> ikut gelap di HP
// mode gelap karena index.css memasang color-scheme "light dark").
// ─────────────────────────────────────────────────────────────────────────────

const CSS = `
.ljg{--bg:#fff;--fg:#12306b;--mut:#5a6a89;--ln:#e3eaf6;--soft:#f1f5f9;--acT:#1b57c0;--acL:#dbeafe;
  --okBg:#dcfce7;--okFg:#166534;--noBg:#fee2e2;--noFg:#991b1b;--segBuka:#15803d;--segBukaFg:#fff;--segTutup:#fecdd3;--segTutupFg:#9f1239;
  --warnBg:#fef3c7;--warnFg:#92400e;color-scheme:light;color:var(--fg);font-size:14px;line-height:1.4;letter-spacing:0;text-align:left}
@media (prefers-color-scheme:dark){.ljg{--bg:#111827;--fg:#e5edff;--mut:#a5b4cf;--ln:#2a3a52;--soft:#1b2638;--acT:#9cc2ff;--acL:#1e3a66;
  --okBg:#14532d;--okFg:#dcfce7;--noBg:#5b1d1d;--noFg:#fee2e2;--segBuka:#15803d;--segBukaFg:#fff;--segTutup:#7f1d3a;--segTutupFg:#fecdd3;
  --warnBg:#4a3410;--warnFg:#fde68a;color-scheme:dark}}
.ljg-latar{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9998;display:flex;align-items:flex-end;justify-content:center}
.ljg-lembar{width:100%;max-width:560px;max-height:92dvh;overflow-y:auto;overflow-x:hidden;background:var(--bg);border-radius:18px 18px 0 0;
  padding:8px 14px calc(16px + env(safe-area-inset-bottom));box-shadow:0 -8px 30px rgba(0,0,0,.25);box-sizing:border-box}
.ljg *{box-sizing:border-box}
.ljg button,.ljg select{font-family:inherit;font-size:14px}
.ljg-btn{min-height:44px;border-radius:10px;border:1.5px solid var(--ln);background:var(--soft);color:var(--fg);font-weight:700;cursor:pointer;padding:0 12px}
.ljg-btn:disabled{opacity:.7;cursor:default}
.ljg-utama{background:#1f6fe5;border-color:#1f6fe5;color:#fff}
.ljg-bahaya{background:#dc2626;border-color:#dc2626;color:#fff}
.ljg-hijau{background:#15803d;border-color:#15803d;color:#fff}
.ljg-sel{height:44px;flex:1;min-width:0;border-radius:10px;border:1.5px solid var(--ln);background:var(--soft);color:var(--fg);padding:0 8px;font-weight:700}
.ljg-chip{min-height:44px;min-width:0;border-radius:10px;border:1.5px solid var(--ln);background:var(--soft);color:var(--fg);font-weight:800;cursor:pointer;padding:0}
.ljg-chip[aria-pressed=true]{background:var(--acL);border-color:var(--acT);color:var(--acT)}
.ljg-btn:focus-visible,.ljg-chip:focus-visible,.ljg-sel:focus-visible,.ljg-seg:focus-visible{outline:2px solid var(--acT);outline-offset:2px}
.ljg-mut{color:var(--mut);font-size:12.5px}
`;

const SALIN_SEN_JUM=[1,2,3,4,5];
const SEMUA_HARI=[1,2,3,4,5,6,7];

// Panggilan RPC yg MELEMPAR (bukan mengembalikan error) diubah jadi {error} - tombol tidak tertahan di "Menyimpan…".
async function rpcAman(fn:()=>PromiseLike<{data:unknown;error:{message:string}|null}>):Promise<{data:unknown;error:{message:string}|null}>{
  try{return await fn();}
  catch(e){console.error("[Gudang] RPC melempar:",e);return{data:null,error:{message:"Gagal menghubungi server - periksa sinyal lalu coba lagi."}};}
}

// Jadwal dibaca LANGSUNG dari tabel gudang_jadwal (maks 6 rentang x 7 hari = 42 baris; range eksplisit tetap dipasang).
async function bacaJadwal():Promise<{jadwal:JadwalMinggu|null;galat:string|null}>{
  const{data,error}=await supabase.from("gudang_jadwal").select("hari,mulai_menit,selesai_menit")
    .order("hari").order("mulai_menit").range(0,199);
  if(error){console.error("[Gudang] baca jadwal gagal:",error);return{jadwal:null,galat:"Jadwal gagal dimuat: "+error.message};}
  return{jadwal:dariBarisTabel(data||[]),galat:null};
}

export function LembarJadwalGudang({st,adminName,onTutup}:{st:HasilStatusGudang;adminName:string;onTutup:()=>void}){
  const s=st.status;
  const fiturJadwal=!!s&&!s.cadangan; // RPC tersedia di server
  const[jadwal,setJadwal]=useState<JadwalMinggu>(jadwalKosong());
  const[kunciTersimpan,setKunciTersimpan]=useState<string|null>(null); // null = belum termuat
  const[tersimpan,setTersimpan]=useState<JadwalMinggu>(jadwalKosong());
  const[galatJadwal,setGalatJadwal]=useState<string|null>(null);
  const[jadwalLain,setJadwalLain]=useState<JadwalMinggu|null>(null); // diubah perangkat lain saat ada suntingan belum disimpan
  const[hari,setHari]=useState<number>(()=>hariIsoWib(st.jamServerMs));
  const[sibuk,setSibuk]=useState<null|"mode"|"kunci"|"simpan">(null);
  const[pesanAksi,setPesanAksi]=useState<{teks:string;jenis:"galat"|"ok"}|null>(null);
  // null = tertutup; buka = pratinjau "Sekarang gudang akan BUKA/TUTUP" (dihitung saat tombol ditekan; null = belum bisa)
  const[konfirmasi,setKonfirmasi]=useState<{buka:boolean|null}|null>(null);
  const berubah=kunciTersimpan!=null&&kunciJadwal(jadwal)!==kunciTersimpan;
  const berubahRef=useRef(false);
  const kunciTersimpanRef=useRef<string|null>(null);
  // Nomor urut baca jadwal: hasil baca yg dimulai sebelum simpan selesai dibuang (bisa berisi jadwal SEBELUM disimpan).
  const nomorBacaRef=useRef(0);
  useEffect(()=>{berubahRef.current=berubah;kunciTersimpanRef.current=kunciTersimpan;},[berubah,kunciTersimpan]);

  const terimaJadwal=useCallback((h:{jadwal:JadwalMinggu|null;galat:string|null},paksa:boolean)=>{
    if(!h.jadwal){setGalatJadwal(h.galat);return;}
    const j=h.jadwal,k=kunciJadwal(j);
    setGalatJadwal(null);
    if(!paksa&&berubahRef.current){ // ada suntingan belum disimpan - jangan ditimpa diam-diam
      if(k!==kunciTersimpanRef.current)setJadwalLain(j);
      return;
    }
    setJadwal(j);setTersimpan(j);setKunciTersimpan(k);setJadwalLain(null);
  },[]);
  const muatJadwal=(paksa:boolean)=>{const n=++nomorBacaRef.current;void bacaJadwal().then(h=>{if(n===nomorBacaRef.current)terimaJadwal(h,paksa);});};
  // Muat saat dibuka & tiap event realtime gudang_lock_status (atur_jadwal_gudang menyentuh baris itu) - st.versi.
  useEffect(()=>{
    if(!fiturJadwal)return;
    let batal=false;
    const n=++nomorBacaRef.current;
    void bacaJadwal().then(h=>{if(!batal&&n===nomorBacaRef.current)terimaJadwal(h,false);});
    return()=>{batal=true;};
  },[fiturJadwal,st.versi,terimaJadwal]);

  // Fokus (aksesibilitas): masuk ke lembar saat dibuka, kembali ke tombol pemicu saat ditutup; "Batal" saat konfirmasi muncul.
  const tombolTutupRef=useRef<HTMLButtonElement>(null);
  const tombolBatalRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const pemicu=document.activeElement as HTMLElement|null;
    tombolTutupRef.current?.focus();
    return()=>{pemicu?.focus?.();};
  },[]);
  useEffect(()=>{if(konfirmasi)tombolBatalRef.current?.focus();},[konfirmasi]);
  const tutup=useCallback(()=>{
    if(berubahRef.current&&!window.confirm("Perubahan jadwal belum disimpan. Tutup tanpa menyimpan?"))return;
    onTutup();
  },[onTutup]);
  useEffect(()=>{
    const esc=(e:KeyboardEvent)=>{if(e.key==="Escape"){if(konfirmasi)setKonfirmasi(null);else tutup();}};
    window.addEventListener("keydown",esc);
    return()=>window.removeEventListener("keydown",esc);
  },[tutup,konfirmasi]);

  const hariBerubah=(h:number)=>kunciJadwal({...jadwalKosong(),[h]:jadwal[h]})!==kunciJadwal({...jadwalKosong(),[h]:tersimpan[h]});
  const galatValidasi=useMemo(()=>validasiJadwal(jadwal),[jadwal]);
  const daftarHari=jadwal[hari]??[];
  const ringkas=ringkasHari(daftarHari);
  const segmen=segmenHari(daftarHari);

  const ubahHari=(h:number,daftar:Rentang[])=>{setJadwal(j=>({...j,[h]:daftar}));setPesanAksi(null);};
  const ubahRentang=(i:number,p:Partial<Rentang>)=>ubahHari(hari,daftarHari.map((r,k)=>k===i?{...r,...p}:r));

  const pindahMode=async(mode:"manual"|"otomatis")=>{
    setKonfirmasi(null);setSibuk("mode");setPesanAksi(null);
    const{data,error}=await rpcAman(()=>supabase.rpc("atur_mode_gudang",{p_mode:mode,p_oleh:adminName}));
    setSibuk(null);
    if(error){console.error("[Gudang] atur_mode_gudang gagal:",error);setPesanAksi({teks:error.message||"Gagal mengubah mode gudang.",jenis:"galat"});return;}
    st.terapkan(data);
    setPesanAksi({teks:mode==="otomatis"?"Mode Otomatis aktif - gudang mengikuti jadwal.":"Mode Manual aktif - buka/tutup lewat tombol.",jenis:"ok"});
  };
  const ubahKunci=async(kunci:boolean)=>{
    if(kunci&&!window.confirm(KONFIRMASI_KUNCI))return;
    setSibuk("kunci");setPesanAksi(null);
    let g:string|null;
    try{g=await ubahKunciManual(kunci,adminName,!s?.cadangan);}
    catch(e){console.error("[Gudang] ubah kunci melempar:",e);g="Gagal mengubah kunci gudang - periksa sinyal lalu coba lagi.";}
    setSibuk(null);
    if(g){setPesanAksi({teks:g,jenis:"galat"});st.segarkan();return;} // segarkan: mis. mode sudah diubah perangkat lain
    st.segarkan();
  };
  const simpan=async()=>{
    if(galatValidasi.length){setPesanAksi({teks:galatValidasi[0],jenis:"galat"});return;}
    setSibuk("simpan");setPesanAksi(null);nomorBacaRef.current++;
    const kirim=jadwal;
    const{data,error}=await rpcAman(()=>supabase.rpc("atur_jadwal_gudang",{p_jadwal:keArgumenRpc(kirim),p_oleh:adminName}));
    setSibuk(null);nomorBacaRef.current++;
    if(error){console.error("[Gudang] atur_jadwal_gudang gagal:",error);setPesanAksi({teks:error.message||"Gagal menyimpan jadwal.",jenis:"galat"});return;}
    setTersimpan(kirim);setKunciTersimpan(kunciJadwal(kirim));setJadwalLain(null);
    st.terapkan(data);
    setPesanAksi({teks:"Jadwal tersimpan.",jenis:"ok"});
  };

  const otomatis=s?.mode==="otomatis";
  const tambah=rentangBaru(daftarHari);

  return(
    <div className="ljg ljg-latar" onClick={tutup}>
      <style>{CSS}</style>
      <div className="ljg-lembar" role="dialog" aria-modal="true" aria-labelledby="ljg-judul" onClick={e=>e.stopPropagation()}>
        <div style={{width:36,height:4,borderRadius:99,background:"var(--ln)",margin:"6px auto 8px"}}/>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
          <div id="ljg-judul" style={{flex:1,minWidth:0,fontSize:16,fontWeight:800}}>Pengaturan buka/tutup gudang</div>
          <button ref={tombolTutupRef} className="ljg-btn" onClick={tutup} aria-label="Tutup" style={{width:44,padding:0,fontSize:18}}>✕</button>
        </div>

        {/* Banner status sekarang */}
        <div role="status" style={{borderRadius:12,padding:"10px 12px",marginBottom:12,fontWeight:800,fontSize:14,
          background:!s?"var(--soft)":s.terbuka?"var(--okBg)":"var(--noBg)",color:!s?"var(--mut)":s.terbuka?"var(--okFg)":"var(--noFg)"}}>
          {!s&&st.memuat?"Memuat status gudang…":teksBannerLembar(s,st.jamServerMs)}
        </div>
        {st.galat&&(
          <div role="alert" style={{borderRadius:10,padding:"8px 12px",marginBottom:12,background:"var(--warnBg)",color:"var(--warnFg)",fontSize:12.5,fontWeight:600,overflowWrap:"anywhere",
            display:"flex",alignItems:"center",gap:8}}>
            <span style={{flex:1,minWidth:0}}>{st.galat}</span>
            <button className="ljg-btn" onClick={st.segarkan} style={{flexShrink:0}}>Coba lagi</button>
          </div>
        )}

        {s&&!fiturJadwal&&(
          <div className="ljg-mut" style={{marginBottom:12}}>Jadwal otomatis belum aktif di server - hanya buka/tutup manual yang tersedia.</div>
        )}

        {/* Segmented Manual | Otomatis */}
        {fiturJadwal&&(
          <div role="group" aria-label="Mode gudang" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:4,padding:4,borderRadius:12,background:"var(--soft)",marginBottom:12}}>
            {(["manual","otomatis"] as const).map(m=>{
              const aktif=s?.mode===m;
              return(
                <button key={m} className="ljg-seg" aria-pressed={aktif} disabled={sibuk!=null}
                  onClick={()=>{if(aktif)return;if(m==="otomatis")setKonfirmasi({buka:kunciTersimpan!=null?terbukaMenurutJadwal(tersimpan,Date.now()+st.selisihMs):null});else void pindahMode("manual");}}
                  style={{minHeight:44,borderRadius:9,border:aktif?"1.5px solid var(--acT)":"1.5px solid transparent",cursor:aktif?"default":"pointer",
                    background:aktif?"var(--bg)":"transparent",color:aktif?"var(--acT)":"var(--mut)",fontWeight:800}}>
                  {sibuk==="mode"&&!aktif?"Menyimpan…":m==="manual"?"Manual":"Otomatis"}
                </button>
              );
            })}
          </div>
        )}

        {/* MODE MANUAL (juga dipakai saat RPC belum ada) */}
        {s&&(!otomatis||!fiturJadwal)&&(
          <div>
            <button className={`ljg-btn ${s.terbuka?"ljg-bahaya":"ljg-hijau"}`} disabled={sibuk!=null}
              onClick={()=>void ubahKunci(s.terbuka)} style={{width:"100%",minHeight:52,fontSize:15}}>
              {sibuk==="kunci"?"Menyimpan…":<><span aria-hidden>{s.terbuka?"🔒":"🔓"}</span> {s.terbuka?"Tutup gudang":"Buka gudang"}</>}
            </button>
            <div className="ljg-mut" style={{marginTop:8}}>
              Mode Manual: gudang buka/tutup hanya lewat tombol ini atau gembok di atas. Jadwal tidak dipakai.
            </div>
          </div>
        )}

        {/* MODE OTOMATIS: editor jadwal */}
        {s&&otomatis&&fiturJadwal&&(
          <div>
            {galatJadwal&&(
              <div role="alert" style={{borderRadius:10,padding:"8px 12px",marginBottom:10,background:"var(--noBg)",color:"var(--noFg)",fontSize:12.5,fontWeight:600,overflowWrap:"anywhere",display:"flex",gap:8,alignItems:"center"}}>
                <span style={{flex:1,minWidth:0}}>{galatJadwal}</span>
                <button className="ljg-btn" onClick={()=>muatJadwal(false)} style={{flexShrink:0}}>Coba lagi</button>
              </div>
            )}
            {jadwalLain&&(
              <div role="alert" style={{borderRadius:10,padding:"8px 12px",marginBottom:10,background:"var(--warnBg)",color:"var(--warnFg)",fontSize:12.5,fontWeight:600}}>
                Jadwal baru saja diubah di perangkat lain. Menyimpan sekarang akan menimpanya.
                <div style={{display:"flex",gap:8,marginTop:6}}>
                  <button className="ljg-btn" onClick={()=>{setJadwal(jadwalLain);setTersimpan(jadwalLain);setKunciTersimpan(kunciJadwal(jadwalLain));setJadwalLain(null);}}>
                    Pakai jadwal terbaru
                  </button>
                </div>
              </div>
            )}
            {kunciTersimpan==null&&!galatJadwal?(
              <div className="ljg-mut" style={{padding:"12px 0"}}>Memuat jadwal…</div>
            ):(
            <>
            <div role="group" aria-label="Pilih hari" style={{display:"grid",gridTemplateColumns:"repeat(7,minmax(0,1fr))",gap:4,marginBottom:12}}>
              {SEMUA_HARI.map(h=>(
                <button key={h} className="ljg-chip" aria-pressed={h===hari}
                  aria-label={namaHari(h)+(hariBerubah(h)?" (belum disimpan)":"")} onClick={()=>setHari(h)}>
                  {HARI_PENDEK[h-1]}
                  {hariBerubah(h)&&<span aria-hidden style={{display:"block",width:8,height:8,borderRadius:4,background:"#b45309",margin:"2px auto 0"}}/>}
                </button>
              ))}
            </div>

            <div style={{fontWeight:800,marginBottom:6}}>{namaHari(hari)}</div>
            {/* Garis waktu 24 jam */}
            <div aria-hidden style={{display:"flex",height:30,borderRadius:8,overflow:"hidden",border:"1px solid var(--ln)"}}>
              {segmen.map((g,i)=>(
                <div key={i} style={{width:`${(g.selesai-g.mulai)/14.4}%`,background:g.buka?"var(--segBuka)":"var(--segTutup)",
                  color:g.buka?"var(--segBukaFg)":"var(--segTutupFg)",fontSize:10.5,fontWeight:800,display:"flex",alignItems:"center",
                  justifyContent:"center",overflow:"hidden",whiteSpace:"nowrap"}}>
                  {g.selesai-g.mulai>=180?(g.buka?"BUKA":"TUTUP"):""}
                </div>
              ))}
            </div>
            <div aria-hidden style={{position:"relative",height:16,marginBottom:8}}>
              {[0,6,12,18,24].map(j=>(
                <span key={j} className="ljg-mut" style={{position:"absolute",left:`${j/24*100}%`,top:2,fontSize:10.5,
                  transform:j===0?"none":j===24?"translateX(-100%)":"translateX(-50%)"}}>{String(j).padStart(2,"0")}</span>
              ))}
            </div>
            <div style={{fontSize:12.5,marginBottom:12,lineHeight:1.5}}>
              <div><b style={{color:"var(--okFg)",background:"var(--okBg)",borderRadius:4,padding:"0 4px"}}>BUKA</b> {ringkas.buka}</div>
              <div><b style={{color:"var(--noFg)",background:"var(--noBg)",borderRadius:4,padding:"0 4px"}}>TUTUP</b> {ringkas.tutup}</div>
            </div>

            {/* Daftar rentang buka hari ini */}
            <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:10}}>
              {daftarHari.length===0&&<div className="ljg-mut">Tidak ada rentang buka - gudang TUTUP sepanjang {namaHari(hari)}.</div>}
              {daftarHari.map((r,i)=>(
                <div key={i} style={{display:"flex",alignItems:"center",gap:6}}>
                  <select className="ljg-sel" aria-label={`Mulai rentang ${i+1}`} value={r.mulai}
                    onChange={e=>ubahRentang(i,{mulai:Number(e.target.value)})}>
                    {opsiMenit("mulai",r.mulai).map(m=><option key={m} value={m}>{menitKeJam(m)}</option>)}
                  </select>
                  <span aria-hidden style={{color:"var(--mut)",fontWeight:800}}>–</span>
                  <select className="ljg-sel" aria-label={`Selesai rentang ${i+1}`} value={r.selesai}
                    onChange={e=>ubahRentang(i,{selesai:Number(e.target.value)})}>
                    {opsiMenit("selesai",r.selesai).map(m=><option key={m} value={m}>{menitKeJam(m)}</option>)}
                  </select>
                  <button className="ljg-btn" aria-label={`Hapus rentang ${menitKeJam(r.mulai)}–${menitKeJam(r.selesai)}`}
                    onClick={()=>ubahHari(hari,daftarHari.filter((_,k)=>k!==i))}
                    style={{width:44,padding:0,flexShrink:0,color:"var(--noFg)",background:"var(--noBg)",borderColor:"transparent"}}>🗑</button>
                </div>
              ))}
            </div>
            <button className="ljg-btn" disabled={!tambah} onClick={()=>{if(tambah)ubahHari(hari,[...daftarHari,tambah]);}}
              style={{width:"100%",borderStyle:"dashed",marginBottom:8}}>
              {tambah?"+ Tambah rentang buka":daftarHari.length>=MAKS_RENTANG_PER_HARI?`Maksimal ${MAKS_RENTANG_PER_HARI} rentang per hari`:"Tidak ada jam kosong lagi"}
            </button>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:12}}>
              <button className="ljg-btn" onClick={()=>{setJadwal(j=>salinHari(j,hari,SALIN_SEN_JUM.filter(h=>h!==hari)));
                setPesanAksi({teks:`Jam ${namaHari(hari)} disalin ke Senin–Jumat (belum disimpan).`,jenis:"ok"});}}>Salin ke Sen–Jum</button>
              <button className="ljg-btn" onClick={()=>{setJadwal(j=>salinHari(j,hari,SEMUA_HARI.filter(h=>h!==hari)));
                setPesanAksi({teks:`Jam ${namaHari(hari)} disalin ke semua hari (belum disimpan).`,jenis:"ok"});}}>Salin ke semua hari</button>
            </div>

            {galatValidasi.length>0&&(
              <ul role="alert" style={{margin:"0 0 10px",padding:"8px 12px 8px 28px",borderRadius:10,background:"var(--noBg)",color:"var(--noFg)",fontSize:12.5,fontWeight:600}}>
                {galatValidasi.map((g,i)=><li key={i}>{g}</li>)}
              </ul>
            )}
            <button className={`ljg-btn${berubah?" ljg-utama":""}`} disabled={!berubah||galatValidasi.length>0||sibuk!=null} onClick={()=>void simpan()}
              style={{width:"100%",minHeight:50,fontSize:15}}>
              {sibuk==="simpan"?"Menyimpan…":berubah?"Simpan jadwal":"Jadwal sudah tersimpan"}
            </button>
            </>
            )}
          </div>
        )}

        {pesanAksi&&(
          <div role={pesanAksi.jenis==="galat"?"alert":"status"} style={{marginTop:12,borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,
            background:pesanAksi.jenis==="galat"?"var(--noBg)":"var(--okBg)",color:pesanAksi.jenis==="galat"?"var(--noFg)":"var(--okFg)",overflowWrap:"anywhere"}}>
            {pesanAksi.teks}
          </div>
        )}

        {/* Konfirmasi pindah ke Otomatis */}
        {konfirmasi&&(
          <div className="ljg-latar" style={{alignItems:"center",padding:16,zIndex:9999}} onClick={e=>{e.stopPropagation();setKonfirmasi(null);}}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="ljg-konf" onClick={e=>e.stopPropagation()}
              style={{width:"100%",maxWidth:360,background:"var(--bg)",borderRadius:14,padding:16,boxShadow:"0 10px 30px rgba(0,0,0,.3)"}}>
              <div id="ljg-konf" style={{fontWeight:800,fontSize:15,marginBottom:8}}>
                {konfirmasi.buka==null?"Gudang akan BUKA/TUTUP mengikuti jadwal. Lanjutkan?"
                  :`Sekarang gudang akan ${konfirmasi.buka?"BUKA":"TUTUP"} mengikuti jadwal. Lanjutkan?`}
              </div>
              {berubah&&<div className="ljg-mut" style={{marginBottom:8}}>Perubahan jadwal yang belum disimpan tidak ikut dipakai.</div>}
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:12}}>
                <button ref={tombolBatalRef} className="ljg-btn" onClick={()=>setKonfirmasi(null)}>Batal</button>
                <button className="ljg-btn ljg-utama" onClick={()=>void pindahMode("otomatis")}>Ya, aktifkan</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
