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

// Penanda TULISAN SENDIRI: id baris yang baru saja ditulis HP ini (mis. konfirmasi diambil, tanda dibaca). Event realtime
// UPDATE utk id itu dalam `masaMs` diabaikan - tampilan sudah diperbarui di tempat, muat ulang hanya membuang request.
export type PayloadRealtime = { eventType?: string; new?: { id?: number } | null }
export function buatPenandaTulisanSendiri(masaMs = 8000) {
  const peta = new Map<number, number>()
  return {
    tandai(ids: number[]) { const t = Date.now(); for (const id of ids) peta.set(id, t) },
    dariSendiri(payload: PayloadRealtime): boolean {
      if (payload?.eventType !== 'UPDATE') return false
      const id = payload.new?.id
      if (id == null) return false
      const t = peta.get(id)
      if (t == null) return false
      if (Date.now() - t > masaMs) { peta.delete(id); return false }
      return true
    },
  }
}
