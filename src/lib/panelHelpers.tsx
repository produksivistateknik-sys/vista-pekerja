import { supabase } from "./supabase";
import { ALL_PROSES, KOMPONEN_PROSES_MAP } from "./panelTypes";
import { kodeDikecualikan, PROSES_MEKANIK_TANDA, type PetaDikecualikan } from "./kodeDikecualikan";

// QC TEST/PACKING itu proses whole-panel (penanda), bukan proses per-komponen - selalu relevan
// apapun kode-nya. Cermin dari PROSES_TANPA_MAPPING_KOMPONEN di
// vista-teknik/src/lib/panelHelpers.ts (NAMEPLATE/YELLOWMARK gak disalin ke sini - dua penanda
// itu gak pernah lewat OperatorView/computeProsesStatus, murni Rencana Harian Vista Teknik).
export const PROSES_TANPA_MAPPING_KOMPONEN=["QC TEST","PACKING"];

// Cermin dari isKomponenRelevant/getRelevantProsesForKode di
// vista-teknik/src/lib/panelHelpers.ts - beda cuma relevanSet/hasMappingSet di sini diterima
// sebagai parameter eksplisit (dari bom_proses_relevan yang di-fetch lokal di OperatorView),
// bukan dibaca dari module-global state kayak GLOBAL_PROSES_RELEVAN_SET di Vista Teknik (repo
// ini gak punya infra global-state itu, cuma OperatorView yang butuh, jadi gak perlu dibikin).
// GUARD KERAS (16 Sep 2026, cermin dari guard yang sama di vista-teknik/src/lib/panelHelpers.ts,
// fix ghost-BUSBAR-badge 10 Sep 2026) - BUSBAR bukan proses per-komponen-mekanikal, progress-nya
// 100% di pseudo-komponen (LINE/NETRAL/GROUND/dst) via checklist, bukan lewat kode BOM mekanikal
// manapun. Selalu return false/exclude di sini, GAK PEDULI isi bom_proses_relevan ATAU
// KOMPONEN_PROSES_MAP - dua-duanya sumber data yang bisa basi/salah (lihat komentar
// KOMPONEN_PROSES_MAP di panelTypes.ts). Defense-in-depth: fix di map SAJA gampang keulang basi
// lagi kalau lupa disinkron manual - guard di sini gak bergantung ke situ sama sekali.
// JENIS PANEL "BUSBAR" (17 Okt 2026, permintaan user) - CERMIN vista-teknik lib/panelHelpers.ts
// TIPE_PANEL_BUSBAR_SAJA: pekerjaannya HANYA proses BUSBAR (tanpa proses mekanik, tanpa QC TEST/PACKING/
// NAMEPLATE/YELLOWMARK). Tahap busbar: 2 tahap Fabrikasi/Plating (tanpa Heat-Shrink & Pasang) utk semua komponen
// (getUrutanTahapBusbar, keputusan user 20 Okt 2026; 19 Okt 3 tahap, 17 Okt sama dgn jenis lain). Kalau diubah, ubah keduanya.
export const TIPE_PANEL_BUSBAR_SAJA=new Set<string>(["BUSBAR"]);
// (17 Okt 2026) jenis busbar-saja juga TANPA Nameplate/Yellowmark (cermin prosesBerlakuUntukTipe vista-teknik)
export const punyaNameplateYellowmark=(tipe:string|undefined|null):boolean=>!(tipe&&TIPE_PANEL_BUSBAR_SAJA.has(tipe));
export const isKomponenRelevant=(kode:string,tipe:string,proses:string,relevanSet:Set<string>,hasMappingSet:Set<string>):boolean=>{
  if(proses==="BUSBAR")return false;
  if(TIPE_PANEL_BUSBAR_SAJA.has(tipe))return false; // komponen BOM jenis busbar-saja tidak relevan ke proses apa pun
  if(PROSES_TANPA_MAPPING_KOMPONEN.includes(proses))return true;
  const mapKey=kode+"|"+tipe;
  if(hasMappingSet.has(mapKey)){
    return relevanSet.has(kode+"|"+tipe+"|"+proses);
  }
  const relevanProses=KOMPONEN_PROSES_MAP[kode];
  if(!relevanProses)return true;
  return relevanProses.includes(proses);
};
export function getRelevantProsesForKode(kode:string,tipe:string,relevanSet:Set<string>,hasMappingSet:Set<string>):string[]{
  if(TIPE_PANEL_BUSBAR_SAJA.has(tipe))return []; // (17 Okt 2026) jenis busbar-saja
  const mapKey=kode+"|"+tipe;
  const base=(hasMappingSet.has(mapKey)
    ? ALL_PROSES.filter((pr:string)=>relevanSet.has(kode+"|"+tipe+"|"+pr))
    : (KOMPONEN_PROSES_MAP[kode]||[]))
    .filter((pr:string)=>pr!=="BUSBAR"); // guard sama seperti isKomponenRelevant di atas
  return [...new Set([...base,...PROSES_TANPA_MAPPING_KOMPONEN])];
}

// ── Kunci urutan progres (22 Okt 2026, menggantikan cap khusus MEKANIK 29 Sep 2026) - CERMIN trigger DB
// panels_validate_urutan_progres (vista-teknik migration 20261022010000). ATURAN = tabel public.urutan_proses
// (SATU sumber, sama dgn trigger, peringatan Raw Schedule & K17/K18) - dimuat sekali di OperatorView
// (muatAturanUrutan). Pasangan mode 'kunci' (22 Okt 2026): POTONG>BENDING>STEL>FINISHING>RENDAM>PAINTING>RAKIT;
// PASANG KOMPONEN & WIRING = 'peringatan' (tidak dicap). Pendahulu = kandidat pertama yang relevan
// (bom_proses_relevan); kode tanpa mapping sama sekali = semua relevan (sama dgn trigger). Gagal muat = aturan
// kosong = tidak ada cap (lebih aman gak nge-cap daripada nge-cap salah; server tetap menolak).
// Kasus asal: AGIS LVMDP F3B.34 (BENDING > POTONG, 29 Sep) & 521 Box Control FS.5 (PAINTING 3/3 > RENDAM 2/3, 21 Okt).
export type AturanUrutan={proses:string;pendahulu:string[];mode:'kunci'|'peringatan'};
let ATURAN_URUTAN:AturanUrutan[]=[];
export const ambilAturanUrutan=()=>ATURAN_URUTAN;
export async function muatAturanUrutan(db:any):Promise<boolean>{
  const{data,error}=await db.from('urutan_proses').select('proses,pendahulu,mode').order('proses').range(0,999);
  if(error){console.error('[urutan proses] gagal memuat urutan_proses - cap qty urutan dimatikan sementara:',error);ATURAN_URUTAN=[];return false;}
  ATURAN_URUTAN=(data||[]).map((r:any)=>({proses:r.proses,pendahulu:r.pendahulu||[],mode:r.mode}));
  return true;
}
const relevanUrutan=(kode:string,tipe:string,proses:string,relevanSet:Set<string>,hasMappingSet:Set<string>)=>
  !hasMappingSet.has(`${kode}|${tipe}`)||relevanSet.has(`${kode}|${tipe}|${proses}`);
// (T2, 30 Des 2026) bertanda = proses mekanik yang ditandai admin utk kode ini (prosesMekanikBertanda). Sama dgn trigger
// panels_validate_urutan_progres versi 20261230010000: proses yang dicek sendiri bertanda -> tidak dicap; pendahulu bertanda
// dilewati -> kandidat relevan berikutnya. Kosong / tidak diberikan -> sama persis dgn sebelum T2.
const pendahuluKunci=(kode:string,tipe:string,proses:string,relevanSet:Set<string>,hasMappingSet:Set<string>,bertanda?:ReadonlySet<string>|null):string|null=>{
  const r=ATURAN_URUTAN.find(x=>x.proses===proses&&x.mode==='kunci');
  if(!r||!r.pendahulu.length||bertanda?.has(proses)||!relevanUrutan(kode,tipe,proses,relevanSet,hasMappingSet))return null;
  return r.pendahulu.find(p=>relevanUrutan(kode,tipe,p,relevanSet,hasMappingSet)&&!bertanda?.has(p))||null;
};
// Himpunan proses mekanik (PROSES_MEKANIK_TANDA) yang bertanda aktif utk panel x kode (per kode; '*' mekanik diabaikan peta,
// server menolaknya lewat CHECK). Peta kosong (flag mati / belum termuat) -> himpunan kosong.
export function prosesMekanikBertanda(panelId:unknown,kode:string,petaTanda:PetaDikecualikan):Set<string>{
  return new Set(PROSES_MEKANIK_TANDA.filter(p=>kodeDikecualikan(panelId,p,kode,petaTanda)));
}
// null = proses ini gak dicap (bukan pasangan 'kunci', proses pertama, gak relevan buat kode ini, atau bertanda).
export function getUrutanCap(kode:string,tipe:string,proses:string,progress:any,relevanSet:Set<string>,hasMappingSet:Set<string>,bertanda?:ReadonlySet<string>|null):{prosesSebelum:string;pctSebelum:number}|null{
  const a=pendahuluKunci(kode,tipe,proses,relevanSet,hasMappingSet,bertanda);
  return a?{prosesSebelum:a,pctSebelum:Number(progress?.[a])||0}:null;
}
// Qty terbesar yang pct-nya (rumus SAMA PERSIS updateQtyProses: round(qty/qtyKomp*100), maks 100)
// masih <= pctMaks - trigger bandingin angka PERSEN, jadi batas qty diturunkan dari persen.
export function maxQtyUntukPct(qtyKomp:number,pctMaks:number):number{
  let q=qtyKomp;
  while(q>0&&Math.min(100,Math.round((q/qtyKomp)*100))>pctMaks)q--;
  return q;
}
// Batas BAWAH (29 Sep 2026, digeneralisasi 22 Okt 2026) - pasangan dari getUrutanCap, trigger yang SAMA: proses ini
// gak boleh DI BAWAH proses sesudahnya yang dikunci ke proses ini (mis. koreksi turun RENDAM di bawah PAINTING).
// Kalau beberapa proses sesudah (mis. tidak ada), diambil yang persennya tertinggi. null = tidak membatasi.
export function getUrutanFloor(kode:string,tipe:string,proses:string,progress:any,relevanSet:Set<string>,hasMappingSet:Set<string>,bertanda?:ReadonlySet<string>|null):{prosesSesudah:string;pctSesudah:number}|null{
  let hasil:{prosesSesudah:string;pctSesudah:number}|null=null;
  if(bertanda?.has(proses))return null; // (T2) proses ini sendiri bertanda: bukan pendahulu siapa pun (trigger melewatinya)
  for(const r of ATURAN_URUTAN){
    if(r.mode!=='kunci'||pendahuluKunci(kode,tipe,r.proses,relevanSet,hasMappingSet,bertanda)!==proses)continue;
    const pct=Number(progress?.[r.proses])||0;
    if(pct>0&&(!hasil||pct>hasil.pctSesudah))hasil={prosesSesudah:r.proses,pctSesudah:pct};
  }
  return hasil;
}
// Qty terkecil yang pct-nya (rumus sama maxQtyUntukPct) sudah >= pctMin.
export function minQtyUntukPct(qtyKomp:number,pctMin:number):number{
  if(pctMin<=0)return 0;
  let q=0;
  while(q<qtyKomp&&Math.min(100,Math.round((q/qtyKomp)*100))<pctMin)q++;
  return q;
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS panel/checklist/progress - dipisah dari App.tsx (Sprint 5, 5 Agu 2026)
// ─────────────────────────────────────────────────────────────────────────────

// Key timer client-side: sama kayak sebelumnya buat semua proses (gak ada suffix), TAPI
// buat BUSBAR (yang punya tahap FABRIKASI/PLATING/HEATSHRINK/PASANG) ditambah suffix tahap
// biar tiap tahap punya status Mulai/Selesai sendiri-sendiri, gak ketuker.
export function timerKey(panelId:number,kode:string,proses:string,pekerjaId:number,tahap?:string|null){
  return `${panelId}_${kode}_${proses}_${pekerjaId}`+(tahap?`_${tahap}`:"");
}
// Urutan tahap BUSBAR - COUPLER/GROUND/COUPLE-AN skip HEAT-SHRINK, semua jenis lain (termasuk
// BUSDUCT) lewat 4 tahap penuh. COUPLE-AN ditambah 23 Sep 2026 - WAJIB SAMA PERSIS dengan
// daftar pengecualian di trigger DB panels_validate_busbar_cap_progress (migration terpisah) -
// kalau beda, operator bisa kekunci progress PASANG (reject keras di trigger, gak ada bypass).
export const BUSBAR_URUTAN_TAHAP_LENGKAP=["FABRIKASI","PLATING","HEATSHRINK","PASANG"];
export const BUSBAR_URUTAN_TAHAP_SINGKAT=["FABRIKASI","PLATING","PASANG"];
// (20 Okt 2026) jenis panel BUSBAR (busbar-saja): hanya Fabrikasi + Plating.
export const BUSBAR_URUTAN_TAHAP_JENIS_BUSBAR=["FABRIKASI","PLATING"];
export const BUSBAR_TAHAP_LABEL:Record<string,string>={FABRIKASI:"Fabrikasi",PLATING:"Plating",HEATSHRINK:"Heat-Shrink",PASANG:"Pasang"};
// Nama icon tabler (dipakai lewat className={`ti ti-${...}`}) buat kartu grid tahap BUSBAR.
export const BUSBAR_TAHAP_ICON:Record<string,string>={FABRIKASI:"tool",PLATING:"droplet",HEATSHRINK:"flame",PASANG:"plug"};
// tipe (17 Okt 2026): titik masuk aturan tahap per jenis panel. Jenis busbar-saja (TIPE_PANEL_BUSBAR_SAJA) -> SEMUA
// komponen 2 tahap Fabrikasi + Plating (20 Okt 2026, permintaan user "hilangkan proses pasang di jenis panel busbar";
// 19 Okt: 3 tahap tanpa HEATSHRINK). WAJIB sama dgn trigger DB panels_validate_busbar_cap_progress (migration
// vista-teknik 20261020010000).
export function getUrutanTahapBusbar(kode:string,tipe?:string|null):string[]{
  if(tipe&&TIPE_PANEL_BUSBAR_SAJA.has(tipe))return BUSBAR_URUTAN_TAHAP_JENIS_BUSBAR;
  return(kode==="COUPLER"||kode==="GROUND"||kode==="COUPLE-AN")?BUSBAR_URUTAN_TAHAP_SINGKAT:BUSBAR_URUTAN_TAHAP_LENGKAP;
}
// PASANG KOMPONEN 2-tahap (Box Control/Pintu: ASSEMBLING punya Assembling Luar, WIRING punya
// Wiring Control) - export dari sini (7 Agu 2026) biar OperatorView DAN KomponenPasangView
// (tab "Komponen" baru) pakai satu sumber yang sama, gak duplikat literal berisiko kepencar.
export const PASANG_KOMPONEN_TAHAP_KOMPONEN_NAMA=["Box Control","Pintu"];
// (20 Okt 2026, permintaan user) komponen tahap tambahan KHUSUS jenis panel tertentu - OU_FS: Groundplate Control &
// Pintu Dalam dikerjakan Wiring Control, bukan Assembling Luar. Nama sama di jenis lain (mis. "Pintu Dalam" di WM)
// TIDAK ikut. Cermin vista-teknik lib/panelHelpers.ts isKomponenTahapPasang - kalau diubah, ubah keduanya.
export const PASANG_KOMPONEN_TAHAP_PER_TIPE:Record<string,string[]>={OU_FS:["Groundplate Control","Pintu Dalam"]};
// SATU sumber: komponen ini dikerjakan Wiring Control (progres di checklist[kode].pasangKomponenTahap.WIRING)?
export function isKomponenTahapPasang(tipe:string|null|undefined,nama:string):boolean{
  return PASANG_KOMPONEN_TAHAP_KOMPONEN_NAMA.includes(nama)||!!(tipe&&PASANG_KOMPONEN_TAHAP_PER_TIPE[tipe]?.includes(nama));
}
export const PASANG_KOMPONEN_URUTAN_TAHAP=["ASSEMBLING","WIRING"];
export function hitungProgressBusbarGabungan(busbarTahap:any,urutan:string[]):number{
  if(!busbarTahap||urutan.length===0)return 0;
  const total=urutan.reduce((s,t)=>s+(busbarTahap[t]?.progress||0),0);
  return Math.round((total/urutan.length)*10)/10;
}
// pekerja_per_komponen[kode] BIASANYA array flat (id operator) - TAPI buat BUSBAR sekarang
// berbentuk object per-tahap ({FABRIKASI:[id,...],PLATING:[id,...],...}) karena tiap tahap
// butuh operator sendiri-sendiri yang bisa keisi BERSAMAAN (bukan gantian kayak field lain).
// Helper ini aman dipanggil buat kode APAPUN - otomatis balik [] kalau bentuknya bukan array
// (misal ke-panggil buat kode BUSBAR yang datanya object), biar gak ada .map()/.some() crash.
export function getFlatOperatorIds(task:any,kode:string):number[]{
  const v=(task?.pekerja_per_komponen||{})[kode];
  return Array.isArray(v)?v:[];
}
export function getProgressOnDate(cl:any, proses:string, date:string){
  const byDate=cl?.progressByDate?.[proses];
  if(byDate&&byDate[date]!==undefined) return byDate[date];
  return cl?.progress?.[proses]||0;
}
// "Komponen ini SUDAH selesai SEBELUM `tanggal`" (21 Okt 2026, insiden SISWOYO 547 FS.13 STEL: komponen
// selesai 20 Okt terbit lagi di renhar 21 Okt krn rebalance Atur Kapasitas -> operator simpan ulang).
// Basi vs baru selesai hari ini (aturan B.3): TIDAK dianggap selesai-sebelumnya kalau progress terkini <100,
// kalau progressByDate[tanggal]>=100 (selesai/selesai lagi TEPAT hari itu), atau tidak ada catatan tanggal.
// CERMIN PERSIS vista-teknik src/lib/kodeJadwalAktif.ts selesaiSebelumTanggal & cek Kesehatan Data K16 -
// ubah ketiganya bersamaan.
export function selesaiSebelumTanggal(cl:any, proses:string, tanggal:string):boolean{
  if((Number(cl?.progress?.[proses])||0)<100)return false;
  const byDate:Record<string,any>=cl?.progressByDate?.[proses]||{};
  if(Number(byDate[tanggal])>=100)return false;
  if(Object.entries(byDate).some(([t,p])=>t<tanggal&&Number(p)>=100))return true;
  const hist:any[]=cl?.history?.[proses]||[]; // fallback data tanpa progressByDate
  if(hist.some((h:any)=>h?.tanggal===tanggal&&Number(h?.pct)>=100))return false;
  return hist.some((h:any)=>h?.tanggal&&h.tanggal<tanggal&&Number(h?.pct)>=100);
}
// RIWAYAT AKTIF (25 Nov 2026, Tahap 4.2, catatan A) - entri history yang DITULIS SEBELUM koreksi/buka kembali admin
// (entri {koreksi:true}, RPC koreksi_progres_admin) DAN bertanggal SAMA/SESUDAH tanggal koreksi itu tidak lagi dihitung sbg
// "sudah disimpan". Entri tanggal lebih lama dari koreksi tetap aktif (tampilan kartu tanggal lampau tidak berubah). Tanpa
// entri koreksi -> semua entri aktif (perilaku lama persis). Contoh: operator simpan 100 pagi, admin buka kembali ke 75
// siang (tanggal sama), operator klik 100 lagi -> kartu baru tersembunyi setelah Simpan Progress (entri 100 baru).
// Dipakai: penyaring kartu (sudahDisimpan100), existIdx Simpan Progress/Kunci Progress Hari Ini, cek server Simpan ulang,
// penjaga Mulai WIRING. Riwayat TIDAK diubah/dihapus - hanya cara membacanya.
type EntriRiwayat={ts?:string;koreksi?:boolean;tanggal?:string;pct?:number|string;shift?:string|number}|null|undefined;
export type KoreksiRiwayat={ts:number;tanggal:string};
export function daftarKoreksiRiwayat(hist:EntriRiwayat[]|null|undefined):KoreksiRiwayat[]{
  return (hist||[]).filter(h=>h?.koreksi&&h?.ts).map(h=>({ts:Date.parse(String(h?.ts)),tanggal:String(h?.tanggal||'')}));
}
export function entriRiwayatAktif(h:EntriRiwayat,koreksi:KoreksiRiwayat[]):boolean{
  if(!koreksi.length||h?.koreksi)return true;
  const t=h?.ts?Date.parse(h.ts):NaN;
  return !koreksi.some(k=>(Number.isNaN(t)||t<k.ts)&&String(h?.tanggal||'')>=k.tanggal);
}
export function sudahDisimpan100Pada(cl:unknown, proses:string, tanggal:string):boolean{
  const hist:EntriRiwayat[]=(cl as {history?:Record<string,EntriRiwayat[]>}|null|undefined)?.history?.[proses]||[];
  const koreksi=daftarKoreksiRiwayat(hist);
  return hist.some(h=>entriRiwayatAktif(h,koreksi)&&h?.tanggal===tanggal&&h?.pct===100);
}
// TUNTAS & TERSIMPAN (Tahap 4.2, penjaga Mulai WIRING) - ukuran penyembunyi kartu: selesai sebelum tanggal itu
// (selesaiSebelumTanggal, baris tidak dibuat) ATAU kartu tanggal itu disaring (persen tanggal itu 100 & sudah disimpan 100),
// DITAMBAH (tinjauan bug-detector M3) tanpa ikatan tanggal: progres terkini >=100 & ada Simpan 100 (bukan entri koreksi)
// SESUDAH koreksi/buka kembali admin terakhir - menutup celah tanggal kartu (viewDate) != hari kerja (00.00-06.59, kartu
// tanggal lain). Qty naik / buka kembali admin menurunkan progres terkini -> otomatis tidak tuntas.
export function tersimpan100SetelahKoreksiTerakhir(cl:unknown, proses:string):boolean{
  const hist:EntriRiwayat[]=(cl as {history?:Record<string,EntriRiwayat[]>}|null|undefined)?.history?.[proses]||[];
  const kts=Math.max(-Infinity,...daftarKoreksiRiwayat(hist).map(k=>k.ts).filter(t=>!Number.isNaN(t)));
  return hist.some(h=>!h?.koreksi&&Number(h?.pct)>=100&&(kts===-Infinity||(!!h?.ts&&Date.parse(h.ts)>kts)));
}
export function komponenTuntasTersimpan(cl:unknown, proses:string, tanggal:string):boolean{
  const terkini=Number((cl as {progress?:Record<string,unknown>}|null|undefined)?.progress?.[proses])||0;
  return selesaiSebelumTanggal(cl,proses,tanggal)||(getProgressOnDate(cl,proses,tanggal)===100&&sudahDisimpan100Pada(cl,proses,tanggal))
    ||(terkini>=100&&tersimpan100SetelahKoreksiTerakhir(cl,proses));
}
export function getLatestProgress(cl:any, proses:string){
  const byDate=cl?.progressByDate?.[proses];
  if(byDate&&Object.keys(byDate).length>0){
    const dates=Object.keys(byDate).sort();
    return byDate[dates[dates.length-1]];
  }
  return cl?.progress?.[proses]||0;
}
// Ambil progress dari history (sumber paling akurat) - cermin dari
// vista-teknik/src/lib/panelHelpers.ts getProgressFromHistory.
export function getProgressFromHistory(cl:any, proses:string):number{
  const hist=cl?.history?.[proses];
  if(hist&&hist.length>0){
    const sorted=[...hist].sort((a:any,b:any)=>{
      const tA=a.ts||a.tanggal||"";
      const tB=b.ts||b.tanggal||"";
      return tB.localeCompare(tA);
    });
    return sorted[0].pct||0;
  }
  return -1;
}
// Ambil progress terbaik: nilai TERBESAR dari history dan progressByDate/progress (6 Nov 2026, menyusul perbaikan vista-teknik
// cf040de 14 Sep): klik persen tidak menulis history, jadi history bisa tertinggal dan operator keliru terkunci Not Yet.
// Cermin vista-teknik/src/lib/panelHelpers.ts, dijaga npm run cek:cermin.
export function getBestProgress(cl:any, proses:string):number{
  const fromHist=getProgressFromHistory(cl,proses); // -1 kalau history kosong/gak ada
  const fromDate=getLatestProgress(cl,proses); // sudah fallback sendiri ke cl.progress kalau progressByDate kosong
  return Math.max(fromHist,fromDate);
}
// BUG FIX (7 Agu 2026): computeProsesStatus dulu dikasih cl.progress mentah - field itu
// diupdate lewat updatePctManual/updateQtyProses yang salah satunya (updateQtyProses) NULIS
// KE SERVER DI-DEBOUNCE, jadi rawan race sama write lain (klik PCT_STEPS/Kunci Progress) yang
// nulis progressByDate+history duluan - hasilnya cl.progress[proses] bisa nyangkut nilai LAMA
// sendirian walau progressByDate+history udah bener 100% (kejadian nyata: AFIF/FS.4/POTONG/
// CAPACITOR BANK-2, kolom Status di Rencana Harian bilang "Selesai" tapi Status Pipeline bilang
// "In Progress"). Fix: bangun progressMap dari getBestProgress buat SEMUA proses (gating chain-
// nya juga baca proses SEBELUMNYA, harus sumber yang sama), bukan cl.progress mentah.
export function getBestProgressMap(cl:any):Record<string,number>{
  const map:Record<string,number>={};
  ALL_PROSES.forEach(pr=>{map[pr]=getBestProgress(cl,pr);});
  return map;
}
export type ProsesStatus="NOT YET"|"TO DO"|"IN PROGRESS"|"DONE";
// Ambang progress proses SEBELUMNYA (dalam rantai ALL_PROSES) supaya komponen ini dianggap
// "siap dikerjakan" (TO DO) - di bawah ini masih NOT YET. Cermin dari computeProsesStatus() di
// vista-teknik/src/lib/panelHelpers.ts (juga dipakai Rencana Harian & TaskMonitoring di sana) -
// dua repo terpisah, gak bisa share modul, definisi WAJIB tetap sama.
export const PROSES_STATUS_GATE_PCT=25;
// POTONG (index pertama di ALL_PROSES) dan BUSBAR (proses paralel/independen, gak masuk rantai
// estafet WP) sengaja gak digating proses sebelumnya - selalu TO DO begitu progress masih 0.
// BUG FIX (6 Agu 2026): "proses sebelumnya" TIDAK BOLEH diambil lewat ALL_PROSES[idx-1] mentah -
// BUSBAR duduk di antara PASANG KOMPONEN dan WIRING CONTROL di array, jadi index-1 buat WIRING
// CONTROL nunjuk ke BUSBAR (yang progress-nya SELALU 0 buat kode non-busbar, terverifikasi di
// data live). Akibatnya WIRING CONTROL/WIRING POWER permanen kebaca NOT YET walau progress asli
// udah jalan. Fix: lompatin BUSBAR pas nyari proses sebelumnya. Cermin dari fix yang sama di
// vista-teknik/src/lib/panelHelpers.ts.
// BUG FIX #2 (6 Agu 2026): gate NOT YET dulu dicek SEBELUM cek progress komponen ini sendiri -
// akibatnya komponen yang progress-nya SUDAH JALAN (mis. PAINTING 57%) tetap kebaca NOT YET
// cuma gara-gara proses sebelumnya (RENDAM) di data 0% (kejadian nyata: FS.20 panel 287, urutan
// riil di lapangan gak selalu ngikutin rantai linear ALL_PROSES persis). Kartu jadi ke-lock total
// (pointerEvents:none di OperatorView) walau kerjaannya beneran udah berjalan - operator pilih
// operator & tekan Mulai tapi gak ngefek sama sekali. Fix: kalau progress proses INI SENDIRI
// udah >0, itu bukti nyata kerjaan udah mulai - gak mungkin lagi NOT YET apapun kondisi proses
// sebelumnya. Gate NOT YET cuma relevan pas progress proses ini masih benar-benar 0.
// BUG FIX (7 Agu 2026): "proses sebelumnya" dulu diambil mentah dari ALL_PROSES[idx-1] - gak
// peduli proses itu RELEVAN atau enggak buat kode ini (mis. FINISHING gak relevan buat
// Groundplate/CAPACITOR BANK-2, progress permanen 0, tapi duduk tepat sebelum RENDAM di
// ALL_PROSES - bikin RENDAM ke-gate NOT YET padahal proses relevan terakhir sebelumnya, BENDING,
// udah DONE). Fix: terima daftar proses RELEVAN (dari getRelevantProsesForKode) - gating chain
// difilter ke situ dulu (urutan tetap ngikutin ALL_PROSES). Cermin dari fix yang sama di
// vista-teknik/src/lib/panelHelpers.ts. relevantProses opsional, fallback ke ALL_PROSES penuh.
// UNBLOCK QC TEST (7 Agu 2026): QC TEST sengaja dikeluarin dari gating juga - selalu TO DO
// begitu progress masih 0, gak nunggu WIRING POWER/CONTROL nyampe 25% dulu. PACKING TETAP kena
// gating normal (gak diubah) - masih ngecek progress QC TEST komponen itu via chain di bawah.
// Proses relevan sebelum `proses` dalam rantai status (BUSBAR dilompati); null = tidak digating. Dipakai computeProsesStatus &
// alasanNotYet supaya aturannya satu.
export function prosesGerbangStatus(proses:string,relevantProses?:string[]):string|null{
  const chain=(relevantProses&&relevantProses.length>0)?ALL_PROSES.filter(p=>relevantProses.includes(p)):ALL_PROSES;
  const prosesIdx=chain.indexOf(proses);
  if(prosesIdx<=0)return null;
  let prevIdx=prosesIdx-1;
  while(prevIdx>=0&&chain[prevIdx]==="BUSBAR")prevIdx--;
  if(prevIdx<0)return null;
  return chain[prevIdx];
}
export function computeProsesStatus(progressMap:Record<string,number>|undefined|null,proses:string,relevantProses?:string[]):ProsesStatus{
  const progress=progressMap?.[proses]||0;
  if(progress>=100)return "DONE";
  if(progress>0)return "IN PROGRESS";
  if(proses==="BUSBAR"||proses==="QC TEST")return "TO DO";
  // WIRING CONTROL/WIRING POWER (7 Agu 2026): sengaja gak nunggu PASANG KOMPONEN kayak chain
  // normal - gate langsung ke progress RAKIT (skip PASANG KOMPONEN sepenuhnya), dan threshold-nya
  // "udah IN PROGRESS" (progress>0), BUKAN ambang 25% standar. Cermin dari fix yang sama di
  // vista-teknik/src/lib/panelHelpers.ts.
  // BUG FIX (20 Sep 2026, kasus nyata WM.3/Pintu box polyester WM_POLY) - gate ke RAKIT cuma
  // valid kalau RAKIT genuinely relevan buat kode ini. Komponen beli-jadi gak punya baris RAKIT
  // di bom_proses_relevan, progressMap["RAKIT"] PERMANEN 0 -> gate gak akan pernah kebuka, macet
  // "NOT YET" selamanya. Cermin dari fix yang sama di vista-teknik.
  if(proses==="WIRING CONTROL"||proses==="WIRING POWER"){
    if(!relevantProses||relevantProses.includes("RAKIT")){
      return(progressMap?.["RAKIT"]||0)>0?"TO DO":"NOT YET";
    }
  }
  const prosesSebelumnya=prosesGerbangStatus(proses,relevantProses);
  if(!prosesSebelumnya)return "TO DO";
  const progressSebelumnya=progressMap?.[prosesSebelumnya]||0;
  if(progressSebelumnya<PROSES_STATUS_GATE_PCT)return "NOT YET";
  return "TO DO";
}

// Alasan singkat status NOT YET utk ditampilkan (6 Nov 2026); status lain -> null. Admin & operator memakai fungsi yang sama
// (dijaga npm run cek:cermin).
export function alasanNotYet(progressMap:Record<string,number>|undefined|null,proses:string,relevantProses?:string[]):string|null{
  if(computeProsesStatus(progressMap,proses,relevantProses)!=="NOT YET")return null;
  if((proses==="WIRING CONTROL"||proses==="WIRING POWER")&&(!relevantProses||relevantProses.includes("RAKIT")))return "Tunggu RAKIT mulai dikerjakan";
  const sebelum=prosesGerbangStatus(proses,relevantProses);
  if(!sebelum)return null;
  return `Tunggu ${sebelum} minimal ${PROSES_STATUS_GATE_PCT}% (sekarang ${Math.round(progressMap?.[sebelum]||0)}%)`;
}

// (T2/T2b, 30 Des 2026) Status proses tidak macet NOT YET karena proses mekanik (POTONG..RAKIT, PROSES_MEKANIK_TANDA) yang
// ditandai admin "tidak diperlukan / tidak dipakai" utk kode ini. DUA fungsi, dipakai BERSAMA oleh setiap pemanggil
// computeProsesStatus / alasanNotYet (keduanya tidak diubah): petaStatusDenganTanda (peta) + relevanStatusDenganTanda (daftar).
// Aturan menurut prosesDihitung (proses yang statusnya dihitung):
//  - proses KUNCI trigger (POTONG..RAKIT): pendahulu bertanda DIBUANG dari daftar gerbang -> gerbang = pendahulu relevan
//    terdekat yang tidak bertanda (= v_awal trigger panels_validate_urutan_progres migrasi 20261230010000 & getUrutanCap
//    vista-pekerja); tidak ada pendahulu tersisa = tanpa gerbang. Peta TIDAK diubah.
//  - proses lain (PASANG KOMPONEN, WIRING CONTROL/POWER = mode 'peringatan'; atau prosesDihitung tidak diberikan): proses
//    mekanik bertanda DIANGGAP 100 di peta (pintasan WIRING -> RAKIT tetap). Daftar TIDAK diubah.
//  - prosesDihitung sendiri tidak pernah diubah (proses bertanda dihitung dari progres aslinya, bukan DONE palsu).
// BUKAN utk progres / persen tampilan. Tidak menghitung relevansi sendiri (relevantProses dari pemanggil). Tanpa tanda ->
// mengembalikan peta / daftar YANG SAMA (referensi sama) -> status identik dgn sebelum T2. Admin & operator memakai fungsi
// yang sama (dijaga npm run cek:cermin).
export function petaStatusDenganTanda(progressMap:Record<string,number>|undefined|null,panelId:unknown,kode:string,petaTanda:PetaDikecualikan,prosesDihitung?:string):Record<string,number>|undefined|null{
  if(prosesDihitung!==undefined&&PROSES_MEKANIK_TANDA.includes(prosesDihitung))return progressMap;
  let hasil:Record<string,number>|undefined|null=progressMap;
  for(const p of PROSES_MEKANIK_TANDA){
    if(p===prosesDihitung||!kodeDikecualikan(panelId,p,kode,petaTanda))continue;
    const salin:Record<string,number>=hasil===progressMap?{...(progressMap||{})}:(hasil as Record<string,number>);
    salin[p]=100;
    hasil=salin;
  }
  return hasil;
}
export function relevanStatusDenganTanda(relevantProses:string[]|undefined,panelId:unknown,kode:string,petaTanda:PetaDikecualikan,prosesDihitung:string):string[]|undefined{
  if(!PROSES_MEKANIK_TANDA.includes(prosesDihitung))return relevantProses;
  const buang=PROSES_MEKANIK_TANDA.filter(p=>p!==prosesDihitung&&kodeDikecualikan(panelId,p,kode,petaTanda));
  if(buang.length===0)return relevantProses;
  const dasar=(relevantProses&&relevantProses.length>0)?relevantProses:ALL_PROSES;
  const hasil=dasar.filter(p=>!buang.includes(p));
  return hasil.length>0?hasil:[prosesDihitung];
}
// Status cascading ANTAR TAHAP di dalam BUSBAR sendiri (Fabrikasi->Plating->Heat-Shrink->Pasang) -
// LEVEL BEDA dari computeProsesStatus() di atas (yang gating antar PROSES, dan BUSBAR di situ
// sengaja gak digating - selalu TO DO dari 0%). Ini buat BADGE/status label kartu grid per-tahap
// (REVISI 2 Sep 2026): FABRIKASI (index 0) selalu minimal TO DO, gak pernah NOT YET. Tahap lain
// NOT YET sampai tahap SEBELUMNYA tembus PROSES_STATUS_GATE_PCT (25%).
// REVISI 11 Sep 2026 (audit bug "Heat-Shrink 100% padahal Plating 0%"): status "NOT YET" di sini
// TIDAK LAGI dipakai buat ngunci seluruh kartu (pointerEvents:none) - cuma informasional/badge.
// Pembatasan SEBENARNYA sekarang di getBusbarCapTahap() di bawah (cap dinamis per-tombol PCT_STEPS,
// bukan gate biner locked/unlocked) - lihat OperatorView.tsx (PCT_STEPS render, isLocked bypass
// khusus BUSBAR) dan trigger DB panels_validate_busbar_cap_progress (lapis kedua).
export function computeBusbarTahapStatus(ti:number,urutan:string[],busbarTahapState:any):ProsesStatus{
  const progress=busbarTahapState?.[urutan[ti]]?.progress||0;
  if(progress>=100)return "DONE";
  if(progress>0)return "IN PROGRESS";
  if(ti===0)return "TO DO";
  const progressSebelumnya=busbarTahapState?.[urutan[ti-1]]?.progress||0;
  return progressSebelumnya>=PROSES_STATUS_GATE_PCT?"TO DO":"NOT YET";
}
// Cap progress BERTAHAP (11 Sep 2026, ganti model gate biner di atas) - progress tahap N TIDAK
// BOLEH MELEBIHI progress tahap N-1 di titik manapun (bukan "harus 100% dulu baru boleh mulai").
// Tahap pertama (index 0 di urutan - hasil getUrutanTahapBusbar(kode), sudah otomatis benar buat
// versi 3-tahap COUPLER/GROUND yang skip HEATSHRINK) gak ada cap, bebas 0-100. Dipakai FE buat
// disable per-tombol PCT_STEPS + guard simpan - versi SQL/plpgsql-nya (trigger DB
// panels_validate_busbar_cap_progress) HARUS logika yang SAMA PERSIS biar FE & BE gak pernah beda
// hasil (lihat migration terkait).
export function getBusbarCapTahap(busbarTahapState:any,urutan:string[],tahap:string):number{
  const idx=urutan.indexOf(tahap);
  if(idx<=0)return 100;
  return Number(busbarTahapState?.[urutan[idx-1]]?.progress)||0;
}
export function getFirstCompletionDate(cl:any, proses:string){
  const byDate=cl?.progressByDate?.[proses];
  if(!byDate) return null;
  const doneDates=Object.keys(byDate).filter(d=>byDate[d]>=100).sort();
  return doneDates.length>0?doneDates[0]:null;
}
export function pColor(v:number){
  if(v===100)return"#16a34a"; if(v>=75)return"#ca8a04";
  if(v>=50)return"#ea580c";  if(v>=25)return"#dc2626";
  if(v>0)return"#7c3aed";    return"#94a3b8";
}
export function pBg(v:number){
  if(v===100)return"#dcfce7"; if(v>=75)return"#fef9c3";
  if(v>=50)return"#ffedd5";  if(v>=25)return"#fee2e2";
  if(v>0)return"#f3f0ff";    return"#f1f5f9";
}
// Beberapa komponen BOM punya pasangan nama mirip ("Tulangan X" vs "X" polos, misal
// "Tulangan Groundplate" vs "Groundplate", "Tulangan Pintu Dalam" vs "Pintu Dalam") - dua
// komponen BEDA yang sah, bukan duplikat, tapi gampang ke-skip mata di layar kecil karena
// namanya mirip. Kasih badge kecil "TULANGAN" di depan biar langsung kebeda sekilas mata,
// gak perlu baca teks penuh buat mastiin.
export function renderNamaKomponen(nama:string){
  if(!nama?.startsWith("Tulangan "))return nama;
  return(
    <>
      <span style={{fontSize:8,fontWeight:800,background:"#ede9fe",color:"#6d28d9",borderRadius:4,padding:"1px 5px",marginRight:4,letterSpacing:.3}}>TULANGAN</span>
      {nama.slice(9)}
    </>
  );
}
// Supabase/PostgREST default-nya cuma balikin maks 1000 baris tanpa .range() - panels sekarang
// cuma puluhan baris jadi belum kelihatan gejalanya, tapi begitu proyek nambah dan lewat 1000
// panel, fetch tanpa ini bakal diam-diam kepotong (persis bug renhar/activity_log yang sudah
// pernah kejadian). Dipakai di tempat yang masih fetch panels().select("*") tanpa filter apa pun.
export async function fetchAllPanels(select:string="*"):Promise<any[]>{
  let all:any[]=[];
  let from=0;
  const step=1000;
  while(true){
    const{data}=await supabase.from("panels").select(select).range(from,from+step-1);
    if(!data)break;
    all=all.concat(data);
    if(data.length<step)break;
    from+=step;
  }
  return all;
}
