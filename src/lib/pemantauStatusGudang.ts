// PEMANTAU STATUS GUDANG (14 Des 2026) - inti useStatusGudang TANPA React/Supabase (semua ketergantungan disuntikkan) supaya
// perilaku timer, cadangan, dan jumlah panggilan RPC bisa diuji skrip dgn jam palsu (scripts/uji-status-gudang.mjs).
// Aturan (keputusan user tahap 2):
//  - RPC status_gudang_efektif() dipanggil HANYA lewat muat(): saat dibuka, event realtime gudang_lock_status, tersambung
//    ulang (kanal / event online), layar menyala lagi, dan SEKALI sesudah timer lokal berbunyi. TIDAK ADA polling.
//  - selisih = waktu_server - jam HP. SATU timer sampai berubah_pada (dikoreksi selisih + margin 1 dtk); saat berbunyi status
//    dibalik di layar (perkiraan) lalu server dipastikan. Timer dibersihkan saat status baru datang & saat berhenti.
//  - RPC tidak ada (SQL tahap 1 belum/dikembalikan) -> perilaku lama: baca gudang_lock_status.is_locked.
//  - RPC gagal karena hal lain (sinyal):
//      * status terakhir masih berlaku -> dipertahankan + pesan;
//      * belum ada status / status sudah BASI (HP tidur melewati jam berubah) -> baca tabel langsung: mode Manual = is_locked,
//        mode Otomatis = dihitung dari gudang_jadwal (BUKAN is_locked, yg tidak diperbarui jadwal - temuan bug-detector M1/M2).
import {
  balikStatus, dariBarisTabel, hitungSelisih, perubahanBerikut, rapikanStatus, rpcTidakAda, terbukaMenurutJadwal, tundaTimerMs,
  type StatusGudang,
} from './statusGudang.ts'

type GalatRpc = { code?: string; message?: string } | null
type Jawab<T> = { data: T; error: GalatRpc }
export type BarisKunci = { is_locked?: boolean | null; mode?: string | null }
export type BarisJadwal = { hari: number; mulai_menit: number; selesai_menit: number }
export type KeadaanStatusGudang = {
  status: StatusGudang | null // null = belum pernah termuat
  selisihMs: number
  galat: string | null // pesan utk ditampilkan (null = tidak ada masalah)
  // jam server (ms) saat keadaan terakhir berubah - dipakai teks tampilan (hari ini/hari lain) tanpa Date.now() saat render
  jamServerMs: number
  memuat: boolean
}
export type DepsPemantau = {
  panggilRpc: () => PromiseLike<Jawab<unknown>>
  // baris gudang_lock_status id=1; `mode` undefined bila kolomnya belum ada di server
  bacaIsLocked: () => PromiseLike<Jawab<BarisKunci | null>>
  bacaJadwal: () => PromiseLike<Jawab<BarisJadwal[] | null>>
  sekarang: () => number
  pasangTimer: (fn: () => void, ms: number) => unknown
  hapusTimer: (id: unknown) => void
  onUbah: (k: KeadaanStatusGudang) => void
  catat?: (pesan: string, detail?: unknown) => void
}

export const PESAN_GAGAL_PERBARUI = 'Status gudang belum bisa diperbarui (sinyal/server). Status terakhir tetap dipakai.'
export const PESAN_GAGAL_MUAT = 'Status gudang gagal dimuat - periksa sinyal, lalu buka ulang menu ini.'
export const PESAN_BASI = 'Status gudang belum bisa diperbarui (sinyal/server) - status di layar mungkin sudah tidak berlaku.'
export const PESAN_CADANGAN = 'Server status gudang belum terjangkau; status dibaca langsung dari pengaturan gudang.'
// Lewat dari berubah_pada lebih dari ini = status di layar dianggap basi (HP tidur / timer ditahan browser).
export const BATAS_BASI_MS = 60e3

const keGalat = (e: unknown): GalatRpc => ({ message: String((e as Error)?.message ?? e) })

export function buatPemantauStatusGudang(deps: DepsPemantau) {
  let keadaan: KeadaanStatusGudang = { status: null, selisihMs: 0, galat: null, memuat: true, jamServerMs: deps.sekarang() }
  let timer: unknown = null
  let nomor = 0
  let berhenti = false

  const jamServer = () => deps.sekarang() + keadaan.selisihMs
  const basi = (s: StatusGudang | null) => !!s && s.berubahPadaMs != null && jamServer() > s.berubahPadaMs + BATAS_BASI_MS
  const ubah = (p: Partial<KeadaanStatusGudang>) => {
    keadaan = { ...keadaan, ...p }
    keadaan.jamServerMs = jamServer()
    deps.onUbah(keadaan)
  }
  const lepasTimer = () => { if (timer != null) deps.hapusTimer(timer); timer = null }
  const aturTimer = () => {
    lepasTimer()
    const s = keadaan.status
    if (berhenti || !s || s.mode !== 'otomatis' || s.cadangan || basi(s)) return
    const tunda = tundaTimerMs(s.berubahPadaMs, keadaan.selisihMs, deps.sekarang())
    if (tunda == null) return
    timer = deps.pasangTimer(() => {
      timer = null
      if (berhenti || !keadaan.status) return
      // Timer terlambat jauh (HP tidur) -> bisa sudah lewat >1 perubahan: jangan menebak, langsung tanya server.
      if (!basi(keadaan.status)) ubah({ status: balikStatus(keadaan.status) }) // langsung di layar, tanpa reload
      void muat('timer') // pastikan ke server (sekali)
    }, tunda)
  }
  const terimaBaris = (data: unknown, selisihMs: number): boolean => {
    const s = rapikanStatus(data)
    if (!s) return false
    ubah({ status: s, selisihMs, galat: null, memuat: false })
    aturTimer()
    return true
  }

  async function muat(alasan: string): Promise<void> {
    if (berhenti) return
    const id = ++nomor
    const t0 = deps.sekarang()
    let jawab: Jawab<unknown>
    try { jawab = await deps.panggilRpc() } catch (e) { jawab = { data: null, error: keGalat(e) } }
    if (berhenti || id !== nomor) return // jawaban lama, sudah ada panggilan yang lebih baru
    if (!jawab.error) {
      const baris = (Array.isArray(jawab.data) ? jawab.data[0] : jawab.data) as Record<string, unknown> | undefined
      if (terimaBaris(jawab.data, hitungSelisih(baris?.waktu_server, t0, deps.sekarang()))) return
    }
    const err: GalatRpc = jawab.error ?? { message: 'jawaban status gudang tidak dikenali' }
    const tidakAda = rpcTidakAda(err)
    deps.catat?.(`[status gudang] RPC gagal (${alasan})${tidakAda ? ' - fungsi belum ada, pakai is_locked' : ''}`, err)
    const s = keadaan.status
    // Status TEBAKAN timer (perkiraan, tanpa berubah_pada) tidak dipertahankan: tanpa jam berubah berikutnya ia bisa tertahan
    // melewati perubahan berikut (tidak ada timer & mode Otomatis tidak memicu realtime) - hitung ulang dari tabel.
    if (!tidakAda && s && !s.cadangan && !s.perkiraan && !basi(s)) {
      ubah({ galat: PESAN_GAGAL_PERBARUI, memuat: false })
      aturTimer() // timer lama tetap berlaku utk status terakhir
      return
    }
    // Belum ada status / cadangan / basi -> baca tabel langsung.
    const gagal = (detail: unknown) => {
      deps.catat?.('[status gudang] baca tabel gagal', detail)
      lepasTimer() // status basi tidak ditebak-balik lagi
      ubah({ galat: !s ? PESAN_GAGAL_MUAT : basi(s) ? PESAN_BASI : PESAN_GAGAL_PERBARUI, memuat: false })
    }
    let kunci: Jawab<BarisKunci | null>
    try { kunci = await deps.bacaIsLocked() } catch (e) { kunci = { data: null, error: keGalat(e) } }
    if (berhenti || id !== nomor) return
    if (kunci.error || !kunci.data) { gagal(kunci.error); return }
    const galatCadangan = tidakAda ? null : PESAN_CADANGAN
    if (!tidakAda && kunci.data.mode === 'otomatis') {
      let jd: Jawab<BarisJadwal[] | null>
      try { jd = await deps.bacaJadwal() } catch (e) { jd = { data: null, error: keGalat(e) } }
      if (berhenti || id !== nomor) return
      if (jd.error || !jd.data) { gagal(jd.error); return }
      const j = dariBarisTabel(jd.data), t = jamServer()
      const terbuka = terbukaMenurutJadwal(j, t)
      ubah({
        status: { terbuka, mode: 'otomatis', sebab: terbuka ? 'jadwal' : 'di luar jadwal', berubahPadaMs: perubahanBerikut(j, t) },
        galat: galatCadangan, memuat: false,
      })
      aturTimer() // di jam berubah berikutnya server dicoba lagi (sekali)
      return
    }
    lepasTimer()
    ubah({
      // cadangan=true hanya bila server belum punya fitur jadwal (RPC/kolom mode belum ada) -> lembar hanya menampilkan manual
      status: { terbuka: !kunci.data.is_locked, mode: 'manual', sebab: 'manual', berubahPadaMs: null,
        ...(tidakAda || kunci.data.mode == null ? { cadangan: true } : {}) },
      galat: galatCadangan, memuat: false,
    })
  }

  return {
    muat,
    // Hasil RPC atur_mode_gudang / atur_jadwal_gudang (bentuk baris sama) -> langsung dipakai tanpa menunggu realtime.
    // Selisih jam yang sudah diukur muat() dipertahankan (jawaban ini tidak diukur waktu tempuhnya).
    terapkan(data: unknown) {
      if (berhenti || !rapikanStatus(data)) return // data tak dikenali: muat() yang sedang berjalan tetap berlaku
      nomor++ // jawaban muat() yang sedang berjalan sudah basi
      const baris = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
      const t = deps.sekarang()
      terimaBaris(data, keadaan.status && !keadaan.status.cadangan ? keadaan.selisihMs : hitungSelisih(baris?.waktu_server, t, t))
    },
    hentikan() { berhenti = true; lepasTimer() },
    get keadaan() { return keadaan },
  }
}
export type PemantauStatusGudang = ReturnType<typeof buatPemantauStatusGudang>
