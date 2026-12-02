import { useState, useEffect, useMemo } from "react";
import { WARNA } from "../lib/warnaTema";
import { supabase } from "../lib/supabase";
import { gabungDenganArsip, muatItemRekap, muatPermintaanTanpaRincian, kelompokRekapPerMerk, type WoRekap, type PermintaanTanpaRincian, type ItemRekap } from "../lib/rekapPermintaanArsip";
import { labelMerkGanti, TEKS_MERK_KOSONG } from "../lib/merkPermintaan";
// (2 Des 2026) merk diminta yang bukan "-" & label rekap ("Merk dipilih Gudang" bila semua permintaan tanpa merk)
const dimintaBermerk=(daftar:string[])=>daftar.filter(m=>m!==TEKS_MERK_KOSONG);
const labelMerkDiRekap=(daftar:string[])=>labelMerkGanti(dimintaBermerk(daftar)[0]??null);
import { muatKoreksiDisetujui, teksTandaKoreksi, type KoreksiPermintaan } from "../lib/koreksiPermintaan";
import { halamanCetakBerkop } from "../lib/kopSuratKonfig";
import { asetKopHtml } from "../lib/kopSuratAsetUrl";
import { EmptyState } from "./ui/Primitives";
import { fetchAllPaged } from "../lib/bacaSemua";

// ─────────────────────────────────────────────────────────────────────────────
// TAB REKAP PERMINTAAN (dalam GudangHome, khusus divisi Gudang) - 16 Sep 2026.
// Duplikasi SENGAJA dari "Rekap per Panel" di vista-teknik (PermintaanAdminTab.tsx,
// viewMode==='rekap') - dua app ini repo Git TERPISAH TOTAL (gak ada workspace/
// monorepo), jadi gak bisa import langsung, logic query/agregasi/print HARUS
// disalin PERSIS SAMA biar hasil rekap yang dilihat Gudang di sini gak pernah
// beda dari yang dilihat admin/planner di vista-teknik untuk WO yang sama.
// KALAU logic rekap di vista-teknik berubah lagi nanti, WAJIB disinkronkan ke
// sini juga secara manual.
//
// BEDA dari vista-teknik: di sana woData sudah tersedia sebagai prop (di-fetch
// App.tsx buat seluruh app). Di sini (GudangHome) gak ada woData sama sekali -
// jadi tab ini fetch work_orders+panels sendiri, query SAMA PERSIS dengan
// workOrderService.getAll() punya vista-teknik (filter is_archived false/null).
//
// READ-ONLY MURNI - gak ada tombol edit/hapus di tab ini sama sekali, cuma lihat
// + print, sesuai permintaan (Gudang cuma butuh cetak rekap, editing kalau perlu
// tetap lewat tab Permintaan/Database yang sudah ada).
// ─────────────────────────────────────────────────────────────────────────────

const DIVISI_LABEL:Record<string,string>={
  mekanik:"Mekanik",painting:"Painting",assembling:"Assembling",
  wiring_ctrl:"Wiring Control",wiring_pwr:"Wiring Power",
  qc:"QC",nameplate:"Nameplate",komponen:"QS",gudang:"Gudang", // label "Komponen"->"QS" (23 Sep 2026), key TETAP "komponen"
};


const fmtDateTime=(d:string)=>d?new Date(d).toLocaleString("id-ID",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"-";

// Dipakai buat build HTML dokumen print - data dari DB ditulis mentah ke string HTML,
// WAJIB di-escape biar gak ada karakter yang kebaca sebagai tag (sama persis vista-teknik).
const escapeHtml=(s:any)=>String(s??"").replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c] as string));

export function RekapPermintaanTab(){
  // Daftar WO (16 Sep 2026) - query SAMA PERSIS workOrderService.getAll() vista-teknik
  // (filter is_archived null/false, embed panels) - cuma select kolom yang dipakai di sini.
  const[woList,setWoList]=useState<{id:number,wo:string,proyek:string,panels:{id:number,nama:string}[]}[]>([]);
  const[woLoading,setWoLoading]=useState(true);
  const[woSearch,setWoSearch]=useState("");
  const[selectedWoId,setSelectedWoId]=useState<number|null>(null);
  const[scopePanelId,setScopePanelId]=useState<number|null>(null);
  const[tanpaRincian,setTanpaRincian]=useState<PermintaanTanpaRincian[]>([]); // (18 Okt 2026) kepala tanpa item
  const[search,setSearch]=useState("");
  const[rekapLoading,setRekapLoading]=useState(false);
  // (22 Okt 2026) koreksi qty disetujui per item (lib/koreksiPermintaan) - utk tanda "✎ dikoreksi"; angka tidak berubah
  const[koreksiPeta,setKoreksiPeta]=useState<Record<number,KoreksiPermintaan[]>>({});
  const[rawItems,setRawItems]=useState<ItemRekap[]>([]);

  useEffect(()=>{
    const fetchWo=async()=>{
      setWoLoading(true);
      try{
        const rows=await fetchAllPaged((from,to)=>
          supabase.from("work_orders").select("id,wo,proyek,panels(id,nama)")
            .or("is_archived.is.null,is_archived.eq.false").order("created_at",{ascending:false}).range(from,to));
        setWoList(rows.map((w:any)=>({id:w.id,wo:w.wo,proyek:w.proyek,panels:Array.isArray(w.panels)?w.panels:[]})));
      }catch(e:any){
        alert("Gagal memuat daftar WO: "+e.message);
      }
      setWoLoading(false);
    };
    fetchWo();
  },[]);

  // (17 Okt 2026) rekap ikut sampai ARSIP - WO/panel aktif digabung panel arsip & WO arsip (lib/rekapPermintaanArsip.ts,
  // SALINAN IDENTIK vista-teknik). null = belum dimuat -> WO aktif saja dulu.
  const[woArsip,setWoArsip]=useState<WoRekap[]|null>(null);
  const[tampilArsip,setTampilArsip]=useState(true);
  useEffect(()=>{
    if(woLoading)return;
    let batal=false;
    gabungDenganArsip(woList).then(v=>{if(!batal)setWoArsip(v);})
      .catch((e:any)=>{console.error("[Rekap] gagal memuat panel arsip:",e);alert("Gagal memuat panel arsip untuk rekap: "+(e?.message||e));});
    return()=>{batal=true;};
  },[woList,woLoading]);
  const woSemua=useMemo(()=>{
    const dasar:WoRekap[]=woArsip||woList.map(w=>({id:w.id,wo:w.wo,proyek:w.proyek,arsip:false,panels:w.panels.map(p=>({id:p.id,nama:p.nama,woId:w.id,arsip:false}))}));
    return dasar.map(w=>({...w,panels:tampilArsip?w.panels:w.panels.filter(p=>!p.arsip)}))
      .filter(w=>w.panels.length>0&&(tampilArsip||!w.arsip));
  },[woArsip,woList,tampilArsip]);
  const woFiltered=useMemo(()=>{
    const q=woSearch.trim().toLowerCase();
    return woSemua.filter(w=>w.panels.length>0&&(!q||[w.wo,w.proyek].join(" ").toLowerCase().includes(q)))
      .sort((a,b)=>(a.wo||"").localeCompare(b.wo||""));
  },[woSemua,woSearch]);

  const selectedWo=woSemua.find(w=>w.id===selectedWoId)||null;
  const panelsInWo=useMemo(()=>(selectedWo?.panels||[]).slice().sort((a,b)=>(a.nama||"").localeCompare(b.nama||"")),[selectedWo]);

  // Fetch rekap (SAMA PERSIS fetchRekap vista-teknik) - permintaan utk semua panel di WO ini,
  // lalu permintaan_item dgn status='submit' doang (item yang BENERAN sudah keluar dari Gudang,
  // bukan 'pending' yang baru disetujui admin belum tentu dipenuhi).
  const fetchRekap=async(woId:number)=>{
    setRekapLoading(true);
    try{
      // (17 Okt 2026) panel aktif lewat permintaan.panel_id, panel arsip lewat permintaan.panel_id_arsip (lib/rekapPermintaanArsip.ts)
      const panelsWo=woSemua.find(w=>w.id===woId)?.panels||[];
      if(panelsWo.length===0){setRawItems([]);setTanpaRincian([]);setRekapLoading(false);return;}
      const[items,tr]=await Promise.all([muatItemRekap(panelsWo),muatPermintaanTanpaRincian(panelsWo)]);
      setRawItems(items);setTanpaRincian(tr);
      try{setKoreksiPeta(await muatKoreksiDisetujui(items.map(it=>it.id)));}
      catch(e:any){console.error("[Rekap] gagal memuat koreksi (tanda dikoreksi tidak tampil):",e);setKoreksiPeta({});}
    }catch(e:any){
      alert("Gagal memuat rekap: "+e.message);
    }
    setRekapLoading(false);
  };

  useEffect(()=>{
    if(selectedWoId)fetchRekap(selectedWoId);
    setScopePanelId(null);
    setSearch("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[selectedWoId,woArsip,tampilArsip]);

  // Agregasi SUM per divisi+komponen_master_id+satuan (SAMA PERSIS rekapRowsFull vista-teknik) -
  // divisi ikut jadi key grouping, item sama yang diminta 2 divisi beda tetap 2 baris terpisah.
  // (3 Des 2026) dipecah per MERK YANG DIKELUARKAN - fungsi bersama kelompokRekapPerMerk (lib/rekapPermintaanArsip, salinan identik
  // vista-teknik Rekap per Panel). Total qty tidak berubah, hanya dipecah per merk.
  const rowsFull=useMemo(()=>{
    const rows=scopePanelId?rawItems.filter(it=>it.panel_id===scopePanelId):rawItems;
    return kelompokRekapPerMerk(rows).map(v=>({...v,koreksi:teksTandaKoreksi(v.ids,koreksiPeta,v.satuan)}));
  },[rawItems,scopePanelId,koreksiPeta]);

  const rowsDisplayed=useMemo(()=>{
    const q=search.trim().toLowerCase();
    if(!q)return rowsFull;
    return rowsFull.filter(r=>[r.nama,r.merk,...r.merkDimintaDiganti].some(v=>(v||"").toLowerCase().includes(q)));
  },[rowsFull,search]);

  // Print - isi kolom & kunci baris SAMA dgn openPrintWindow vista-teknik (fungsi bersama kelompokRekapPerMerk); (3 Des 2026) admin
  // kini berkelompok per divisi + pilihan "Sertakan rincian" - Rekap Gudang sengaja ringkas (tanpa rincian/accordion).
  // Dulu: SAMA PERSIS openPrintWindow vista-teknik (window baru isi HTML mandiri + 3 kolom tanda
  // tangan), biar dokumen yang dicetak dari sini identik dengan yang dicetak admin/planner di vista-teknik.
  // KOP SURAT RESMI (7 Okt 2026): kop penuh di halaman 1, kop ringkas di halaman lanjutan - lib/kopSuratKonfig.ts
  // (SALINAN IDENTIK dari vista-teknik, cek dgn `npm run cek:kop`). Isi dokumen TIDAK berubah.
  const openPrintWindow=()=>{
    if(!selectedWo)return;
    const rows=rowsDisplayed;
    const panelListLabel=scopePanelId
      ?(panelsInWo.find(p=>p.id===scopePanelId)?.nama||"-")
      :panelsInWo.map(p=>p.nama).join(", ");
    const judulWo=`WO ${selectedWo.wo}${scopePanelId?"":` (gabungan ${panelsInWo.length} panel)`}`;
    const isiHtml=`
  <div class="doc-title"><h1>REKAP PERMINTAAN BARANG</h1></div>
  <div class="info-block">
    <div><b>Proyek</b>: ${escapeHtml(selectedWo.proyek)}</div>
    <div><b>WO</b>: ${escapeHtml(judulWo)}</div>
    <div><b>Panel</b>: ${escapeHtml(panelListLabel)}</div>
    <div><b>Tanggal cetak</b>: ${escapeHtml(fmtDateTime(new Date().toISOString()))}</div>
  </div>
  <table class="rekap">
    <thead><tr><th>Divisi</th><th>Nama Item</th><th>Merk</th><th class="num">Total Qty</th><th class="center">Satuan</th></tr></thead>
    <tbody>
      ${rows.map(r=>`<tr><td>${escapeHtml(DIVISI_LABEL[r.divisi]||r.divisi)}</td><td>${escapeHtml(r.nama)}${r.koreksi?` <span style="color:#b45309">✎ ${escapeHtml(r.koreksi)}</span>`:""}</td><td>${escapeHtml(r.merk||TEKS_MERK_KOSONG)}${r.jumlahDiganti>0?` <span class="ganti">${escapeHtml(labelMerkDiRekap(r.merkDimintaDiganti))}${dimintaBermerk(r.merkDimintaDiganti).length?` (diminta <s>${escapeHtml(dimintaBermerk(r.merkDimintaDiganti).join(", "))}</s>)`:""}</span>`:""}</td><td class="num">${escapeHtml(r.totalQty.toLocaleString("id-ID"))}</td><td class="center">${escapeHtml(r.satuan)}</td></tr>`).join("")}
    </tbody>
    <tfoot><tr><td colspan="5">Total ${rows.length} jenis item</td></tr></tfoot>
  </table>
  <div class="ttd-section">
    <div class="ttd-col"><div class="ttd-label">Dibuat oleh</div><div class="ttd-line"></div><div class="ttd-name">Nama: ______________</div></div>
    <div class="ttd-col"><div class="ttd-label">Diperiksa oleh</div><div class="ttd-line"></div><div class="ttd-name">Nama: ______________</div></div>
    <div class="ttd-col"><div class="ttd-label">Disetujui oleh</div><div class="ttd-line"></div><div class="ttd-name">Nama: ______________</div></div>
  </div>`;
    const kop=halamanCetakBerkop({aset:asetKopHtml(),subKopRingkas:`Rekap Permintaan Barang \u00b7 WO ${selectedWo.wo}`,isiHtml});
    const html=`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Rekap Permintaan Barang - WO ${escapeHtml(selectedWo.wo)}</title>
<style>
  ${kop.css}
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1e293b; margin: 0; padding: 0; }
  .doc-title { text-align: center; margin: 0 0 18px; }
  .doc-title h1 { font-size: 17px; font-weight: 800; letter-spacing: 1.2px; margin: 0; color: #1e3a8a; }
  .info-block { font-size: 12px; color: #334155; margin-bottom: 20px; line-height: 1.7; }
  .info-block b { color: #1e293b; display: inline-block; width: 90px; }
  table.rekap { width: 100%; border-collapse: collapse; font-size: 12px; }
  table.rekap thead { display: table-header-group; }
  table.rekap tfoot { display: table-footer-group; }
  table.rekap tr { page-break-inside: avoid; }
  table.rekap th { background: #1e3a8a; color: #fff; text-align: left; padding: 9px 10px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.4px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table.rekap th.num, table.rekap td.num { text-align: right; }
  table.rekap th.center, table.rekap td.center { text-align: center; }
  table.rekap td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
  table.rekap tbody tr:nth-child(even) { background: #f8fafc; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table.rekap tfoot td { padding: 9px 10px; background: #eff6ff; color: #1e3a8a; font-weight: 700; border-top: 2px solid #1e3a8a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .ttd-section { margin-top: 48px; display: flex; justify-content: space-between; gap: 24px; page-break-inside: avoid; }
  .ttd-col { flex: 1; text-align: center; font-size: 12px; }
  .ttd-label { font-weight: 700; margin-bottom: 64px; }
  .ttd-line { border-top: 1px dashed #94a3b8; margin: 0 8px 6px; }
  .ttd-name { color: #64748b; font-size: 11px; }
  table.rekap .ganti { display: inline-block; font-size: 10px; font-weight: 700; color: #9a3412; }
</style>
</head>
<body>
${kop.body}
</body>
</html>`;
    const win=window.open("","_blank","width=900,height=1100");
    if(!win){alert("Popup diblokir browser - izinkan popup buat halaman ini supaya bisa print.");return;}
    win.document.open();
    win.document.write(html);
    win.document.close();
    // Cetak setelah gambar & font kop selesai dimuat (logo/font kop = file terpisah, bukan data URI lagi).
    let sudahCetak=false;
    const cetak=async()=>{
      if(sudahCetak)return;
      sudahCetak=true;
      try{await (win.document as any).fonts?.ready;}catch{/* abaikan - tetap cetak */}
      win.focus();win.print();
    };
    if(win.document.readyState==="complete")cetak();else win.onload=cetak;
  };

  const thS:any={padding:"10px 12px",fontWeight:800,fontSize:10.5,color:"#475569",textTransform:"uppercase" as const,letterSpacing:.3,textAlign:"left" as const,whiteSpace:"nowrap" as const};
  const inputS:any={width:"100%",boxSizing:"border-box" as const,height:40,padding:"0 12px",borderRadius:10,border:"1.5px solid #cbd5e1",fontSize:13,fontWeight:600,color:"#0f172a",background:"#fff",fontFamily:"inherit",outline:"none"};

  if(!selectedWo){
    return(
      <div style={{padding:16}}>
        <div style={{marginBottom:14}}>
          <div style={{fontWeight:800,fontSize:15,color:"#0f172a"}}>Rekap Permintaan</div>
          <div style={{fontSize:11.5,color:WARNA.redup,marginTop:2}}>Pilih WO/proyek untuk lihat rekap item yang sudah keluar dari Gudang, digabung per jenis item.</div>
        </div>
        <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12.5,fontWeight:600,color:"#475569",marginBottom:8,cursor:"pointer"}}>
          <input type="checkbox" checked={tampilArsip} onChange={(e:any)=>setTampilArsip(e.target.checked)}/>
          Tampilkan WO &amp; panel arsip{woArsip===null?" (memuat...)":""}
        </label>
        <input type="text" placeholder="🔍 Cari nomor WO atau nama proyek..." value={woSearch}
          onChange={(e:any)=>setWoSearch(e.target.value)} style={{...inputS,marginBottom:14}}/>
        {woLoading?(
          <div style={{textAlign:"center",padding:40,color:WARNA.redup,fontSize:13}}>Memuat daftar WO...</div>
        ):woFiltered.length===0?(
          <EmptyState title="WO tidak ditemukan" description={woSearch?`Tidak ada WO/proyek yang cocok dengan pencarian "${woSearch}".`:"Belum ada WO aktif yang punya panel."}/>
        ):(
          <div style={{display:"flex",flexDirection:"column" as const,gap:8}}>
            {woFiltered.map(w=>(
              <button key={w.id} onClick={()=>setSelectedWoId(w.id)}
                style={{textAlign:"left" as const,display:"flex",alignItems:"center",gap:12,padding:"12px 14px",
                  borderRadius:12,border:"1px solid #e2e8f0",background:"#fff",cursor:"pointer",
                  boxShadow:"0 1px 3px rgba(0,0,0,0.05)",fontFamily:"inherit"}}>
                <div style={{width:38,height:38,borderRadius:10,background:"#eff6ff",display:"flex",
                  alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:18}}>📁</div>
                <div style={{minWidth:0}}>
                  <div style={{fontWeight:700,fontSize:13,color:"#1e293b"}}>WO {w.wo}{w.arsip&&<span style={{marginLeft:6,fontSize:10.5,fontWeight:700,color:"#64748b",background:"#f1f5f9",borderRadius:10,padding:"1px 7px"}}>Arsip</span>}</div>
                  <div style={{fontSize:11.5,color:WARNA.redup}}>{w.proyek} - {w.panels.length} panel{!w.arsip&&w.panels.some(p=>p.arsip)?` (${w.panels.filter(p=>p.arsip).length} arsip)`:""}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return(
    <div style={{padding:16}}>
      <div style={{display:"flex",gap:8,marginBottom:14,flexWrap:"wrap" as const,alignItems:"center"}}>
        <button onClick={()=>setSelectedWoId(null)} style={{height:36,padding:"0 14px",borderRadius:8,
          border:"1px solid #cbd5e1",background:"#fff",color:"#475569",fontSize:12.5,fontWeight:700,
          cursor:"pointer",fontFamily:"inherit"}}>← Ganti WO</button>
        <button onClick={openPrintWindow} style={{height:36,padding:"0 14px",borderRadius:8,border:"none",
          background:WARNA.aksen,color:"#fff",fontSize:12.5,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
          🖨️ Print Rekap
        </button>
      </div>

      {panelsInWo.length>1&&(
        <select value={scopePanelId??""} onChange={(e:any)=>setScopePanelId(e.target.value?Number(e.target.value):null)}
          style={{...inputS,marginBottom:10,cursor:"pointer"}}>
          <option value="">Semua panel di WO ini ({panelsInWo.length})</option>
          {panelsInWo.map(p=><option key={p.id} value={p.id}>Cuma panel: {p.nama}{p.arsip?" (arsip)":""}</option>)}
        </select>
      )}
      <input type="text" placeholder="🔍 Cari nama item..." value={search}
        onChange={(e:any)=>setSearch(e.target.value)} style={{...inputS,marginBottom:14}}/>

      {/* Kop ringkas (di layar, BUKAN dokumen print - itu string HTML terpisah di openPrintWindow) */}
      <div style={{textAlign:"center" as const,padding:"14px 12px 14px",marginBottom:14,borderBottom:"2px solid #1e3a8a"}}>
        <div style={{fontSize:10.5,color:WARNA.redup,fontWeight:600,letterSpacing:.4,textTransform:"uppercase" as const}}>{selectedWo.proyek}</div>
        <div style={{fontSize:18,fontWeight:800,color:"#1e293b",marginTop:2}}>
          WO {selectedWo.wo}{scopePanelId?` — ${panelsInWo.find(p=>p.id===scopePanelId)?.nama||""}`:` (gabungan ${panelsInWo.length} panel)`}
        </div>
        <div style={{fontSize:11,fontWeight:700,color:"#1e3a8a",marginTop:4}}>REKAP PERMINTAAN BARANG</div>
        <div style={{fontSize:10.5,color:WARNA.redup,marginTop:6}}>Item yang sudah keluar dari Gudang</div>
      </div>

      {/* (18 Okt 2026) permintaan yang kepalanya ada tapi tanpa satu pun item - ditampilkan, kepala tidak dihapus */}
      {!rekapLoading&&(()=>{
        const daftar=tanpaRincian.filter(t=>!scopePanelId||t.panel_id===scopePanelId);
        if(!daftar.length)return null;
        const namaPanel=(id:number)=>panelsInWo.find(p=>p.id===id)?.nama||`panel ${id}`;
        return(
          <div style={{margin:"10px 0",padding:"10px 12px",borderRadius:10,background:"#fffbeb",border:"1px solid #fcd34d"}}>
            {[...new Set(daftar.map(t=>t.penyebab))].map(py=>(
              <div key={py} style={{marginBottom:6}}>
                <div style={{fontSize:12,fontWeight:800,color:"#92400e",marginBottom:3}}>⚠️ Permintaan tanpa rincian ({py})</div>
                {daftar.filter(t=>t.penyebab===py).map(t=>(
                  <div key={t.id} style={{fontSize:11,color:"#78350f",padding:"1px 0 1px 18px"}}>#{t.id} · {t.jenis} · {t.divisi||"-"} · {new Date(t.created_at).toLocaleString("id-ID",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})} · {namaPanel(t.panel_id)}</div>
                ))}
              </div>
            ))}
            <div style={{fontSize:10,color:"#a16207"}}>Kepala permintaan tersimpan, tapi isi barangnya tidak ada di data - tidak ikut terhitung di rekap.</div>
          </div>
        );
      })()}
      {rekapLoading?(
        <div style={{textAlign:"center",padding:40,color:WARNA.redup,fontSize:13}}>Memuat...</div>
      ):rowsDisplayed.length===0&&rowsFull.length===0&&tanpaRincian.some(t=>!scopePanelId||t.panel_id===scopePanelId)?null:rowsDisplayed.length===0?(
        <EmptyState title={rowsFull.length===0?"Belum ada item":"Tidak cocok dengan pencarian"}
          description={rowsFull.length===0?"Belum ada permintaan barang yang sudah keluar dari Gudang untuk cakupan ini.":`Coba kata kunci lain (pencarian: "${search}").`}/>
      ):(
        <>
          <div style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:12,overflowX:"auto" as const}}>
            <table style={{width:"100%",borderCollapse:"collapse" as const,fontSize:12.5,minWidth:560}}>
              <thead>
                <tr style={{background:"#f8fafc",borderBottom:"1.5px solid #e2e8f0"}}>
                  <th style={thS}>Divisi</th>
                  <th style={thS}>Nama Item</th>
                  <th style={thS}>Merk</th>
                  <th style={{...thS,textAlign:"right" as const}}>Qty</th>
                  <th style={{...thS,textAlign:"center" as const}}>Satuan</th>
                </tr>
              </thead>
              <tbody>
                {rowsDisplayed.map((r,ri)=>(
                  <tr key={r.key} style={{borderBottom:ri<rowsDisplayed.length-1?"1px solid #f1f5f9":"none"}}>
                    <td style={{padding:"10px 12px",color:"#64748b",fontWeight:600,whiteSpace:"nowrap" as const}}>{DIVISI_LABEL[r.divisi]||r.divisi}</td>
                    <td style={{padding:"10px 12px",color:"#1e293b",fontWeight:600}}>{r.nama}{r.koreksi&&<span title={r.koreksi} style={{marginLeft:6,fontSize:10.5,fontWeight:700,color:"#b45309",background:"#fffbeb",border:"1px solid #fde68a",borderRadius:10,padding:"1px 7px",whiteSpace:"nowrap" as const,cursor:"help"}}>✎ dikoreksi</span>}{r.koreksi&&<div style={{fontSize:10.5,fontWeight:500,color:"#b45309",marginTop:2}}>{r.koreksi}</div>}</td>
                    <td style={{padding:"10px 12px",overflowWrap:"anywhere" as const}}>
                      {r.merk?<b style={{fontWeight:800,color:WARNA.tinta}}>{r.merk}</b>:<span style={{color:WARNA.redup}}>{TEKS_MERK_KOSONG}</span>}
                      {r.jumlahDiganti>0&&<span style={{display:"block",fontSize:12,color:"#9a3412",marginTop:2}}>
                        <span style={{display:"inline-block",fontWeight:700,padding:"1px 6px",borderRadius:5,background:"#ffedd5"}}>{labelMerkDiRekap(r.merkDimintaDiganti)}</span>{" "}
                        {dimintaBermerk(r.merkDimintaDiganti).length>0&&<>diminta <s style={{color:WARNA.redup}}>{dimintaBermerk(r.merkDimintaDiganti).join(", ")}</s></>}{r.jumlahDiganti<r.ids.length?` (${r.jumlahDiganti} dari ${r.ids.length} pengeluaran)`:""}
                      </span>}
                    </td>
                    <td style={{padding:"10px 12px",textAlign:"right" as const,fontWeight:700,color:"#1e293b"}}>{r.totalQty.toLocaleString("id-ID")}</td>
                    <td style={{padding:"10px 12px",textAlign:"center" as const,color:"#64748b"}}>{r.satuan}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} style={{padding:"10px 12px",background:"#eff6ff",color:WARNA.aksenTeks,fontWeight:700,fontSize:11.5,borderTop:"2px solid #dbeafe"}}>
                    Total {rowsDisplayed.length} jenis item{search?` (dari ${rowsFull.length} total)`:""}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {search&&rowsDisplayed.length>0&&(
            <div style={{fontSize:10.5,color:WARNA.redup,marginTop:8}}>
              Menampilkan {rowsDisplayed.length} dari {rowsFull.length} item - Print akan cetak persis yang ditampilkan ini.
            </div>
          )}
        </>
      )}
    </div>
  );
}
