import { useState, useEffect, useRef } from "react";
import { WARNA } from "../lib/warnaTema";
import { supabase } from "../lib/supabase";
import { alertGagalSimpan } from "../lib/koneksi";
import { SectionCard, SegmentedControl, EmptyState, DatePickerField } from "./gudang/GudangUI";
import { fetchAllPaged, bacaSemuaPerPotongan } from "../lib/bacaSemua";
import { getLocalDateStr, rentangHariLokal, rentangBulanLokal, tanggalLokalDari } from "../lib/dateHelpers";
import { muatKoreksiDisetujui, rantaiKoreksi, koreksiOlehAdmin, type KoreksiPermintaan } from "../lib/koreksiPermintaan";
import { BarisMerk } from "./MerkPermintaanTampil";
import { merkTampil, merkSama, alasanCepatMerk, MIN_ALASAN_MERK, MAKS_MERK, MAKS_ALASAN_MERK, TEKS_MERK_KOSONG } from "../lib/merkPermintaan";

// ─────────────────────────────────────────────────────────────────────────────
// TAB PERMINTAAN (dalam GudangHome) - sisi Gudang buat proses masuk BBMB & BBMU.
// Query/grouping logic sama persis prinsipnya dengan PermintaanBarangTab.tsx
// (vista-teknik admin, SUDAH DIHAPUS 14 Agu 2026 - fitur ini sepenuhnya pindah
// ke sini), UI mobile-first beda dari versi desktop lama.
//
// PENYATUAN PENUH (3 Sep 2026) - KEPUTUSAN FINAL: BBMB & BBMU sekarang HARUS
// PERSIS SAMA di semua sisi, satu-satunya beda adalah KATEGORI DATA (komponen
// dari master kategori BBMB vs BBMU), BUKAN behavior/status/layout. Sebelumnya
// BBMU pakai vocab beda (tersedia/belum_lengkap/belum_datang, gak ada reject) &
// komponen terpisah (BBMUList) dari BBMB (BBMBList) - digabung jadi 1 komponen
// PermintaanList(jenis) di bawah. Status BBMU sekarang SAMA PERSIS BBMB:
// pending -> submit (✓)/reject (✗, catatan wajib). TIDAK ADA migration DB yang
// diperlukan - permintaan_item.status cuma `text`, gak ada CHECK constraint
// sama sekali (dicek langsung ke migration aslinya).
// ─────────────────────────────────────────────────────────────────────────────

const DIVISI_LABEL:Record<string,string>={
  mekanik:"Mekanik",painting:"Painting",assembling:"Assembling",
  wiring_ctrl:"Wiring Control",wiring_pwr:"Wiring Power",
  qc:"QC",nameplate:"Nameplate",komponen:"QS",gudang:"Gudang", // label "Komponen"->"QS" (23 Sep 2026), key TETAP "komponen"
};

// is_hutang=false (5 Sep 2026) - row hutang (sisa yang belum terpenuhi) SENGAJA dikecualikan
// dari sini, dia punya permintaan_id yang SAMA dengan item asli tapi harus MUNCUL DI SUBTAB
// HUTANG TERPISAH (lihat HutangList di bawah), bukan ikut tercampur di BBMB/BBMU biasa.
const fetchItemsByPermintaanIds=async(ids:number[]):Promise<any[]>=>{
  if(ids.length===0)return[];
  return bacaSemuaPerPotongan(ids,(bagian,from,to)=>supabase.from("permintaan_item").select("*").in("permintaan_id",bagian).eq("is_hutang",false).order("id").range(from,to));
};
const groupItemsByPermintaan=(items:any[]):Record<number,any[]>=>{
  const map:Record<number,any[]>={};
  items.forEach((it:any)=>{(map[it.permintaan_id]=map[it.permintaan_id]||[]).push(it);});
  return map;
};
const fmtDateTime=(d:string)=>d?new Date(d).toLocaleString("id-ID",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"-";

// ── FITUR HUTANG (5 Sep 2026) - pemenuhan sebagian permintaan ──────────────────────────────
// Proses submit dengan opsi qty partial - dipakai BARENGAN oleh PermintaanList (BBMB/BBMU
// biasa) DAN HutangList (cicilan hutang), satu sumber logic gak ada duplikat. qtyDipenuhi <
// qty item saat ini -> row asli di-update jadi qty yang beneran dikeluarkan, SISA jadi row
// hutang BARU (is_hutang=true, induk_item_id nunjuk ke row ini, bisa dicicil lagi berkali-kali
// - row hutang yang gak lunas juga lewat fungsi ini lagi, rantainya nyambung otomatis).
// (19 Okt 2026) SATU RPC atomik proses_pemenuhan_permintaan (migration vista-teknik 20261019010000): dulu 3 langkah
// terpisah dari browser tanpa cek error - sinyal putus di antaranya bisa menghapus item tanpa membuat baris hutang
// (barang hilang dari permintaan), tombol tertekan 2x / 2 petugas bisa membuat hutang dobel. Sekarang item dikunci &
// wajib masih 'pending'; perilaku penuh/sebagian/0 SAMA PERSIS dgn dulu (lihat komentar di migration). Return false =
// gagal (pesan sudah ditampilkan), pemanggil memuat ulang daftar.
// (3 Des 2026) merk dikeluarkan Gudang: RPC 7 argumen (migration vista-teknik 20261203010000) - qty/hutang SAMA dgn versi 4 argumen;
// ganti = merk lain yg dikeluarkan + alasan (null = tidak diganti). KETUJUH kunci selalu dikirim (null eksplisit) - kunci undefined
// dibuang JSON & PostgREST mencari fungsi lain (PGRST202).
export type GantiMerk={merk:string|null;masterId:number|null;alasan:string};
// Return: true = tersimpan; false = gagal (pesan sudah tampil); "validasi" = ditolak aturan (22023, mis. merk/alasan) - modal tetap terbuka.
const prosesSubmitDenganQty=async(item:any,qtyDipenuhi:number,adminName:string,targetDivisi?:string,ganti?:GantiMerk|null):Promise<boolean|"validasi">=>{
  const qtyLama=Number(item.qty);
  const lunasPenuh=qtyDipenuhi>=qtyLama;
  // SENGAJA tanpa withRetry: kalau jawaban server hilang padahal sudah diproses, ulang otomatis akan ditolak
  // "sudah diproses" & petugas melihat pesan gagal palsu. RPC menolak proses ulang, jadi aman dikonfirmasi lagi.
  // (26 Nov 2026) p_qty_dilihat = qty yang TAMPIL di modal (item = salinan saat modal dibuka). Admin bisa mengoreksi qty item
  // yang disetujui & belum disiapkan; server menolak (P0001) bila qty sudah berubah - dulu Konfirmasi angka lama setelah qty
  // dinaikkan diam-diam jadi pemenuhan sebagian + hutang palsu. RPC 4 argumen: migration vista-teknik 20261126020000.
  const{data:hasil,error}=await supabase.rpc("proses_pemenuhan_permintaan" as any,{p_item_id:item.id,p_qty_dipenuhi:qtyDipenuhi,p_oleh:adminName,p_qty_dilihat:qtyLama,
    p_merk_dikeluarkan:ganti?ganti.merk:null,p_master_dikeluarkan:ganti?ganti.masterId:null,p_alasan_merk:ganti?ganti.alasan:null} as any) as any;
  if(error){
    alertGagalSimpan(error,`Proses permintaan ${item.nama_komponen} (item ${item.id})`,{aksi:"memproses permintaan",
      catatanServer:"Baca pesan di atas. Daftar dimuat ulang - periksa status & angka qty-nya, lalu konfirmasi lagi bila masih perlu.",
      catatanKoneksi:"Status belum pasti (jawaban server tidak sampai) - daftar dimuat ulang. Kalau item masih di daftar, konfirmasi lagi; kalau sudah pindah, berarti sudah tersimpan."});
    return error?.code==="22023"?"validasi":false;
  }
  const sisaQty=Number(hasil?.sisa??Math.max(0,qtyLama-qtyDipenuhi));
  // Fitur tambahan, GAGAL DI SINI TIDAK BOLEH gagalin update status yang udah beres di atas.
  if(targetDivisi){
    try{
      await supabase.functions.invoke("notify-permintaan",{body:{
        trigger:"status",targetDivisi,
        namaKomponen:item.nama_komponen,qty:qtyDipenuhi,satuan:item.satuan,
        statusLabel:lunasPenuh?"Sudah Siap":qtyDipenuhi>0?`Dipenuhi Sebagian (Sisa ${sisaQty} jadi Hutang)`:`Belum Bisa Dipenuhi (Semua ${sisaQty} jadi Hutang)`,
      }});
    }catch{/* notifikasi gagal - diabaikan, status tetap tersimpan */}
  }
  return true;
};

// Modal konfirmasi qty saat submit - default qty = qty diminta (paling umum: dipenuhi penuh,
// gudang tinggal klik Konfirmasi tanpa ubah apa-apa), gudang cek stok fisik MANUAL sendiri lalu
// turunkan angkanya kalau stok gak cukup. Validasi: 0 <= qty <= qty saat ini di row - qty=0
// (7 Sep 2026, sebelumnya minimal 1) dipakai kalau gudang BENAR-BENAR gak ada stok sama sekali
// saat ini, seluruh jumlah otomatis jadi Hutang (lihat prosesSubmitDenganQty di atas).
// (2 Des 2026) TOLAK item - SATU fungsi utk daftar Permintaan & Hutang (dulu 2 salinan tanpa cek error: gagal simpan tetap
// dianggap berhasil & notifikasi "ditolak" terkirim). Penjaga status 'pending': item yang barusan diproses petugas lain tidak
// tertimpa jadi reject. Return true = tersimpan; "basi" = item sudah tidak pending (pesan tampil); false = galat simpan (pesan
// tampil, modal tolak tetap terbuka supaya catatan tidak hilang).
const tolakItemGudang=async(itemId:number,catatan:string,adminName:string,ctx:{item:{nama_komponen?:string;qty?:number;satuan?:string|null};perm?:{divisi?:string|null}|null}|null|undefined):Promise<boolean|"basi">=>{
  const{data,error}=await supabase.from("permintaan_item")
    .update({status:"reject",catatan_reject:catatan||null,updated_by:adminName,updated_at:new Date().toISOString(),dilihat_operator:false})
    .eq("id",itemId).eq("status","pending").select("id,nama_komponen,qty,satuan");
  if(error){
    alertGagalSimpan(error,`Tolak permintaan item ${itemId}`,{aksi:"menolak permintaan",
      catatanKoneksi:"Status belum pasti (jawaban server tidak sampai) - daftar dimuat ulang. Kalau item masih di daftar, tolak lagi."});
    return false;
  }
  if(!data||data.length===0){
    alert("Item ini sudah tidak menunggu proses (mungkin baru saja diproses petugas lain). Daftar dimuat ulang - periksa statusnya.");
    return "basi";
  }
  // Fitur tambahan, GAGAL DI SINI TIDAK BOLEH gagalin update status yang udah beres di atas.
  if(ctx?.perm?.divisi){
    try{
      await supabase.functions.invoke("notify-permintaan",{body:{
        trigger:"reject",targetDivisi:ctx.perm.divisi,
        namaKomponen:data[0].nama_komponen??ctx.item.nama_komponen,qty:data[0].qty??ctx.item.qty,satuan:data[0].satuan??ctx.item.satuan,catatanReject:catatan||null, // isi dari baris tersimpan (bukan state lama)
      }});
    }catch{/* notifikasi gagal - diabaikan, status tetap tersimpan */}
  }
  return true;
};

// (3 Des 2026) MERK YANG DIKELUARKAN: bawaan = merk diminta; pilihan = merk lain dari barang bernama sama & kategori sama di master
// + "Merk lain (ketik)". Bila diganti, alasan WAJIB (alasan cepat / Lainnya + teks). Qty 0 = tidak ada yang dikeluarkan -> merk tidak
// bisa diganti. Server memeriksa ulang semua aturan (RPC 7 argumen).
type BarisMaster={id:number;nama:string|null;merk:string|null;kategori:string|null};
const escLike=(t:string)=>t.replace(/[\\%_]/g,(c)=>"\\"+c);
function QtyEditModal({item,onConfirm,onCancel,submitting}:{item:any;onConfirm:(qty:number,ganti:GantiMerk|null)=>void;onCancel:()=>void;submitting:boolean}){
  const[qtyInput,setQtyInput]=useState(String(item.qty));
  const qtyNum=Number(qtyInput)||0;
  const valid=qtyNum>=0&&qtyNum<=item.qty;
  const diminta=merkTampil(item.merk);
  const[opsi,setOpsi]=useState<{id:number;merk:string}[]>([]);
  const[galatOpsi,setGalatOpsi]=useState("");
  const[memuatOpsi,setMemuatOpsi]=useState(true);
  const[pilih,setPilih]=useState("asal");          // "asal" | "m:<id>" | "ketik"
  const[ketik,setKetik]=useState("");
  const[alasanJenis,setAlasanJenis]=useState("");  // "" | "0" | "1" | "lain"
  const[alasanLain,setAlasanLain]=useState("");
  useEffect(()=>{ // merk lain: nama sama (abaikan besar/kecil & spasi) + kategori sama dgn master asal
    let batal=false;
    (async()=>{
      const nama=String(item.nama_komponen||"").trim();
      if(!nama){setMemuatOpsi(false);return;}
      let kategori:string|null=null;
      if(item.komponen_master_id){
        const{data,error}=await supabase.from("komponen_master").select("kategori").eq("id",item.komponen_master_id).range(0,0);
        if(error){console.error("[Gudang] muat master asal gagal:",error);if(!batal){setGalatOpsi("Daftar merk lain gagal dimuat - pakai \"Merk lain (ketik)\".");setMemuatOpsi(false);}return;}
        kategori=(data as {kategori:string|null}[]|null)?.[0]?.kategori??null;
      }
      let q=supabase.from("komponen_master").select("id,nama,merk,kategori").ilike("nama",escLike(nama)).order("id").range(0,199);
      if(item.komponen_master_id)q=kategori==null?q.is("kategori",null):q.eq("kategori",kategori); // = server (is distinct from)
      const{data,error}=await q;
      if(batal)return;
      setMemuatOpsi(false);
      if(error){console.error("[Gudang] muat merk lain gagal:",error);setGalatOpsi("Daftar merk lain gagal dimuat - pakai \"Merk lain (ketik)\".");return;}
      const lihat=new Set<string>();
      setOpsi(((data as BarisMaster[]|null)||[]).filter(m=>String(m.nama||"").trim().toLowerCase()===nama.toLowerCase()&&m.id!==item.komponen_master_id&&merkTampil(m.merk)&&!merkSama(m.merk,diminta))
        .filter(m=>{const k=String(merkTampil(m.merk)).toLowerCase();if(lihat.has(k))return false;lihat.add(k);return true;})
        .map(m=>({id:Number(m.id),merk:String(merkTampil(m.merk))})));
    })();
    return()=>{batal=true;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[item.id]);
  const adaKeluar=qtyNum>0;
  const pilihAktif=adaKeluar?pilih:"asal";
  const masterPilih=pilihAktif.startsWith("m:")?opsi.find(o=>"m:"+o.id===pilihAktif)||null:null;
  const merkKetik=ketik.trim();
  const ganti=pilihAktif!=="asal"&&(masterPilih!=null||(pilihAktif==="ketik"&&merkKetik!==""&&!merkSama(merkKetik,diminta)));
  const cepat=alasanCepatMerk(diminta);
  const alasan=alasanJenis==="lain"?alasanLain.trim():alasanJenis!==""?cepat[Number(alasanJenis)]:"";
  const alasanSah=alasan.length>=MIN_ALASAN_MERK&&alasan.length<=MAKS_ALASAN_MERK;
  const ketikSama=pilihAktif==="ketik"&&merkKetik!==""&&merkSama(merkKetik,diminta);
  const ketikSah=pilihAktif!=="ketik"||(merkTampil(merkKetik)!==null&&merkKetik.length<=MAKS_MERK);
  const bisaKonfirmasi=valid&&ketikSah&&(!ganti||alasanSah);
  const konfirmasi=()=>{
    if(!bisaKonfirmasi)return;
    onConfirm(qtyNum,ganti?{merk:masterPilih?masterPilih.merk:merkKetik,masterId:masterPilih?masterPilih.id:null,alasan}:null);
  };
  const lbl={marginBottom:6,fontSize:11,fontWeight:700,color:"#64748b",textTransform:"uppercase" as const,letterSpacing:.4};
  const pilihStyle=(aktif:boolean)=>({padding:"8px 10px",minHeight:40,borderRadius:9,border:`1.5px solid ${aktif?WARNA.aksen:"#cbd5e1"}`,background:aktif?"#eff6ff":"#fff",
    color:aktif?WARNA.aksenTeks:"#334155",fontSize:12.5,fontWeight:700,cursor:"pointer",fontFamily:"inherit",textAlign:"left" as const});
  return(
    <div onClick={onCancel} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div onClick={(e:any)=>e.stopPropagation()} style={{background:"#fff",borderRadius:16,padding:20,width:"100%",maxWidth:380,maxHeight:"min(calc(100vh - 32px), calc(100dvh - 32px))",overflowY:"auto",boxSizing:"border-box" as const,colorScheme:"light"}}>
        <div style={{fontWeight:800,fontSize:15,color:"#1e293b",marginBottom:4}}>Konfirmasi Qty Dikeluarkan</div>
        <div style={{fontSize:12,color:"#64748b",marginBottom:12}}>{item.nama_komponen} · diminta {item.qty}{item.satuan?` ${item.satuan}`:""}<BarisMerk it={item}/></div>
        <div style={lbl}>Qty yang benar-benar dikeluarkan</div>
        <input type="number" min="0" max={item.qty} autoFocus value={qtyInput} onChange={(e:any)=>setQtyInput(e.target.value)}
          style={{width:"100%",padding:"10px 12px",borderRadius:10,border:"1.5px solid #cbd5e1",fontSize:16,fontWeight:700,color:"#0f172a",background:"#fff",fontFamily:"inherit",marginBottom:6,boxSizing:"border-box" as const}}/>
        {qtyNum>=0&&qtyNum<item.qty&&(
          <div style={{fontSize:12,color:"#b45309",marginBottom:8,fontWeight:600}}>
            ⚠ {qtyNum===0?`Belum bisa dipenuhi - seluruh ${item.qty}${item.satuan?` ${item.satuan}`:""} akan jadi Hutang.`:`Sisa ${item.qty-qtyNum}${item.satuan?` ${item.satuan}`:""} akan jadi Hutang.`}
          </div>
        )}
        {!valid&&qtyInput!==""&&(
          <div style={{fontSize:12,color:"#dc2626",marginBottom:8,fontWeight:600}}>Qty tidak boleh negatif dan tidak boleh melebihi {item.qty}.</div>
        )}

        <div style={{...lbl,marginTop:12}}>Merk yang dikeluarkan</div>
        {!adaKeluar?(
          <div style={{fontSize:12,color:"#64748b",marginBottom:6}}>Tidak ada barang yang dikeluarkan - merk tetap seperti diminta ({diminta||TEKS_MERK_KOSONG}).</div>
        ):(
          <div role="radiogroup" aria-label="Merk yang dikeluarkan" style={{display:"flex",flexDirection:"column",gap:6}}>
            <button type="button" role="radio" aria-checked={pilihAktif==="asal"} onClick={()=>setPilih("asal")} style={pilihStyle(pilihAktif==="asal")}>
              {pilihAktif==="asal"?"✓ ":""}Sesuai permintaan: {diminta||TEKS_MERK_KOSONG}
            </button>
            {opsi.map(o=>(
              <button key={o.id} type="button" role="radio" aria-checked={pilihAktif==="m:"+o.id} onClick={()=>setPilih("m:"+o.id)} style={pilihStyle(pilihAktif==="m:"+o.id)}>
                {pilihAktif==="m:"+o.id?"✓ ":""}Ganti: {o.merk}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={pilihAktif==="ketik"} onClick={()=>setPilih("ketik")} style={pilihStyle(pilihAktif==="ketik")}>
              {pilihAktif==="ketik"?"✓ ":""}Merk lain (ketik)...
            </button>
            {memuatOpsi&&!galatOpsi&&<div aria-live="polite" style={{fontSize:12,color:"#5a6a89"}}>Memuat merk lain dari master...</div>}
            {!memuatOpsi&&!galatOpsi&&opsi.length===0&&<div style={{fontSize:12,color:"#5a6a89"}}>Tidak ada merk lain untuk barang ini di master.</div>}
            {ketikSama&&<div aria-live="polite" style={{fontSize:12,color:"#5a6a89"}}>Sama dengan merk yang diminta - tidak dicatat sebagai penggantian.</div>}
            {pilihAktif==="ketik"&&merkKetik===""&&<div style={{fontSize:12,color:"#b91c1c"}}>Ketik merk yang dikeluarkan.</div>}
            {pilihAktif==="ketik"&&merkKetik!==""&&merkTampil(merkKetik)===null&&<div style={{fontSize:12,color:"#b91c1c"}}>Merk tidak sah - ketik nama merk.</div>}
            {pilihAktif==="ketik"&&(
              <input value={ketik} onChange={(e)=>setKetik(e.target.value)} maxLength={MAKS_MERK} autoFocus placeholder="Ketik merk yang dikeluarkan" aria-label="Merk lain yang dikeluarkan"
                style={{width:"100%",padding:"10px 12px",borderRadius:10,border:"1.5px solid #cbd5e1",fontSize:16,color:"#0f172a",background:"#fff",fontFamily:"inherit",boxSizing:"border-box" as const}}/>
            )}
            {galatOpsi&&<div role="alert" style={{fontSize:12,color:"#b45309"}}>{galatOpsi}</div>}
          </div>
        )}
        {ganti&&(
          <div style={{marginTop:10,padding:10,borderRadius:10,background:"#fff7ed",border:"1px solid #fed7aa"}}>
            <div style={{fontSize:12,fontWeight:800,color:"#9a3412",marginBottom:6}}>Alasan penggantian merk (wajib)</div>
            <div role="radiogroup" aria-label="Alasan penggantian merk" style={{display:"flex",flexDirection:"column",gap:6}}>
              {cepat.map((t,i)=>(
                <button key={i} type="button" role="radio" aria-checked={alasanJenis===String(i)} onClick={()=>setAlasanJenis(String(i))} style={pilihStyle(alasanJenis===String(i))}>{alasanJenis===String(i)?"✓ ":""}{t}</button>
              ))}
              <button type="button" role="radio" aria-checked={alasanJenis==="lain"} onClick={()=>setAlasanJenis("lain")} style={pilihStyle(alasanJenis==="lain")}>{alasanJenis==="lain"?"✓ ":""}Lainnya...</button>
              {alasanJenis==="lain"&&(
                <textarea value={alasanLain} onChange={(e)=>setAlasanLain(e.target.value)} maxLength={MAKS_ALASAN_MERK} rows={2} placeholder="Tulis alasannya" aria-label="Alasan lain"
                  style={{width:"100%",padding:"8px 10px",borderRadius:10,border:"1.5px solid #cbd5e1",fontSize:16,color:"#0f172a",background:"#fff",fontFamily:"inherit",boxSizing:"border-box" as const,resize:"vertical" as const}}/>
              )}
            </div>
            {!alasanSah&&<div aria-live="polite" style={{fontSize:12,color:"#b91c1c",marginTop:6}}>{alasanJenis==="lain"?`Tulis alasan minimal ${MIN_ALASAN_MERK} huruf.`:"Pilih alasan penggantian merk."}</div>}
          </div>
        )}

        <div style={{display:"flex",gap:8,marginTop:14,position:"sticky",bottom:-20,background:"#fff",padding:"10px 0 4px",marginBottom:-4}}>
          <button onClick={onCancel} disabled={submitting} style={{flex:1,padding:"10px",minHeight:44,borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#5a6a89",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Batal</button>
          <button onClick={konfirmasi} disabled={!bisaKonfirmasi||submitting}
            style={{flex:1,padding:"10px",minHeight:44,borderRadius:10,border:"none",background:!bisaKonfirmasi||submitting?"#94a3b8":"#15803d",color:"#fff",fontWeight:700,fontSize:13,cursor:!bisaKonfirmasi||submitting?"default":"pointer",fontFamily:"inherit"}}>
            {submitting?"Menyimpan...":ganti?"Konfirmasi (merk diganti)":"Konfirmasi"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PermintaanGudangTab({user}:{user:any}){
  const adminName=user?.nama||user?.name||"Gudang";
  const[jenisTab,setJenisTab]=useState<"BBMB"|"BBMU"|"HUTANG">("BBMB");
  // Filter tanggal per hari (REVISI 2 Sep 2026) - discope ke tanggal permintaan dibuat
  // (permintaan.created_at), pola sama kayak RiwayatGudangTab.
  const[tanggal,setTanggal]=useState(getLocalDateStr());

  // Titik merah "belum dibaca" per sub-tab (REVISI 2 Sep 2026) - Gudang cuma 1 login SHARED
  // (operator_users gak punya baris per-individu buat divisi gudang), jadi status "sudah dibaca"
  // gak bisa disimpan di localStorage (beda device/sesi = beda status) - harus di tabel DB
  // (gudang_read_state) biar konsisten buat siapapun yang pakai login itu.
  // REVISI (7 Sep 2026, fitur approval admin) - dulu sumbernya permintaan.created_at (kapan
  // OPERATOR submit). Sekarang item baru gak langsung nongol ke Gudang - harus disetujui admin
  // dulu (status jadi 'pending', disetujui_admin_at keisi). Dot ini harus nyala pas item BENAR-
  // BENAR baru muncul ke Gudang (disetujui_admin_at), bukan pas operator submit - kalau tetap
  // pakai created_at, dot bisa nyala buat permintaan yang itemnya masih 'menunggu_admin' (Gudang
  // buka tab tapi gak ada apa-apa buat diproses, membingungkan).
  const[unread,setUnread]=useState<Record<"BBMB"|"BBMU",boolean>>({BBMB:false,BBMU:false});

  const checkUnread=async()=>{
    // (15 Okt 2026, audit paginasi) dulu permintaan per jenis dibaca tanpa .range() (BBMB 218 baris & tumbuh cepat ->
    // terpotong di 1000) & tanpa cek error. Sekarang semua halaman, id dicek per kelompok 200 (batas panjang URL),
    // semua hasil dicek; gagal = tanda "belum dibaca" TIDAK diubah (bukan diam-diam jadi false).
    try{
      const{data:readState,error:rsErr}=await supabase.from("gudang_read_state").select("*");
      if(rsErr)throw rsErr;
      const readMap:Record<string,string>={};
      (readState||[]).forEach((r:any)=>{readMap[r.tab]=r.last_read_at;});
      const results:Record<"BBMB"|"BBMU",boolean>={BBMB:false,BBMU:false};
      for(const t of["BBMB","BBMU"] as const){
        const lastRead=readMap[t]||"1970-01-01T00:00:00Z";
        const perms=await fetchAllPaged((from,to)=>supabase.from("permintaan").select("id").eq("jenis",t).order("id").range(from,to));
        const permIds=perms.map((p:any)=>p.id);
        let ada=false;
        for(let i=0;i<permIds.length&&!ada;i+=200){
          const{count,error:cErr}=await supabase.from("permintaan_item").select("id",{count:"exact",head:true})
            .in("permintaan_id",permIds.slice(i,i+200)).eq("status","pending").gt("disetujui_admin_at",lastRead);
          if(cErr)throw cErr;
          ada=(count||0)>0;
        }
        results[t]=ada;
      }
      setUnread(results);
    }catch(err:any){console.error("[Gudang] gagal cek permintaan belum dibaca:",err);}
  };
  const markRead=async(t:"BBMB"|"BBMU")=>{
    setUnread(prev=>({...prev,[t]:false}));
    await supabase.from("gudang_read_state").upsert({tab:t,last_read_at:new Date().toISOString()});
  };

  // Badge angka Hutang (5 Sep 2026) - beda mekanisme dari unread-dot BBMB/BBMU di atas (yang
  // titik biner "ada yang belum dibaca"). Ini ANGKA JUMLAH BARIS outstanding (is_hutang=true
  // AND status='pending') - TIDAK boleh "hilang cuma karena dilihat", cuma berkurang kalau
  // hutangnya beneran diproses (lunas atau sisa berkurang jadi row hutang baru yang lebih kecil
  // - count row pending tetap jalan otomatis ngikutin apa pun perubahannya).
  const[hutangCount,setHutangCount]=useState(0);
  const fetchHutangCount=async()=>{
    const{count,error}=await supabase.from("permintaan_item").select("id",{count:"exact",head:true}).eq("is_hutang",true).eq("status","pending");
    if(error){console.error("[Gudang] hitung hutang gagal - angka lama dipertahankan:",error);return;} // (22 Okt 2026)
    setHutangCount(count||0);
  };

  // Dot merah di date picker (6 Sep 2026) - tanggal yang punya permintaan BELUM DISUBMIT
  // (status='pending', is_hutang=false, gabungan BBMB+BBMU krn date picker-nya SATU dipakai
  // bareng kedua sub-tab). Query SEKALI per bulan yang lagi keliatan di kalender (bukan per
  // tanggal) - dipicu DatePickerField.onVisibleMonthChange, hasil bulan-nya disimpan di ref
  // biar bisa di-refetch dari listener realtime tanpa closure basi.
  const[dotDates,setDotDates]=useState<Set<string>>(new Set());
  const dotMonthRef=useRef<{year:number,month:number}|null>(null);
  // REVISI (7 Sep 2026, fitur approval admin) - dulu tanggal dot dari permintaan.created_at
  // (kapan operator submit). Sekarang dari disetujui_admin_at item (kapan BENAR-BENAR muncul ke
  // Gudang) - sama alasan checkUnread di atas. Gak perlu lookup permintaan.jenis lagi sama sekali
  // (permintaan_item gak punya jenis lain selain lewat permintaan BBMB/BBMU, cukup filter item
  // langsung - lebih simpel & sekali query drpd 2-step kayak sebelumnya).
  const fetchDotDates=async(year:number,month:number)=>{
    const{startIso:start,endIso:end}=rentangBulanLokal(year,month); // (18 Okt 2026) bulan menurut jam HP (WIB)
    const items=await fetchAllPaged((from,to)=>supabase.from("permintaan_item").select("disetujui_admin_at")
      .eq("status","pending").eq("is_hutang",false).gte("disetujui_admin_at",start).lte("disetujui_admin_at",end).order("id").range(from,to));
    const dates=new Set<string>();
    items.forEach((it:any)=>{if(it.disetujui_admin_at)dates.add(tanggalLokalDari(it.disetujui_admin_at));});
    setDotDates(dates);
  };
  const handleVisibleMonthChange=(year:number,month:number)=>{
    dotMonthRef.current={year,month};
    fetchDotDates(year,month);
  };

  useEffect(()=>{
    checkUnread();
    markRead("BBMB"); // tab default (BBMB) ke-mark dibaca begitu layar ini dibuka
    fetchHutangCount();
    const ch=supabase.channel("realtime-gudang-unread")
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"permintaan_item"},checkUnread)
      .subscribe();
    const chHutang=supabase.channel("realtime-gudang-hutang-count")
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},fetchHutangCount)
      .subscribe();
    const chDots=supabase.channel("realtime-gudang-permintaan-dots")
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},()=>{if(dotMonthRef.current)fetchDotDates(dotMonthRef.current.year,dotMonthRef.current.month);})
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"permintaan"},()=>{if(dotMonthRef.current)fetchDotDates(dotMonthRef.current.year,dotMonthRef.current.month);})
      .subscribe();
    return()=>{supabase.removeChannel(ch);supabase.removeChannel(chHutang);supabase.removeChannel(chDots);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  const handleTabChange=(k:"BBMB"|"BBMU"|"HUTANG")=>{
    setJenisTab(k);
    if(k!=="HUTANG")markRead(k);
  };

  return(
    <div style={{padding:16}} className="fi">
      <SectionCard icon="📋" title="Permintaan Masuk" subtitle="Proses permintaan BBMB & BBMU dari operator">
        <SegmentedControl options={[
          {key:"BBMB",label:"BBMB (Bantu)",icon:"🧰",dot:unread.BBMB},
          {key:"BBMU",label:"BBMU (Utama)",icon:"⚙️",dot:unread.BBMU},
          {key:"HUTANG",label:"Hutang",icon:"🧾",badge:hutangCount},
        ]} value={jenisTab} onChange={handleTabChange}/>
        {jenisTab==="HUTANG"?(
          <HutangList adminName={adminName}/>
        ):(
          <>
            <div style={{marginBottom:14}}><DatePickerField value={tanggal} onChange={setTanggal} markedDates={dotDates} onVisibleMonthChange={handleVisibleMonthChange}/></div>
            <PermintaanList jenis={jenisTab} adminName={adminName} tanggal={tanggal}/>
          </>
        )}
      </SectionCard>
    </div>
  );
}

// ================= BBMB & BBMU (1 komponen, persis sama) =================
function PermintaanList({jenis,adminName,tanggal}:{jenis:"BBMB"|"BBMU";adminName:string;tanggal:string}){
  const[loading,setLoading]=useState(true);
  const[permMap,setPermMap]=useState<Record<number,any>>({});
  const[itemsByPerm,setItemsByPerm]=useState<Record<number,any[]>>({});
  // (26 Nov 2026) PENANDA "qty dikoreksi Admin" - item menunggu disiapkan yang qty-nya dikoreksi Admin (sumber admin_*),
  // supaya Gudang tidak menyiapkan angka lama. Dimuat ulang tiap fetchData (realtime permintaan_item ikut memicu).
  const[koreksiAdminMap,setKoreksiAdminMap]=useState<Record<number,KoreksiPermintaan[]>>({});
  const[galatPenanda,setGalatPenanda]=useState(false);
  const[rejectTarget,setRejectTarget]=useState<any|null>(null);
  const[rejectCatatan,setRejectCatatan]=useState("");
  const[submittingId,setSubmittingId]=useState<number|null>(null);
  const[qtyTarget,setQtyTarget]=useState<any|null>(null); // fitur Hutang, 5 Sep 2026

  // silent (5 Sep 2026, fix pola sama RiwayatGudangTab.tsx) - fetchData dipicu ulang oleh
  // realtime SETIAP kali ada perubahan permintaan_item, TERMASUK aksi submit/reject admin
  // gudang sendiri (yang udah manggil fetchData() langsung juga - lihat handleQtyConfirm/
  // setItemStatus di bawah). Tanpa ini, tiap 1 klik submit/reject bikin list "berkedip" DUA
  // KALI (sekali dari panggilan langsung, sekali lagi dari realtime echo) - admin gudang yang
  // proses banyak item berturut-turut bakal ngerasa keganggu banget.
  const fetchData=async(silent=false)=>{
    if(!silent)setLoading(true);
    // Discope ke tanggal permintaan DIBUAT (bukan tanggal item-nya diproses) - fetch perms dulu
    // (di-filter tanggal+jenis), baru ambil item punya perm-perm itu.
    const{startIso,endIso}=rentangHariLokal(tanggal); // (18 Okt 2026) hari menurut jam HP (WIB), bukan UTC
    const perms=await fetchAllPaged((from,to)=>supabase.from("permintaan").select("*").eq("jenis",jenis)
      .gte("created_at",startIso).lte("created_at",endIso).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from,to));
    if(perms.length===0){setPermMap({});setItemsByPerm({});if(!silent)setLoading(false);return;}
    const permIds=perms.map((p:any)=>p.id);
    const allItems=await fetchItemsByPermintaanIds(permIds);
    const pMap:Record<number,any>={};
    perms.forEach((p:any)=>{pMap[p.id]=p;});
    setPermMap(pMap);
    setItemsByPerm(groupItemsByPermintaan(allItems));
    try{
      const peta=await muatKoreksiDisetujui((allItems as {id:number;status?:string}[]).filter(it=>it.status==="pending").map(it=>it.id));
      const hanyaAdmin:Record<number,KoreksiPermintaan[]>={};
      for(const id of Object.keys(peta)){const r=rantaiKoreksi(peta[Number(id)]).filter(koreksiOlehAdmin);if(r.length)hanyaAdmin[Number(id)]=r;}
      setKoreksiAdminMap(hanyaAdmin);setGalatPenanda(false);
    }catch(e){console.error("[Permintaan Gudang] penanda koreksi admin gagal dimuat:",e);setGalatPenanda(true);}
    if(!silent)setLoading(false);
  };

  useEffect(()=>{
    fetchData();
    const ch=supabase.channel(`realtime-gudang-masuk-${jenis}`)
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},()=>fetchData(true))
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"permintaan"},()=>fetchData(true))
      .subscribe();
    return()=>{supabase.removeChannel(ch);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[jenis,tanggal]);

  // Push notif ke divisi pengaju - cari item+perm dari state yang UDAH ADA (itemsByPerm/permMap)
  // SEBELUM update, biar tau divisi tujuan + nama komponen buat isi notif.
  const findItemContext=(itemId:number)=>{
    for(const permId of Object.keys(itemsByPerm)){
      const found=(itemsByPerm[Number(permId)]||[]).find((it:any)=>it.id===itemId);
      if(found)return{item:found,perm:permMap[Number(permId)]};
    }
    return null;
  };

  // Submit sekarang WAJIB lewat QtyEditModal (5 Sep 2026, fitur Hutang) - reject TETAP langsung
  // (gak ada opsi qty parsial buat reject, tolak ya tolak semua sisa qty item itu).
  const handleQtyConfirm=async(qty:number,ganti:GantiMerk|null)=>{
    if(!qtyTarget)return;
    setSubmittingId(qtyTarget.id);
    const ctx=findItemContext(qtyTarget.id);
    const hasil=await prosesSubmitDenganQty(qtyTarget,qty,adminName,ctx?.perm?.divisi,ganti);
    setSubmittingId(null);
    if(hasil==="validasi")return; // ditolak aturan (mis. merk/alasan) - modal tetap terbuka, isian tidak hilang
    setQtyTarget(null);
    fetchData();
  };

  const setItemStatus=async(itemId:number,_status:"reject",catatan?:string)=>{
    if(submittingId!==null)return; // klik ganda
    setSubmittingId(itemId);
    const hasil=await tolakItemGudang(itemId,catatan||"",adminName,findItemContext(itemId));
    setSubmittingId(null);
    if(hasil!==false){setRejectTarget(null);setRejectCatatan("");}
    fetchData();
  };

  const grouped:Record<string,number[]>={};
  Object.values(permMap).forEach((p:any)=>{
    const items=itemsByPerm[p.id]||[];
    if(!items.some((it:any)=>it.status==="pending"))return;
    const key=p.divisi||"-";
    if(!grouped[key])grouped[key]=[];
    grouped[key].push(p.id);
  });
  const divisiKeys=Object.keys(grouped).sort();

  if(loading)return<div style={{textAlign:"center",padding:40,color:WARNA.redup,fontSize:13}}>Memuat...</div>;
  // (26 Nov 2026) penanda koreksi Admin gagal dimuat -> beri tahu, daftar tetap tampil
  const peringatanPenanda=galatPenanda?<div style={{fontSize:11.5,color:"#b45309",background:"#fffbeb",borderRadius:8,padding:"6px 10px",marginBottom:8}}>⚠ Penanda koreksi qty dari Admin gagal dimuat - periksa koneksi. Angka qty di daftar tetap yang terbaru.</div>:null;
  if(divisiKeys.length===0)return<EmptyState title={`Tidak ada permintaan ${jenis}`}
    description={`Semua permintaan ${jenis==="BBMB"?"bantu":"utama"} sudah diproses. Permintaan baru dari operator akan muncul di sini.`}
    tip="Pastikan stok tersedia sebelum memproses permintaan baru."/>;

  return(
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      {peringatanPenanda}
      {divisiKeys.map(divisi=>(
        <div key={divisi}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
            <span style={{background:"#eff6ff",color:WARNA.aksenTeks,border:"1px solid #bfdbfe",borderRadius:6,padding:"3px 10px",fontSize:12,fontWeight:700}}>{DIVISI_LABEL[divisi]||divisi}</span>
            <span style={{color:WARNA.redup,fontWeight:600,fontSize:11}}>{grouped[divisi].length} permintaan</span>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {grouped[divisi].map(permId=>{
              const p=permMap[permId];
              // Fix (3 Sep 2026, bug nyata dilaporkan) - dulu SEMUA item ditampilkan (termasuk yang
              // udah "Sudah Siap"/"Ditolak", nongkrong jadi baris badge) selama card-nya sendiri
              // masih ada item lain yang pending. Sekarang cuma item PENDING yang tampil di sini -
              // begitu 1 item diproses, item itu langsung hilang dari card ini (gak nunggu card-nya
              // sendiri kosong total). Card-nya sendiri baru hilang kalau UDAH gak ada item pending
              // sama sekali (logic grouped di atas, gak berubah).
              const items=(itemsByPerm[permId]||[]).filter((it:any)=>it.status==="pending");
              return(
                <div key={permId} style={{background:"#fff",border:"1.5px solid #e2e8f0",borderRadius:14,padding:"12px 14px",boxShadow:"0 1px 3px rgba(0,0,0,0.04)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:10,gap:8}}>
                    <div style={{minWidth:0}}>
                      <div style={{fontWeight:700,fontSize:13,color:"#1e293b"}}>{p.operator_nama}</div>
                      <div style={{fontSize:11,color:"#64748b",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.proyek||"-"} · {p.panel_nama||"-"}</div>
                    </div>
                    <div style={{fontSize:10,color:WARNA.redup,whiteSpace:"nowrap",flexShrink:0}}>{fmtDateTime(p.created_at)}</div>
                  </div>
                  <div style={{display:"flex",flexDirection:"column",gap:6}}>
                    {items.map((it:any)=>(
                      <div key={it.id} style={{display:"flex",alignItems:"center",gap:8,background:"#f8fafc",borderRadius:9,padding:"8px 10px"}}>
                        <span style={{flex:1,minWidth:0,fontSize:12.5,fontWeight:600,color:"#334155",overflow:"hidden",textOverflow:"ellipsis"}}>
                          {it.nama_komponen} <span style={{color:"#64748b",fontWeight:500}}>×{it.qty}{it.satuan?` ${it.satuan}`:""}</span>
                          <BarisMerk it={it}/>
                          {koreksiAdminMap[it.id]&&(()=>{const r=koreksiAdminMap[it.id];const akhir=r[r.length-1];return(
                            <span title={`Catatan: ${akhir.alasan||"-"}`} style={{display:"block",fontSize:11,color:"#b45309",fontWeight:700,whiteSpace:"normal"}}>
                              ✎ Qty dikoreksi Admin dari {r[0].qty_lama} · {akhir.diajukan_oleh||"-"}: {akhir.alasan||"-"}
                            </span>);})()}
                        </span>
                        <div style={{display:"flex",gap:6,flexShrink:0}}>
                          <button onClick={()=>setQtyTarget(it)} disabled={submittingId===it.id}
                            title="Submit - barang disiapkan"
                            style={{width:30,height:30,borderRadius:8,border:"1px solid #bbf7d0",background:"#f0fdf4",
                              color:"#16a34a",cursor:"pointer",fontSize:15,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>✓</button>
                          <button onClick={()=>{setRejectTarget(it);setRejectCatatan("");}} disabled={submittingId===it.id}
                            title="Reject"
                            style={{width:30,height:30,borderRadius:8,border:"1px solid #fecaca",background:"#fef2f2",
                              color:"#dc2626",cursor:"pointer",fontSize:15,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {qtyTarget&&(
        <QtyEditModal key={qtyTarget.id} item={qtyTarget} submitting={submittingId===qtyTarget.id} onCancel={()=>setQtyTarget(null)} onConfirm={handleQtyConfirm}/>
      )}

      {rejectTarget&&(
        <div onClick={()=>setRejectTarget(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
          <div onClick={(e:any)=>e.stopPropagation()} style={{background:"#fff",borderRadius:16,padding:20,width:"100%",maxWidth:340}}>
            <div style={{fontWeight:800,fontSize:15,color:"#1e293b",marginBottom:4}}>Alasan Reject</div>
            <div style={{fontSize:12,color:"#64748b",marginBottom:12}}>{rejectTarget.nama_komponen} ×{rejectTarget.qty}{rejectTarget.satuan?` ${rejectTarget.satuan}`:""}<BarisMerk it={rejectTarget}/></div>
            <textarea autoFocus value={rejectCatatan} onChange={(e:any)=>setRejectCatatan(e.target.value)}
              placeholder="Contoh: stok kosong..."
              style={{width:"100%",minHeight:70,padding:"10px 12px",borderRadius:10,border:"1.5px solid #fecaca",fontSize:14,fontFamily:"inherit",resize:"vertical" as const,marginBottom:14}}/>
            <div style={{display:"flex",gap:8}}>
              <button onClick={()=>setRejectTarget(null)} style={{flex:1,padding:"10px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Batal</button>
              <button disabled={submittingId!==null} onClick={()=>{if(!rejectCatatan.trim()){alert("Catatan reject wajib diisi");return;}setItemStatus(rejectTarget.id,"reject",rejectCatatan.trim());}}
                style={{flex:1,padding:"10px",borderRadius:10,border:"none",background:"#dc2626",color:"#fff",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Konfirmasi</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ================= HUTANG (5 Sep 2026) - sisa pemenuhan sebagian, bisa dicicil ==============
// TANPA filter tanggal (beda dari PermintaanList di atas) - hutang bisa lintas hari, harus
// TETAP muncul sampai beneran lunas, gak scoped ke tanggal permintaan dibuat. Query langsung
// is_hutang=true AND status='pending' (row yang masih outstanding), grup per divisi sama
// persis pola PermintaanList - submit/reject-nya REUSE prosesSubmitDenganQty/QtyEditModal yang
// sama, jadi cicilan lanjutan (masih ada sisa lagi) otomatis jalan lewat jalur yang sama.
function HutangList({adminName}:{adminName:string}){
  const[loading,setLoading]=useState(true);
  const[permMap,setPermMap]=useState<Record<number,any>>({});
  const[itemsByPerm,setItemsByPerm]=useState<Record<number,any[]>>({});
  const[rejectTarget,setRejectTarget]=useState<any|null>(null);
  const[rejectCatatan,setRejectCatatan]=useState("");
  const[qtyTarget,setQtyTarget]=useState<any|null>(null);
  const[submittingId,setSubmittingId]=useState<number|null>(null);

  // silent - sama fix RiwayatGudangTab.tsx/PermintaanList di atas, biar list gak "berkedip"
  // dobel tiap submit/reject/cicil hutang.
  const fetchData=async(silent=false)=>{
    if(!silent)setLoading(true);
    const hutangItems=await fetchAllPaged((from,to)=>supabase.from("permintaan_item").select("*").eq("is_hutang",true).eq("status","pending").order("id").range(from,to));
    if(hutangItems.length===0){setPermMap({});setItemsByPerm({});if(!silent)setLoading(false);return;}
    const permIds=[...new Set(hutangItems.map((it:any)=>it.permintaan_id))];
    const perms=await bacaSemuaPerPotongan(permIds,(bagian,from,to)=>supabase.from("permintaan").select("*").in("id",bagian).order("id").range(from,to));
    const pMap:Record<number,any>={};
    perms.forEach((p:any)=>{pMap[p.id]=p;});
    setPermMap(pMap);
    setItemsByPerm(groupItemsByPermintaan(hutangItems));
    if(!silent)setLoading(false);
  };

  useEffect(()=>{
    fetchData();
    const ch=supabase.channel("realtime-gudang-hutang-list")
      .on("postgres_changes",{event:"*",schema:"public",table:"permintaan_item"},()=>fetchData(true))
      .subscribe();
    return()=>{supabase.removeChannel(ch);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  const findItemContext=(itemId:number)=>{
    for(const permId of Object.keys(itemsByPerm)){
      const found=(itemsByPerm[Number(permId)]||[]).find((it:any)=>it.id===itemId);
      if(found)return{item:found,perm:permMap[Number(permId)]};
    }
    return null;
  };

  const handleQtyConfirm=async(qty:number,ganti:GantiMerk|null)=>{
    if(!qtyTarget)return;
    setSubmittingId(qtyTarget.id);
    const ctx=findItemContext(qtyTarget.id);
    const hasil=await prosesSubmitDenganQty(qtyTarget,qty,adminName,ctx?.perm?.divisi,ganti);
    setSubmittingId(null);
    if(hasil==="validasi")return; // ditolak aturan (mis. merk/alasan) - modal tetap terbuka, isian tidak hilang
    setQtyTarget(null);
    fetchData();
  };

  const doReject=async(itemId:number,catatan:string)=>{
    if(submittingId!==null)return; // klik ganda
    setSubmittingId(itemId);
    const hasil=await tolakItemGudang(itemId,catatan,adminName,findItemContext(itemId));
    setSubmittingId(null);
    if(hasil!==false){setRejectTarget(null);setRejectCatatan("");}
    fetchData();
  };

  const grouped:Record<string,number[]>={};
  Object.values(permMap).forEach((p:any)=>{
    const key=p.divisi||"-";
    if(!grouped[key])grouped[key]=[];
    grouped[key].push(p.id);
  });
  const divisiKeys=Object.keys(grouped).sort();

  if(loading)return<div style={{textAlign:"center",padding:40,color:WARNA.redup,fontSize:13}}>Memuat...</div>;
  if(divisiKeys.length===0)return<EmptyState title="Tidak ada Hutang"
    description="Semua permintaan sudah dipenuhi penuh. Hutang muncul otomatis kalau qty yang dikeluarkan kurang dari yang diminta."
    tip="Hutang bisa dicicil bertahap sampai benar-benar lunas."/>;

  return(
    <div style={{display:"flex",flexDirection:"column",gap:18}}>
      {divisiKeys.map(divisi=>(
        <div key={divisi}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
            <span style={{background:"#fef2f2",color:"#dc2626",border:"1px solid #fecaca",borderRadius:6,padding:"3px 10px",fontSize:12,fontWeight:700}}>{DIVISI_LABEL[divisi]||divisi}</span>
            <span style={{color:WARNA.redup,fontWeight:600,fontSize:11}}>{grouped[divisi].length} hutang</span>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {grouped[divisi].map(permId=>{
              const p=permMap[permId];
              const items=itemsByPerm[permId]||[];
              return(
                <div key={permId} style={{background:"#fff",border:"1.5px solid #fecaca",borderRadius:14,padding:"12px 14px",boxShadow:"0 1px 3px rgba(0,0,0,0.04)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:10,gap:8}}>
                    <div style={{minWidth:0}}>
                      <div style={{fontWeight:700,fontSize:13,color:"#1e293b"}}>{p.operator_nama}</div>
                      <div style={{fontSize:11,color:"#64748b",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.proyek||"-"} · {p.panel_nama||"-"}</div>
                    </div>
                    <div style={{fontSize:10,color:WARNA.redup,whiteSpace:"nowrap",flexShrink:0}}>{fmtDateTime(p.created_at)}</div>
                  </div>
                  <div style={{display:"flex",flexDirection:"column",gap:6}}>
                    {items.map((it:any)=>(
                      <div key={it.id} style={{display:"flex",alignItems:"center",gap:8,background:"#fef2f2",borderRadius:9,padding:"8px 10px"}}>
                        <span style={{flex:1,minWidth:0,fontSize:12.5,fontWeight:600,color:"#334155",overflow:"hidden",textOverflow:"ellipsis"}}>
                          {it.nama_komponen} <span style={{color:"#dc2626",fontWeight:700}}>Hutang ×{it.qty}{it.satuan?` ${it.satuan}`:""}</span>
                          {it.qty_diminta_awal&&<span style={{color:WARNA.redup,fontWeight:500}}> (dari {it.qty_diminta_awal})</span>}
                          <BarisMerk it={it}/>
                        </span>
                        <div style={{display:"flex",gap:6,flexShrink:0}}>
                          <button onClick={()=>setQtyTarget(it)} disabled={submittingId===it.id}
                            title="Submit - barang disiapkan"
                            style={{width:30,height:30,borderRadius:8,border:"1px solid #bbf7d0",background:"#f0fdf4",
                              color:"#16a34a",cursor:"pointer",fontSize:15,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>✓</button>
                          <button onClick={()=>{setRejectTarget(it);setRejectCatatan("");}} disabled={submittingId===it.id}
                            title="Reject"
                            style={{width:30,height:30,borderRadius:8,border:"1px solid #fecaca",background:"#fef2f2",
                              color:"#dc2626",cursor:"pointer",fontSize:15,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {qtyTarget&&(
        <QtyEditModal key={qtyTarget.id} item={qtyTarget} submitting={submittingId===qtyTarget.id} onCancel={()=>setQtyTarget(null)} onConfirm={handleQtyConfirm}/>
      )}

      {rejectTarget&&(
        <div onClick={()=>setRejectTarget(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
          <div onClick={(e:any)=>e.stopPropagation()} style={{background:"#fff",borderRadius:16,padding:20,width:"100%",maxWidth:340}}>
            <div style={{fontWeight:800,fontSize:15,color:"#1e293b",marginBottom:4}}>Alasan Reject</div>
            <div style={{fontSize:12,color:"#64748b",marginBottom:12}}>{rejectTarget.nama_komponen} ×{rejectTarget.qty}{rejectTarget.satuan?` ${rejectTarget.satuan}`:""}<BarisMerk it={rejectTarget}/></div>
            <textarea autoFocus value={rejectCatatan} onChange={(e:any)=>setRejectCatatan(e.target.value)}
              placeholder="Contoh: masih belum ada stok..."
              style={{width:"100%",minHeight:70,padding:"10px 12px",borderRadius:10,border:"1.5px solid #fecaca",fontSize:14,fontFamily:"inherit",resize:"vertical" as const,marginBottom:14}}/>
            <div style={{display:"flex",gap:8}}>
              <button onClick={()=>setRejectTarget(null)} style={{flex:1,padding:"10px",borderRadius:10,border:"1px solid #e2e8f0",background:"#f8fafc",color:"#64748b",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Batal</button>
              <button disabled={submittingId!==null} onClick={()=>{if(!rejectCatatan.trim()){alert("Catatan reject wajib diisi");return;}doReject(rejectTarget.id,rejectCatatan.trim());}}
                style={{flex:1,padding:"10px",borderRadius:10,border:"none",background:"#dc2626",color:"#fff",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>Konfirmasi</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
