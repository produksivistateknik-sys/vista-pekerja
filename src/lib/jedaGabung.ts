// JEDA GABUNG (2 Des 2026, investigasi "memuat data terus"): event realtime yang datang beruntun (semburan) digabung
// jadi SATU panggilan setelah semburan berhenti `jedaMs` (bawaan 1500 ms). Supaya event yang terus-menerus tidak menunda
// tanpa ujung, panggilan dipaksa paling lambat `maksMs` (bawaan 5000 ms) sejak event pertama semburan itu.
// Dipakai PermintaanView (riwayat & hutang) dan App (lencana notifikasi permintaan). `batal()` dipanggil di cleanup effect.
export function buatJedaGabung(fn: () => void, jedaMs = 1500, maksMs = 5000) {
  let tunda: ReturnType<typeof setTimeout> | null = null
  let awal = 0
  const jalan = () => { if (tunda) clearTimeout(tunda); tunda = null; awal = 0; fn() }
  return {
    panggil() {
      const kini = Date.now()
      if (!awal) awal = kini
      if (tunda) clearTimeout(tunda)
      const sisaMaks = maksMs - (kini - awal)
      tunda = setTimeout(jalan, Math.max(0, Math.min(jedaMs, sisaMaks)))
    },
    batal() { if (tunda) clearTimeout(tunda); tunda = null; awal = 0 },
  }
}

// Penanda TULISAN SENDIRI: baris yang baru saja ditulis HP ini (mis. konfirmasi diambil, tanda dibaca). Event realtime UPDATE
// diabaikan HANYA bila (1) tabelnya sama, (2) id-nya ditandai < `masaMs` lalu, dan (3) isi baris baru COCOK dgn yang ditulis HP ini
// (fungsi `cocok`) - perubahan lain oleh Gudang/HP lain pada baris yang sama tetap memicu muat ulang (tinjauan 2 Des 2026).
export type PayloadRealtime = { eventType?: string; table?: string; new?: Record<string, unknown> | null }
export function buatPenandaTulisanSendiri(tabel: string, masaMs = 8000) {
  const peta = new Map<number, { t: number; cocok: (baru: Record<string, unknown>) => boolean }>()
  return {
    tandai(ids: number[], cocok: (id: number, baru: Record<string, unknown>) => boolean) {
      const t = Date.now()
      for (const id of ids) peta.set(id, { t, cocok: (baru) => cocok(id, baru) })
    },
    dariSendiri(payload: PayloadRealtime): boolean {
      if (payload?.eventType !== 'UPDATE' || payload.table !== tabel) return false
      const baru = payload.new
      const id = Number(baru?.id)
      if (!baru || !Number.isFinite(id)) return false
      const e = peta.get(id)
      if (!e) return false
      if (Date.now() - e.t > masaMs) { peta.delete(id); return false }
      return e.cocok(baru)
    },
  }
}

// NAMA KANAL UNIK (2 Des 2026, tinjauan): realtime-js 2.106 `channel(nama)` MENGEMBALIKAN kanal lama bila namanya sama, dan kanal
// yang dilepas (removeChannel) baru keluar dari daftar setelah server membalas "leave". Effect yang membuat ulang kanal dgn nama sama
// (mis. tiap renhar berubah) bisa mendapat kanal lama yang sedang keluar -> kanal baru mati diam-diam. Akhiran penghitung = selalu baru.
let nomorKanal = 0
export const namaKanalUnik = (dasar: string): string => `${dasar}-${++nomorKanal}`

// Status kanal -> panggil `saatTersambungUlang` bila SUBSCRIBED datang SETELAH kanal pernah tersambung atau pernah gagal
// (TIMED_OUT/CHANNEL_ERROR/CLOSED bukan karena dilepas sendiri) - event selama putus terlewat, jadi perlu muat ulang.
export function pantauStatusKanal(saatTersambungUlang: () => void, saatPutus?: () => void) {
  let pernah = false, dilepas = false
  return {
    status(s: string) {
      if (dilepas) return
      if (s === 'SUBSCRIBED') { if (pernah) saatTersambungUlang(); pernah = true; return }
      pernah = true // gagal/putus sebelum tersambung pertama juga dihitung
      saatPutus?.()
    },
    lepas() { dilepas = true },
  }
}
