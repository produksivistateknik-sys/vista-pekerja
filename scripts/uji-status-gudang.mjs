// Uji status buka/tutup gudang (14 Des 2026, jadwal otomatis tahap 2): fungsi murni lib/statusGudang.ts & pengendali
// lib/pemantauStatusGudang.ts dgn JAM PALSU + server tiruan (tanpa jaringan, tanpa Supabase, tanpa database).
// Jalankan: node scripts/uji-status-gudang.mjs   (Node >= 22.18 / 23.6: menjalankan .ts langsung lewat type stripping)
import assert from 'node:assert/strict'
import * as S from '../src/lib/statusGudang.ts'
import { buatPemantauStatusGudang, PESAN_CADANGAN, PESAN_GAGAL_PERBARUI, PESAN_GAGAL_MUAT, PESAN_BASI } from '../src/lib/pemantauStatusGudang.ts'

let lulus = 0
const kasus = async (nama, fn) => {
  try { await fn(); lulus++; console.log('LULUS ', nama) } catch (e) { console.log('GAGAL ', nama, '\n   ', e.message); process.exitCode = 1 }
}
const WIB = 7 * 3600e3
const wib = (s) => Date.parse(s + '+07:00') // '2026-12-14T15:00:00' -> epoch ms
const tunggu = () => new Promise(r => setImmediate(r))
const SEED = S.dariBarisTabel([
  ...[1, 2, 3, 4, 5].flatMap(h => [[h, 0, 480], [h, 600, 900], [h, 1020, 1440]]),
  [6, 0, 480], [6, 600, 720], [6, 840, 1440], [7, 0, 480], [7, 1020, 1440],
].map(([hari, mulai_menit, selesai_menit]) => ({ hari, mulai_menit, selesai_menit })))

// ── server tiruan: status dari mode + jadwal + jam server (cermin status_gudang_pada; dicari per menit, maks 192 jam) ──
function buatServer(jamServer) {
  const sv = { mode: 'otomatis', isLocked: false, jadwal: SEED, panggilan: 0, rpcAda: true, gagalBerikut: 0, tundaJawab: null }
  sv.status = () => {
    const t = jamServer()
    if (sv.mode === 'manual') return { terbuka: !sv.isLocked, mode: 'manual', sebab: 'manual', berubah_pada: null, waktu_server: new Date(t).toISOString() }
    const buka = S.terbukaMenurutJadwal(sv.jadwal, t)
    let ubah = null
    const awalMenit = Math.floor(t / 60e3) * 60e3
    for (let m = awalMenit + 60e3; m <= t + 192 * 3600e3; m += 60e3) if (S.terbukaMenurutJadwal(sv.jadwal, m) !== buka) { ubah = m; break }
    return { terbuka: buka, mode: 'otomatis', sebab: buka ? 'jadwal' : 'di luar jadwal', berubah_pada: ubah == null ? null : new Date(ubah).toISOString(), waktu_server: new Date(t).toISOString() }
  }
  sv.rpc = () => {
    sv.panggilan++
    if (!sv.rpcAda) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.status_gudang_efektif' } })
    if (sv.gagalBerikut > 0) { sv.gagalBerikut--; return Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }) }
    if (sv.rtt) { sv.rtt.majukan(sv.rtt.naik); const j = { data: [sv.status()], error: null }; sv.rtt.majukan(sv.rtt.turun); return Promise.resolve(j) }
    const jawab = { data: [sv.status()], error: null }
    return sv.tundaJawab ? sv.tundaJawab(jawab) : Promise.resolve(jawab)
  }
  sv.gagalTabel = false
  sv.isLocked_ = () => Promise.resolve(sv.gagalTabel ? { data: null, error: { message: 'Failed to fetch' } }
    : { data: sv.rpcAda ? { is_locked: sv.isLocked, mode: sv.mode } : { is_locked: sv.isLocked }, error: null })
  sv.jadwal_ = () => Promise.resolve(sv.gagalTabel ? { data: null, error: { message: 'Failed to fetch' } }
    : { data: S.keArgumenRpc(sv.jadwal).map(x => ({ hari: x.hari, mulai_menit: x.mulai, selesai_menit: x.selesai })), error: null })
  return sv
}
// ── perangkat tiruan: jam HP sendiri (bisa maju/mundur dari jam server) + timer palsu ──
function buatPerangkat(server, jamHp) {
  const timer = new Map(); let idBerikut = 1
  const keadaanLog = []
  const p = buatPemantauStatusGudang({
    panggilRpc: () => server.rpc(), bacaIsLocked: () => server.isLocked_(), bacaJadwal: () => server.jadwal_(), sekarang: () => jamHp.t,
    pasangTimer: (fn, ms) => { const id = idBerikut++; timer.set(id, { at: jamHp.t + ms, fn, ms }); return id },
    hapusTimer: id => timer.delete(id), onUbah: k => keadaanLog.push(k),
  })
  return { p, timer, keadaanLog, get k() { return p.keadaan } }
}
// Majukan jam global (server & semua HP sama-sama maju) sambil menyalakan timer yang jatuh tempo, berurutan.
async function majukan(jam, perangkat, ms) {
  const akhir = jam.server + ms
  for (;;) {
    let calon = null
    for (const d of perangkat) for (const [id, x] of d.timer) {
      const atServer = x.at - d.jamHp.t + jam.server // waktu server saat timer HP ini berbunyi
      if (atServer <= akhir && (!calon || atServer < calon.atServer)) calon = { d, id, x, atServer }
    }
    if (!calon) break
    const maju = calon.atServer - jam.server
    jam.server += maju; for (const d of perangkat) d.jamHp.t += maju
    calon.d.timer.delete(calon.id); calon.x.fn(); await tunggu(); await tunggu()
  }
  const sisa = akhir - jam.server
  jam.server += sisa; for (const d of perangkat) d.jamHp.t += sisa
}
function dunia(mulaiWib, selisihHpMs = 0) {
  const jam = { server: wib(mulaiWib) }
  const server = buatServer(() => jam.server)
  const jamHp = { t: jam.server - selisihHpMs } // selisih = server - HP
  const d = buatPerangkat(server, jamHp); d.jamHp = jamHp
  return { jam, server, d }
}

// ══════════════════════════════ 1. FUNGSI MURNI ══════════════════════════════
await kasus('jamWib & hariIsoWib (tidak bergantung zona HP)', () => {
  assert.equal(S.jamWib(wib('2026-12-14T15:00:00')), '15.00')
  assert.equal(S.jamWib(wib('2026-12-15T00:00:00')), '00.00')
  assert.equal(S.hariIsoWib(wib('2026-12-14T23:59:00')), 1) // 14 Des 2026 = Senin
  assert.equal(S.hariIsoWib(wib('2026-12-20T00:00:00')), 7)
})
await kasus('teksOperator: otomatis tutup -> "Buka lagi pukul HH.MM (Hari)" (hari selalu ada)', () => {
  const now = wib('2026-12-14T15:30:00')
  const s = { terbuka: false, mode: 'otomatis', sebab: 'di luar jadwal', berubahPadaMs: wib('2026-12-14T17:00:00') }
  assert.equal(S.teksOperator(s, now), 'Buka lagi pukul 17.00 (Senin)')
  assert.equal(S.teksOperator({ ...s, berubahPadaMs: wib('2026-12-15T00:00:00') }, now), 'Buka lagi pukul 00.00 (Selasa)')
})
await kasus('teksOperator: otomatis buka -> "Gudang tutup pukul HH.MM" (+hari bila bukan hari ini)', () => {
  const now = wib('2026-12-14T12:00:00')
  const s = { terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubahPadaMs: wib('2026-12-14T15:00:00') }
  assert.equal(S.teksOperator(s, now), 'Gudang tutup pukul 15.00')
  assert.equal(S.teksOperator({ ...s, berubahPadaMs: wib('2026-12-15T08:00:00') }, now), 'Gudang tutup pukul 08.00 (Selasa)')
})
await kasus('teksOperator: manual -> null (teks lama), null -> null, tanpa perubahan 8 hari', () => {
  assert.equal(S.teksOperator({ terbuka: false, mode: 'manual', sebab: 'manual', berubahPadaMs: null }, 0), null)
  assert.equal(S.teksOperator(null, 0), null)
  assert.equal(S.teksOperator({ terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubahPadaMs: null }, 0), 'Gudang buka terus sesuai jadwal.')
  assert.equal(S.teksOperator({ terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubahPadaMs: null, perkiraan: true }, 0), null)
})
await kasus('K3: tutup tepat tengah malam -> "Gudang tutup pukul 24.00"; perubahanBerikut', () => {
  const s = { terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubahPadaMs: wib('2026-12-15T00:00:00') }
  assert.equal(S.teksOperator(s, wib('2026-12-14T20:00:00')), 'Gudang tutup pukul 24.00')
  assert.equal(S.teksBannerLembar(s, wib('2026-12-14T20:00:00')), 'Sekarang: BUKA · tutup pukul 24.00')
  assert.equal(S.teksBannerLembar({ ...s, terbuka: false }, wib('2026-12-14T20:00:00')), 'Sekarang: TUTUP · buka lagi pukul 00.00 (Selasa)')
  assert.equal(S.jamWib(S.perubahanBerikut(SEED, wib('2026-12-14T12:00:00'))), '15.00')
  assert.equal(S.perubahanBerikut(SEED, wib('2026-12-14T17:30:00')), wib('2026-12-15T08:00:00'))
  const kosong = S.jadwalKosong(); kosong[1] = [{ mulai: 0, selesai: 1440 }]
  assert.equal(S.perubahanBerikut(kosong, wib('2026-12-14T12:00:00')), wib('2026-12-15T00:00:00'))
})
await kasus('teksBannerLembar: BUKA/TUTUP/manual', () => {
  const now = wib('2026-12-14T12:00:00')
  assert.equal(S.teksBannerLembar({ terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubahPadaMs: wib('2026-12-14T15:00:00') }, now), 'Sekarang: BUKA · tutup pukul 15.00')
  assert.equal(S.teksBannerLembar({ terbuka: false, mode: 'otomatis', sebab: 'di luar jadwal', berubahPadaMs: wib('2026-12-14T17:00:00') }, now), 'Sekarang: TUTUP · buka lagi pukul 17.00')
  assert.equal(S.teksBannerLembar({ terbuka: true, mode: 'manual', sebab: 'manual', berubahPadaMs: null }, now), 'Sekarang: BUKA (manual)')
})
await kasus('rapikanStatus & rpcTidakAda', () => {
  const r = S.rapikanStatus([{ terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubah_pada: '2026-12-14T08:00:00+00:00', waktu_server: 'x' }])
  assert.deepEqual(r, { terbuka: true, mode: 'otomatis', sebab: 'jadwal', berubahPadaMs: Date.parse('2026-12-14T08:00:00Z') })
  assert.equal(S.rapikanStatus([]), null); assert.equal(S.rapikanStatus(null), null); assert.equal(S.rapikanStatus({ terbuka: 'ya' }), null)
  assert.ok(S.rpcTidakAda({ code: 'PGRST202' })); assert.ok(S.rpcTidakAda({ code: '42883' }))
  assert.ok(!S.rpcTidakAda({ message: 'Failed to fetch' })); assert.ok(!S.rpcTidakAda(null))
  assert.ok(S.rpcTidakAda({ message: 'function public.status_gudang_efektif() does not exist' }))
  assert.ok(!S.rpcTidakAda({ code: '42P01', message: 'relation "gudang_jadwal" does not exist' }))
  assert.ok(!S.rpcTidakAda({ code: '42703', message: 'column "mode" does not exist' }))
})
await kasus('tundaTimerMs: dikoreksi selisih (HP mundur/maju 1 jam), minimal 250 ms, null bila tanpa perubahan', () => {
  const server = wib('2026-12-14T14:50:00'), ubah = wib('2026-12-14T15:00:00')
  assert.equal(S.tundaTimerMs(ubah, 0, server), 600e3 + S.MARGIN_TIMER_MS)
  assert.equal(S.tundaTimerMs(ubah, 3600e3, server - 3600e3), 600e3 + S.MARGIN_TIMER_MS) // HP terlambat 1 jam
  assert.equal(S.tundaTimerMs(ubah, -3600e3, server + 3600e3), 600e3 + S.MARGIN_TIMER_MS) // HP kecepatan 1 jam
  assert.equal(S.tundaTimerMs(ubah, 0, ubah + 5000), 250)
  assert.equal(S.tundaTimerMs(null, 0, server), null)
})
await kasus('validasiJadwal: cermin aturan server (kosong, bertumpuk, terbalik, >6, di luar 0..1440)', () => {
  assert.deepEqual(S.validasiJadwal(SEED), [])
  assert.match(S.validasiJadwal(S.jadwalKosong())[0], /minimal berisi 1 rentang/)
  const j = S.jadwalKosong(); j[1] = [{ mulai: 480, selesai: 600 }, { mulai: 570, selesai: 660 }]
  assert.match(S.validasiJadwal(j)[0], /Senin: 08\.00–10\.00 bertumpuk dengan 09\.30–11\.00/)
  j[1] = [{ mulai: 600, selesai: 600 }]; assert.match(S.validasiJadwal(j)[0], /selesai harus setelah/)
  j[1] = [{ mulai: 600, selesai: 1470 }]; assert.match(S.validasiJadwal(j)[0], /00\.00 dan 24\.00/)
  j[1] = Array.from({ length: 7 }, (_, i) => ({ mulai: i * 60, selesai: i * 60 + 30 })); assert.match(S.validasiJadwal(j)[0], /maksimal 6/)
  j[1] = [{ mulai: 0, selesai: 480 }, { mulai: 480, selesai: 600 }]; assert.deepEqual(S.validasiJadwal(j), []) // bersentuhan boleh
  j[1] = [{ mulai: 0, selesai: 481 }, { mulai: 480, selesai: 600 }]; assert.match(S.validasiJadwal(j)[0], /bertumpuk/) // tumpuk 1 menit
  j[1] = [{ mulai: 600, selesai: 700 }, { mulai: 0, selesai: 1440 }]; assert.match(S.validasiJadwal(j)[0], /bertumpuk/) // urutan acak
})
await kasus('segmenHari/ringkasHari/rentangBaru/salinHari/opsiMenit/keArgumenRpc', () => {
  assert.deepEqual(S.segmenHari(SEED[1]).map(x => [x.mulai, x.selesai, x.buka]), [[0, 480, true], [480, 600, false], [600, 900, true], [900, 1020, false], [1020, 1440, true]])
  assert.deepEqual(S.ringkasHari(SEED[1]), { buka: '00.00–08.00, 10.00–15.00, 17.00–24.00', tutup: '08.00–10.00, 15.00–17.00' })
  assert.deepEqual(S.ringkasHari([]), { buka: '—', tutup: '00.00–24.00' })
  assert.deepEqual(S.rentangBaru([]), { mulai: 0, selesai: 60 })
  assert.deepEqual(S.rentangBaru(SEED[1]), { mulai: 480, selesai: 540 })
  assert.equal(S.rentangBaru([{ mulai: 0, selesai: 1440 }]), null)
  const k = S.salinHari(SEED, 7, [1, 2]); assert.deepEqual(k[1], SEED[7]); assert.notEqual(k[1][0], SEED[7][0]); assert.deepEqual(k[3], SEED[3])
  assert.equal(S.opsiMenit('mulai').at(-1), 1410); assert.equal(S.opsiMenit('selesai').at(-1), 1440); assert.equal(S.opsiMenit('selesai')[0], 30)
  assert.ok(S.opsiMenit('mulai', 700).includes(700))
  assert.equal(S.keArgumenRpc(SEED).length, 20); assert.deepEqual(S.keArgumenRpc(SEED)[0], { hari: 1, mulai: 0, selesai: 480 })
})

// ══════════════════════════════ 2. PENGENDALI (jam palsu) ══════════════════════════════
for (const [nama, selisih] of [['jam HP tepat', 0], ['jam HP mundur 1 jam', 3600e3], ['jam HP maju 1 jam', -3600e3]]) {
  await kasus(`timer tepat di jam tutup 15.00 & status berubah tanpa reload (${nama})`, async () => {
    const { jam, server, d } = dunia('2026-12-14T14:50:00', selisih)
    await d.p.muat('awal')
    assert.equal(d.k.status.terbuka, true); assert.equal(server.panggilan, 1)
    assert.ok(Math.abs(d.k.selisihMs - selisih) < 5, 'selisih ' + d.k.selisihMs)
    const [t] = [...d.timer.values()]; assert.equal(d.timer.size, 1); assert.equal(t.ms, 600e3 + S.MARGIN_TIMER_MS)
    await majukan(jam, [d], 600e3); assert.equal(d.k.status.terbuka, true); assert.equal(server.panggilan, 1)
    await majukan(jam, [d], 1e3)
    assert.equal(d.k.status.terbuka, false); assert.equal(d.k.status.perkiraan, undefined, 'sudah dipastikan server')
    assert.equal(server.panggilan, 2, 'satu panggilan sesudah timer')
    assert.equal(S.jamWib(d.k.status.berubahPadaMs), '17.00')
    assert.ok(d.keadaanLog.some(k => k.status?.perkiraan && k.status.terbuka === false), 'dibalik di layar dulu')
  })
}
for (const [naik, turun] of [[1800, 200], [200, 1800], [1000, 1000]]) {
  await kasus(`latensi asimetris (naik ${naik} ms, turun ${turun} ms): timer tidak berbunyi sebelum jam server, tanpa kedip`, async () => {
    const { jam, server, d } = dunia('2026-12-14T14:50:00', 3600e3)
    server.rtt = { naik, turun, majukan: ms => { jam.server += ms; d.jamHp.t += ms } }
    await d.p.muat('awal')
    await majukan(jam, [d], 700e3)
    assert.equal(d.k.status.terbuka, false)
    assert.equal(server.panggilan, 2, 'tepat 1 panggilan sesudah timer (tidak ada putaran ulang)')
    const benar = d.keadaanLog.filter(k => k.status && !k.status.perkiraan).map(k => k.status.terbuka)
    assert.deepEqual(benar, [true, false], 'tidak kembali ke BUKA sesudah dibalik')
  })
}
await kasus('tanpa polling: 7 hari jadwal awal = 1 panggilan awal + 1 per perubahan status', async () => {
  const { jam, server, d } = dunia('2026-12-14T07:00:00')
  await d.p.muat('awal')
  let perubahan = 0, terakhir = d.k.status.terbuka
  const awal = jam.server
  while (jam.server < awal + 7 * 24 * 3600e3) {
    await majukan(jam, [d], 3600e3)
    // hitung perubahan nyata selama jam ini dari log
  }
  for (const k of d.keadaanLog) if (k.status && !k.status.perkiraan && k.status.terbuka !== terakhir) { perubahan++; terakhir = k.status.terbuka }
  // Seed: Sen-Jum 4 perubahan/hari, Sab 4, Min 2 (17.00 buka & 08.00 tutup) minus tumpang tengah malam yg menyambung
  assert.equal(server.panggilan, 1 + perubahan, `panggilan ${server.panggilan}, perubahan ${perubahan}`)
  assert.ok(perubahan >= 25 && perubahan <= 30, 'perubahan ' + perubahan)
  assert.equal(d.timer.size, 1, 'selalu tepat 1 timer aktif')
})
await kasus('RPC belum ada (PGRST202) -> perilaku lama is_locked, tanpa timer, tanpa galat', async () => {
  const { server, d } = dunia('2026-12-14T12:00:00')
  server.rpcAda = false; server.isLocked = true
  await d.p.muat('awal')
  assert.deepEqual([d.k.status.terbuka, d.k.status.mode, d.k.status.cadangan, d.k.galat, d.timer.size], [false, 'manual', true, null, 0])
  server.isLocked = false; await d.p.muat('realtime'); assert.equal(d.k.status.terbuka, true)
})
await kasus('RPC gagal (sinyal) saat awal, mode Manual -> is_locked + pesan; saat sudah termuat -> status terakhir + pesan', async () => {
  const a = dunia('2026-12-14T12:00:00'); a.server.gagalBerikut = 1; a.server.isLocked = true; a.server.mode = 'manual'
  await a.d.p.muat('awal')
  assert.deepEqual([a.d.k.status.terbuka, a.d.k.status.mode, a.d.k.status.cadangan, a.d.k.galat], [false, 'manual', undefined, PESAN_CADANGAN])
  const b = dunia('2026-12-14T14:00:00')
  await b.d.p.muat('awal'); b.server.gagalBerikut = 1
  await b.d.p.muat('sambung-ulang')
  assert.equal(b.d.k.status.terbuka, true); assert.equal(b.d.k.status.cadangan, undefined); assert.equal(b.d.k.galat, PESAN_GAGAL_PERBARUI)
  assert.equal(b.d.timer.size, 1, 'timer lama tetap berlaku')
  await b.d.p.muat('sambung-ulang'); assert.equal(b.d.k.galat, null, 'galat hilang saat berhasil')
})
await kasus('M1: RPC gagal (sinyal) saat awal, mode OTOMATIS -> status dari gudang_jadwal, BUKAN is_locked; jam berikutnya server dicoba lagi', async () => {
  const { jam, server, d } = dunia('2026-12-14T09:00:00') // Senin 08.00-10.00 TUTUP
  server.isLocked = false; server.gagalBerikut = 1
  await d.p.muat('awal')
  assert.deepEqual([d.k.status.terbuka, d.k.status.mode, d.k.status.cadangan, d.k.galat], [false, 'otomatis', undefined, PESAN_CADANGAN])
  assert.equal(S.jamWib(d.k.status.berubahPadaMs), '10.00'); assert.equal(d.timer.size, 1)
  await majukan(jam, [d], 3600e3 + 5000)
  assert.deepEqual([d.k.status.terbuka, d.k.galat, server.panggilan], [true, null, 2])
})
await kasus('M2: HP tidur 07.00->18.00, RPC gagal -> tidak membalik sekali secara buta; tabel terbaca -> status benar', async () => {
  const { jam, server, d } = dunia('2026-12-14T07:00:00')
  await d.p.muat('awal'); assert.equal(d.k.status.terbuka, true)
  const [id] = d.timer.keys(); const tertahan = d.timer.get(id); d.timer.delete(id)
  jam.server = wib('2026-12-14T18:00:00'); d.jamHp.t = jam.server
  server.gagalBerikut = 2
  tertahan.fn(); await tunggu(); await tunggu(); await tunggu() // timer terlambat 10 jam berbunyi, RPC gagal
  assert.ok(!d.keadaanLog.some(k => k.status?.perkiraan), 'tidak ada tebakan balik')
  assert.equal(d.k.status.terbuka, true); assert.equal(S.jamWib(d.k.status.berubahPadaMs), '08.00')
  await d.p.muat('layar-menyala') // RPC gagal lagi (ke-2), tetap benar dari tabel
  assert.equal(d.k.status.terbuka, true)
})
await kasus('M2b: HP tidur, RPC & tabel gagal -> status basi TIDAK dibalik, pesan basi, tanpa timer', async () => {
  const { jam, server, d } = dunia('2026-12-14T07:00:00')
  await d.p.muat('awal')
  const [id] = d.timer.keys(); const tertahan = d.timer.get(id); d.timer.delete(id)
  jam.server = wib('2026-12-14T09:00:00'); d.jamHp.t = jam.server
  server.gagalBerikut = 9; server.gagalTabel = true
  tertahan.fn(); await tunggu(); await tunggu(); await tunggu()
  assert.deepEqual([d.k.status.terbuka, d.k.status.perkiraan, d.k.galat, d.timer.size], [true, undefined, PESAN_BASI, 0])
})
await kasus('M1b: timer membalik lalu RPC gagal -> status tebakan tidak tertahan; tabel dibaca & timer berikutnya terpasang', async () => {
  const { jam, server, d } = dunia('2026-12-19T11:50:00') // Sabtu: buka 10-12, tutup 12-14, buka 14.00
  await d.p.muat('awal'); assert.equal(d.k.status.terbuka, true)
  server.gagalBerikut = 1 // panggilan sesudah timer 12.00 gagal sesaat
  await majukan(jam, [d], 10 * 60e3 + 5000)
  assert.deepEqual([d.k.status.terbuka, d.k.status.perkiraan, d.timer.size], [false, undefined, 1])
  assert.equal(S.jamWib(d.k.status.berubahPadaMs), '14.00')
  await majukan(jam, [d], 2 * 3600e3)
  assert.equal(d.k.status.terbuka, true, 'jam 14.00 buka lagi tanpa layar dimatikan')
})
await kasus('K1: terapkan() dgn data tak dikenali tidak membuang muat() yang sedang berjalan', async () => {
  const { server, d } = dunia('2026-12-14T14:00:00')
  let lepas; server.tundaJawab = j => new Promise(r => { lepas = () => r(j) })
  const jalan = d.p.muat('awal'); d.p.terapkan([]); lepas(); await jalan
  assert.equal(d.k.status?.terbuka, true)
})
await kasus('RPC & is_locked sama-sama gagal saat awal -> pesan gagal muat, status null (form tetap tampil)', async () => {
  const { server, d } = dunia('2026-12-14T12:00:00'); server.gagalBerikut = 1
  server.isLocked_ = () => Promise.resolve({ data: null, error: { message: 'Failed to fetch' } })
  await d.p.muat('awal'); assert.equal(d.k.status, null); assert.equal(d.k.galat, PESAN_GAGAL_MUAT)
})
await kasus('realtime putus-sambung: jawaban lama yang datang terlambat diabaikan', async () => {
  const { jam, server, d } = dunia('2026-12-14T14:00:00')
  await d.p.muat('awal')
  let lepasLambat
  server.tundaJawab = j => new Promise(r => { lepasLambat = () => r(j) }) // panggilan ke-2 menggantung (sinyal jelek)
  const lambat = d.p.muat('realtime')
  server.tundaJawab = null
  jam.server = wib('2026-12-14T15:30:00'); d.jamHp.t = jam.server
  server.mode = 'manual'; server.isLocked = true
  await d.p.muat('sambung-ulang') // panggilan ke-3 (lebih baru) selesai duluan
  lepasLambat(); await lambat
  assert.deepEqual([d.k.status.mode, d.k.status.terbuka, d.timer.size], ['manual', false, 0])
})
await kasus('tab disembunyikan melewati jam tutup (timer ditahan browser) -> layar menyala membetulkan & timer lama dibuang', async () => {
  const { jam, server, d } = dunia('2026-12-14T14:50:00')
  await d.p.muat('awal')
  const idLama = [...d.timer.keys()][0]
  const tertahan = d.timer.get(idLama); d.timer.delete(idLama) // browser menahan timer (tab tersembunyi)
  jam.server = wib('2026-12-14T16:10:00'); d.jamHp.t = jam.server
  await d.p.muat('layar-menyala')
  assert.equal(d.k.status.terbuka, false); assert.equal(S.jamWib(d.k.status.berubahPadaMs), '17.00')
  assert.equal(d.timer.size, 1); assert.equal([...d.timer.values()][0].ms, 50 * 60e3 + S.MARGIN_TIMER_MS)
  tertahan.fn(); await tunggu(); await tunggu() // timer lama yang akhirnya berbunyi tetap aman: server memastikan lagi
  assert.equal(d.k.status.terbuka, false); assert.equal(server.panggilan, 3)
})
await kasus('dua perangkat Gudang bersamaan: ubah mode di A -> realtime -> A & B sama', async () => {
  const jam = { server: wib('2026-12-14T15:30:00') }
  const server = buatServer(() => jam.server)
  const A = buatPerangkat(server, { t: jam.server }); A.jamHp = { t: jam.server }
  const jamB = { t: jam.server - 3600e3 }; const B = buatPerangkat(server, jamB); B.jamHp = jamB
  A.jamHp = { t: jam.server }
  await A.p.muat('awal'); await B.p.muat('awal')
  assert.equal(A.k.status.terbuka, false); assert.equal(B.k.status.terbuka, false)
  // A pindah ke manual (server mempertahankan status: TUTUP), lalu buka manual
  server.mode = 'manual'; server.isLocked = true
  A.p.terapkan([server.status()]); await B.p.muat('realtime')
  assert.deepEqual([A.k.status.mode, B.k.status.mode, A.timer.size, B.timer.size], ['manual', 'manual', 0, 0])
  server.isLocked = false; await A.p.muat('realtime'); await B.p.muat('realtime')
  assert.deepEqual([A.k.status.terbuka, B.k.status.terbuka], [true, true])
  // kembali otomatis: keduanya ikut jadwal & timer masing2 jatuh di 17.00 server walau jam B mundur 1 jam
  server.mode = 'otomatis'; A.p.terapkan([server.status()]); await B.p.muat('realtime')
  await majukan(jam, [A, B], 90 * 60e3 + 1000)
  assert.deepEqual([A.k.status.terbuka, B.k.status.terbuka], [true, true])
})
await kasus('terapkan() membuat jawaban muat() yang sedang berjalan basi; hentikan() membersihkan timer', async () => {
  const { server, d } = dunia('2026-12-14T14:00:00')
  let lepas; server.tundaJawab = j => new Promise(r => { lepas = () => r(j) })
  const jalan = d.p.muat('awal')
  d.p.terapkan([{ terbuka: false, mode: 'manual', sebab: 'manual', berubah_pada: null, waktu_server: new Date().toISOString() }])
  lepas(); await jalan
  assert.equal(d.k.status.mode, 'manual')
  server.tundaJawab = null; await d.p.muat('realtime'); assert.equal(d.timer.size, 1)
  d.p.hentikan(); assert.equal(d.timer.size, 0)
  const n = server.panggilan; await d.p.muat('realtime'); assert.equal(server.panggilan, n, 'tidak memanggil setelah berhenti')
})
await kasus('pratinjau konfirmasi = server tiruan di seluruh menit 1 minggu (terbukaMenurutJadwal)', () => {
  const awal = wib('2026-12-14T00:00:00')
  for (let m = 0; m < 7 * 1440; m += 30) {
    const t = awal + m * 60e3, hari = Math.floor(m / 1440) + 1, menit = m % 1440
    const harap = SEED[hari].some(r => r.mulai <= menit && menit < r.selesai)
    assert.equal(S.terbukaMenurutJadwal(SEED, t), harap, `menit ${m}`)
  }
})

console.log(`\n${lulus} kasus lulus${process.exitCode ? ' - ADA YANG GAGAL' : ''}.`)
void WIB
