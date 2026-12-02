// PROYEK LUAR - PEKERJAAN SATU LANGKAH (2 Des 2026, permintaan user). Form "Pekerjaan baru" = teks + foto dokumentasi (wajib >= 1)
// lalu "Tambahkan pekerjaan" -> pekerjaan & fotonya disimpan BERSAMAAN (RPC tambah_pekerjaan_proyek_luar, migration 20261202010000).
//  - Foto yang dipilih langsung dikompres & disimpan di antrean HP (lib/antreanFoto, `tahan: true`) -> tidak hilang bila aplikasi
//    ditutup / sinyal putus sebelum ditambahkan; tidak dikirim & tidak dihitung tanda antrean sampai operator menekan Tambahkan.
//  - Tambahkan: item diberi tujuan pl_pekerjaan (teks + kunci kirim ulang) & dilepas DULU (aman bila aplikasi ditutup di tengah),
//    lalu layar mengunggah semua & memanggil SATU RPC. Sinyal putus -> antrean mengirim per foto dgn kunci sama (server: foto pertama
//    membuat pekerjaannya, berikutnya menempel; tidak dobel). Ditolak server -> foto kembali jadi draf form & teks dikembalikan.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { siapkanMediaUpload, batasWaktuUnggahMs, PESAN_FOTO_HEIC, PESAN_FOTO_TAK_TERBACA } from './siapkanMedia'
import { uploadToR2 } from './r2Client'
import { klasifikasiErrorSimpan } from './koneksi'
import { bacaAntreanFoto, bacaItemAntrean, simpanItemAntrean, simpanBanyakItemAntrean, hapusItemAntrean, buatIdAntrean, unggahThumbAntrean, tempelPekerjaanPL, type ItemAntreanFoto } from './antreanFoto'

export const MAKS_FOTO_PEKERJAAN_BARU = 20
type Tujuan = Extract<ItemAntreanFoto['tujuan'], { jenis: 'pl_pekerjaan' }>
const tujuanPL = (i: ItemAntreanFoto): Tujuan | null => (i.tujuan.jenis === 'pl_pekerjaan' ? (i.tujuan as Tujuan) : null)
const milik = (i: ItemAntreanFoto, entriId: number, pekerjaId: number) => { const t = tujuanPL(i); return !!t && Number(t.id) === Number(entriId) && Number(t.pekerjaId) === Number(pekerjaId) }

/** Foto draf form (belum ditambahkan) milik operator utk satu entri, urut dipilih. */
export async function drafFotoPL(entriId: number, pekerjaId: number): Promise<ItemAntreanFoto[]> {
  return (await bacaAntreanFoto()).filter((i) => i.tahan && milik(i, entriId, pekerjaId) && !tujuanPL(i)!.kunci)
}
/** Pekerjaan yang sudah ditekan Tambahkan tapi belum sampai server (per kunci). */
export async function pekerjaanTertundaPL(entriId: number, pekerjaId: number): Promise<{ kunci: string; teks: string; n: number; alasan?: string }[]> {
  const m = new Map<string, { kunci: string; teks: string; n: number; alasan?: string }>()
  for (const i of await bacaAntreanFoto()) {
    const t = tujuanPL(i)
    if (!t || !t.kunci || !milik(i, entriId, pekerjaId)) continue
    const x = m.get(t.kunci) || { kunci: t.kunci, teks: t.teks, n: 0 }
    x.n++; if (i.alasan) x.alasan = i.alasan; m.set(t.kunci, x)
  }
  return [...m.values()]
}
/** Semua draf/tertunda pekerjaan+foto utk entri-entri ini (peringatan Selesaikan proyek). */
export async function jumlahFotoPekerjaanBelumTerkirim(entriIds: Set<number>, pekerjaId: number): Promise<number> {
  return (await bacaAntreanFoto()).filter((i) => { const t = tujuanPL(i); return !!t && entriIds.has(Number(t.id)) && Number(t.pekerjaId) === Number(pekerjaId) }).length
}

/** Pilih foto di form: kompres lalu simpan di HP sbg draf. */
export async function simpanDrafFotoPL(o: { proyekId: number; entriId: number; pekerjaId: number; oleh: string }, file: File): Promise<{ ok: true; item: ItemAntreanFoto } | { ok: false; pesan: string }> {
  let m
  try { m = await siapkanMediaUpload(file) }
  catch (e: any) { return { ok: false, pesan: e?.kode === 'heic' ? PESAN_FOTO_HEIC : e?.kode === 'tak_terbaca' ? PESAN_FOTO_TAK_TERBACA : String(e?.message || e) } }
  const dot = file.name.lastIndexOf('.')
  const item: ItemAntreanFoto = {
    id: buatIdAntrean(), dibuat: new Date().toISOString(), operator: o.oleh, label: LABEL_DRAF(o.entriId),
    tujuan: { jenis: 'pl_pekerjaan', id: o.entriId, kunci: '', teks: '', oleh: o.oleh, pekerjaId: o.pekerjaId },
    key: `proyek-luar/${o.proyekId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${m.ext}`,
    blob: m.blob, contentType: m.contentType, thumbBlob: m.thumb || null,
    foto: { mime: m.mime, name: (dot > 0 ? file.name.slice(0, dot) : file.name) + '.' + m.ext, uploaded_at: new Date().toISOString() },   // = waktu dipilih
    percobaan: 0, ditolakServer: 0, tahan: true,
  }
  return (await simpanItemAntrean(item)) ? { ok: true, item } : { ok: false, pesan: 'Memori HP penuh - foto belum bisa disimpan di HP.' }
}
export const hapusDrafFotoPL = (id: string) => hapusItemAntrean(id)
/** Draf form milik operator (semua entri) - dipakai utk membuang draf entri yang dihapus / draf terlalu lama. */
export async function buangDrafFotoPL(syarat: (entriId: number, umurMs: number) => boolean, pekerjaId: number): Promise<number> {
  let n = 0
  for (const i of await bacaAntreanFoto()) {
    const t = tujuanPL(i)
    if (!t || !i.tahan || t.kunci || Number(t.pekerjaId) !== Number(pekerjaId)) continue
    if (syarat(Number(t.id), Date.now() - Date.parse(i.dibuat || '')) && (await hapusItemAntrean(i.id))) n++
  }
  return n
}

const LABEL_DRAF = (entriId: number) => `Proyek Luar - pekerjaan baru (entri ${entriId})`
// layar berhenti mengirim -> pemroses antrean latar mengambil alih (tanda dikirimLayar dilepas, url yang sudah ada disimpan)
async function serahkanKeAntrean(items: ItemAntreanFoto[]) {
  for (const it of items) {
    const kini = await bacaItemAntrean(it.id).catch(() => undefined)
    if (kini && !kini.tahan) await simpanItemAntrean({ ...kini, url: kini.url || it.url, foto: { ...kini.foto, ...(it.foto?.thumb ? { thumb: it.foto.thumb } : {}) }, dikirimLayar: undefined })
  }
}
const kunciBaru = () => `hp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
const sedang = new Set<number>()   // satu Tambahkan per entri sekaligus

export type HasilTambahPekerjaan = { status: 'ok'; data: any } | { status: 'antre'; pesan: string } | { status: 'ditolak'; error: any; teks: string } | { status: 'sibuk' }
/** Tambahkan pekerjaan: teks + foto draf (ids) -> satu RPC. onDitetapkan dipanggil begitu teks & foto aman di antrean (form boleh dikosongkan). */
export async function tambahkanPekerjaanPL(o: { entriId: number; pekerjaId: number; oleh: string; teks: string; ids: string[];
  onDitetapkan?: () => void; onProgres?: (n: number, total: number) => void }): Promise<HasilTambahPekerjaan> {
  if (sedang.has(o.entriId)) return { status: 'sibuk' }
  sedang.add(o.entriId)
  const kunci = kunciBaru()
  try {
    // 1) tetapkan teks + kunci pada tiap foto & lepas dari draf (aplikasi ditutup sesudah ini -> antrean tetap mengirim).
    //    Gagal di tengah -> yang sudah dilepas dikembalikan ke draf (form utuh), bukan setengah terkirim.
    const items: ItemAntreanFoto[] = []
    const keDraf = (it: ItemAntreanFoto) => simpanItemAntrean({ ...it, tahan: true, dikirimLayar: undefined, label: LABEL_DRAF(o.entriId),
      tujuan: { jenis: 'pl_pekerjaan', id: o.entriId, kunci: '', teks: '', oleh: o.oleh, pekerjaId: o.pekerjaId } })
    try {
      for (const id of o.ids) {
        const it = await bacaItemAntrean(id)
        if (it && it.tahan) items.push({ ...it, tahan: false, dikirimLayar: Date.now(), label: `Proyek Luar - pekerjaan "${o.teks.slice(0, 80)}"`,
          tujuan: { jenis: 'pl_pekerjaan', id: o.entriId, kunci, teks: o.teks, oleh: o.oleh, pekerjaId: o.pekerjaId } })
      }
    } catch (e: any) { console.error('[Proyek Luar] membaca draf foto gagal:', e); return { status: 'ditolak', error: e, teks: o.teks } }
    // SATU transaksi: semua foto dilepas bersamaan atau tidak sama sekali (aplikasi ditutup di tengah -> tidak setengah)
    if (items.length && !(await simpanBanyakItemAntrean(items))) return { status: 'ditolak', error: new Error('Memori HP penuh - pekerjaan belum bisa disimpan di HP.'), teks: o.teks }
    if (!items.length) return { status: 'ditolak', error: { message: 'Tambahkan minimal 1 foto dokumentasi.' }, teks: o.teks }
    o.onDitetapkan?.()
    // SESUDAH titik ini foto & teks sudah di antrean HP: galat apa pun selain penolakan server = "menunggu sinyal" (antrean mengirim)
    try {
    // 2) unggah semua (yang sudah terunggah tidak diulang)
    let n = 0
    o.onProgres?.(0, items.length)
    for (const it of items) {
      if (!it.url) {
        try {
          const url = await uploadToR2(it.blob, it.key, it.contentType, { batasWaktuIzinMs: 30_000, batasWaktuUnggahMs: batasWaktuUnggahMs(it.blob), ulang: true })
          const thumb = await unggahThumbAntrean(it)
          it.url = url; if (thumb) it.foto = { ...it.foto, thumb }
          await simpanItemAntrean(it)
        } catch (e: any) {
          console.error('[Proyek Luar] unggah foto pekerjaan gagal - diteruskan antrean:', e)
          await serahkanKeAntrean(items)
          return { status: 'antre', pesan: String(e?.message || e) }
        }
      }
      o.onProgres?.(++n, items.length)
    }
    // 3) SATU RPC: pekerjaan + semua fotonya
    const fotos = items.map((it) => ({ url: it.url, ...it.foto, uploaded_at: it.foto.uploaded_at || new Date().toISOString() }))
    const r = await tempelPekerjaanPL(items[0].tujuan as Tujuan, fotos)
    if (!r.error) { for (const it of items) await hapusItemAntrean(it.id); return { status: 'ok', data: r.data } }
    if (klasifikasiErrorSimpan(r.error).jenis === 'koneksi' || /^5\d\d$|^PGRST00/.test(String(r.error?.code || ''))) { await serahkanKeAntrean(items); return { status: 'antre', pesan: String(r.error?.message || r.error) } }
    // ditolak server: foto kembali jadi draf form (tidak hilang), teks dikembalikan ke pemanggil
    let semuaKembali = true
    for (const it of items) if (!(await keDraf(it))) semuaKembali = false
    if (!semuaKembali) { await serahkanKeAntrean(items); return { status: 'antre', pesan: 'Memori HP penuh - pekerjaan dicoba lagi otomatis.' } }
    return { status: 'ditolak', error: r.error, teks: o.teks }
    } catch (e: any) {   // dilempar (sinyal / tak terduga) sesudah foto dilepas -> tetap di antrean, dikirim otomatis
      console.error('[Proyek Luar] tambah pekerjaan terputus - diteruskan antrean:', e)
      await serahkanKeAntrean(items)
      return { status: 'antre', pesan: String(e?.message || e) }
    }
  } finally { sedang.delete(o.entriId) }
}
