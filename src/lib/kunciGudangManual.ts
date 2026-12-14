// Gembok MANUAL gudang (14 Des 2026, dipindah dari LockIconButton GudangUI) - menulis gudang_lock_status.is_locked seperti dulu,
// kini galat diperiksa & 0 baris berubah dianggap gagal. Dipakai gembok header & tombol besar lembar jadwal (mode Manual).
import { supabase } from './supabase'

export const KONFIRMASI_KUNCI = 'Kunci permintaan? Operator TIDAK akan bisa kirim permintaan baru (BBMB & BBMU) sampai Anda buka lagi.'
export const PESAN_SUDAH_OTOMATIS = 'Mode gudang sudah Otomatis (diubah di perangkat lain) - buka/tutup sekarang mengikuti jadwal. Atur lewat tombol Jadwal.'

// kunci=true -> operator tidak bisa kirim permintaan. Return null = berhasil, string = pesan galat utk ditampilkan.
// wajibManual (server punya kolom mode): hanya menulis bila mode masih 'manual' - di mode Otomatis is_locked tidak berpengaruh,
// jadi "berhasil" diam-diam akan menyesatkan (status lokal bisa basi bila perangkat lain baru memindah mode).
export async function ubahKunciManual(kunci: boolean, adminName: string, wajibManual: boolean): Promise<string | null> {
  const aksi = kunci ? 'menutup' : 'membuka'
  let q = supabase.from('gudang_lock_status')
    .update({ is_locked: kunci, updated_by: adminName, updated_at: new Date().toISOString() }).eq('id', 1)
  if (wajibManual) q = q.eq('mode', 'manual')
  const { data, error } = await q.select('id')
  if (error) { console.error('[Gudang] ubah kunci gagal:', error); return `Gagal ${aksi} gudang: ${error.message}` }
  if (!data || data.length === 0) {
    console.error('[Gudang] ubah kunci: 0 baris berubah')
    return wajibManual ? PESAN_SUDAH_OTOMATIS : `Gagal ${aksi} gudang: baris status tidak ditemukan / ditolak server.`
  }
  return null
}
