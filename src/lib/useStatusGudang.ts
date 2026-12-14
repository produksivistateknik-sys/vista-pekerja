// useStatusGudang (14 Des 2026) - SATU sumber status buka/tutup gudang utk PermintaanView (operator) & GudangUI (gembok +
// lembar jadwal). Logika di lib/pemantauStatusGudang (diuji skrip); hook ini hanya memasang pemicunya:
//  - dibuka (mount), event realtime gudang_lock_status (atur_mode_gudang/atur_jadwal_gudang/gembok manual semuanya menulis
//    baris itu), tersambung ulang (pantauStatusKanal + event 'online' - socket bisa mati diam-diam), layar menyala lagi
//    (visibilitychange). TANPA polling.
// `versi` naik tiap event realtime - lembar jadwal memakainya utk tahu jadwal mungkin diubah perangkat lain.
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { namaKanalUnik, pantauStatusKanal } from './jedaGabung'
import { buatPemantauStatusGudang, type BarisKunci, type KeadaanStatusGudang, type PemantauStatusGudang } from './pemantauStatusGudang.ts'

// Baris kunci + mode. Kolom mode belum ada (SQL tahap 1 belum/dikembalikan, 42703) -> baca is_locked saja (perilaku lama).
async function bacaKunci(): Promise<{ data: BarisKunci | null; error: { code?: string; message?: string } | null }> {
  const r = await supabase.from('gudang_lock_status').select('is_locked,mode').eq('id', 1).single()
  if (r.error && (r.error.code === '42703' || /mode/i.test(r.error.message ?? '')))
    return await supabase.from('gudang_lock_status').select('is_locked').eq('id', 1).single()
  return r
}

export type HasilStatusGudang = KeadaanStatusGudang & {
  versi: number
  segarkan: () => void
  terapkan: (data: unknown) => void
}

export function useStatusGudang(): HasilStatusGudang {
  const [keadaan, setKeadaan] = useState<KeadaanStatusGudang>(() => ({ status: null, selisihMs: 0, galat: null, memuat: true, jamServerMs: Date.now() }))
  const [versi, setVersi] = useState(0)
  const ref = useRef<PemantauStatusGudang | null>(null)

  useEffect(() => {
    const p = buatPemantauStatusGudang({
      panggilRpc: () => supabase.rpc('status_gudang_efektif'),
      bacaIsLocked: bacaKunci,
      // maks 6 rentang x 7 hari = 42 baris; range eksplisit tetap dipasang
      bacaJadwal: () => supabase.from('gudang_jadwal').select('hari,mulai_menit,selesai_menit').order('hari').order('mulai_menit').range(0, 199),
      sekarang: () => Date.now(),
      pasangTimer: (fn, ms) => window.setTimeout(fn, ms),
      hapusTimer: id => window.clearTimeout(id as number),
      onUbah: setKeadaan,
      catat: (pesan, detail) => console.warn(pesan, detail),
    })
    ref.current = p
    void p.muat('awal')
    const pantau = pantauStatusKanal(() => { void p.muat('sambung-ulang') })
    const ch = supabase.channel(namaKanalUnik('realtime-status-gudang'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gudang_lock_status' }, () => {
        setVersi(v => v + 1)
        void p.muat('realtime')
      })
      .subscribe((s: string) => pantau.status(s))
    const saatTerlihat = () => { if (document.visibilityState === 'visible') void p.muat('layar-menyala') }
    document.addEventListener('visibilitychange', saatTerlihat)
    const saatOnline = () => { void p.muat('online') }
    window.addEventListener('online', saatOnline)
    return () => {
      p.hentikan()
      ref.current = null
      pantau.lepas()
      supabase.removeChannel(ch)
      document.removeEventListener('visibilitychange', saatTerlihat)
      window.removeEventListener('online', saatOnline)
    }
  }, [])

  return {
    ...keadaan,
    versi,
    segarkan: () => { void ref.current?.muat('manual') },
    terapkan: (data: unknown) => ref.current?.terapkan(data),
  }
}
