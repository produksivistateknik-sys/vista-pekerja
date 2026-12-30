// UJI RILIS B1 - aplikasi operator menghormati tanda "tidak diperlukan" (30 Des 2026). Tanpa jaringan, tanpa Supabase:
// klien tiruan di memori. Modul TS (lib/tandaOperator, kodeDikecualikan, muatKodeDikecualikan + panelHelpers.tsx asli)
// dibundel dgn rolldown (sudah ada di node_modules lewat Vite); lib/supabase diganti tiruan.
// Jalankan: node scripts/uji-tanda-operator.mjs            (uji)
//           node scripts/uji-tanda-operator.mjs --mutasi   (uji + uji mutasi: setiap aturan dirusak -> uji WAJIB gagal)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'
import ts from 'typescript'

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = (p) => path.join(AKAR, 'src', p)
const baca = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
const ASLI = {
  tanda: baca(SRC('lib/tandaOperator.ts')),
  kode: baca(SRC('lib/kodeDikecualikan.ts')),
  muat: baca(SRC('lib/muatKodeDikecualikan.ts')),
  view: baca(SRC('components/OperatorView.tsx')),
}
let NOMOR = 0
async function bundel(sumber) {
  const ganti = { [path.normalize(SRC('lib/tandaOperator.ts'))]: sumber.tanda, [path.normalize(SRC('lib/kodeDikecualikan.ts'))]: sumber.kode, [path.normalize(SRC('lib/muatKodeDikecualikan.ts'))]: sumber.muat }
  const b = await rolldown({
    input: 'masuk-uji', platform: 'node', logLevel: 'silent',
    plugins: [{
      name: 'uji',
      resolveId(id, dari) {
        if (id === 'masuk-uji') return id
        if (id === './supabase' && dari && dari.includes(path.join('src', 'lib'))) return 'supabase-tiruan'
        return null
      },
      load(id) {
        if (id === 'masuk-uji') return `export * from ${JSON.stringify(SRC('lib/tandaOperator.ts'))}; export * as K from ${JSON.stringify(SRC('lib/kodeDikecualikan.ts'))}; export * as M from ${JSON.stringify(SRC('lib/muatKodeDikecualikan.ts'))}; export { selesaiSebelumTanggal, getLatestProgress, getProgressOnDate, sudahDisimpan100Pada, getFlatOperatorIds, getRelevantProsesForKode, getBestProgressMap, computeProsesStatus, alasanNotYet, getFirstCompletionDate } from ${JSON.stringify(SRC('lib/panelHelpers.tsx'))};`
        if (id === 'supabase-tiruan') return 'export const supabase = {}; export const supabaseUrl = ""; export const supabaseAnonKey = "";'
        const n = path.normalize(id)
        if (ganti[n] !== undefined) return ganti[n]
        return null
      },
    }],
  })
  const { output } = await b.generate({ format: 'esm' })
  const f = path.join(os.tmpdir(), `uji-tanda-operator-${process.pid}-${NOMOR++}.mjs`)
  fs.writeFileSync(f, output[0].code)
  try { return await import(pathToFileURL(f).href) } finally { try { fs.unlinkSync(f) } catch { /* biarkan */ } }
}

// ── klien tiruan ─────────────────────────────────────────────────────────────────────────────────────────
function klienTiruan(baris = []) {
  const db = { baris, gagalView: 0, gagalRpc: 0, panggilView: [], panggilRpc: [], tunda: null }
  const hasil = (fn) => ({ then: (ok, err) => (db.tunda ? db.tunda() : Promise.resolve()).then(fn).then(ok, err) })
  db.from = (nama) => {
    const q = { nama, ids: null }
    const b = {
      select: () => b,
      in: (kol, ids) => { q.ids = ids; return b },
      order: () => b,
      range: (a, z) => {
        db.panggilView.push({ nama, ids: q.ids, a, z })
        return hasil(() => {
          if (db.gagalView > 0) { db.gagalView--; return { data: null, error: { message: 'jaringan putus (tiruan)' } } }
          const cocok = db.baris.filter((r) => !q.ids || q.ids.map(Number).includes(Number(r.panel_id)))
          return { data: cocok.slice(a, z + 1), error: null }
        })
      },
    }
    return b
  }
  db.rpc = (nama, args) => ({
    range: (a, z) => {
      db.panggilRpc.push({ nama, args, a, z })
      return hasil(() => {
        if (db.gagalRpc > 0) { db.gagalRpc--; return { data: null, error: { message: 'jaringan putus (tiruan)' } } }
        const r = db.baris.filter((x) => args.p_panel_ids.map(Number).includes(Number(x.panel_id)) && (!args.p_proses || x.proses === args.p_proses))
        return { data: r.slice(a, z + 1), error: null }
      })
    },
  })
  return db
}

// ── data sintetis ────────────────────────────────────────────────────────────────────────────────────────
function acak(benih) { let s = benih >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) }
const TGL = '2026-12-30'
function dataSintetis(benih, nPanel = 60) {
  const r = acak(benih)
  const kodes = ['FS.4', 'FS.5', 'FS.11', 'FS.13', 'WM.2', 'WM.4', 'F3B.2', 'X.9']
  const busbar = ['LINE', 'NETRAL', 'GROUND', 'H-BUS', 'INCOMING']
  const qtys = [0, 1, 2, '3', ' 2', '', null, undefined, 5, -1, '0']
  const cfg = { wps: [{ wp: 'WP1', items: kodes.slice(0, 7).map((k) => ({ kode: k, nama: 'Nama ' + k })) }] }
  const panelsMap = {}, tasks = []
  for (let i = 1; i <= nPanel; i++) {
    const checklist = {}
    for (const k of [...kodes, ...busbar]) {
      if (r() < 0.15) continue
      const pbd = {}
      if (r() < 0.4) pbd['WIRING CONTROL'] = { [r() < 0.5 ? '2026-12-28' : TGL]: r() < 0.5 ? 100 : 40 }
      if (r() < 0.3) pbd['WIRING POWER'] = { '2026-12-29': 100 }
      checklist[k] = { qty: qtys[Math.floor(r() * qtys.length)], progress: { 'WIRING CONTROL': r() < 0.3 ? 100 : 0, BUSBAR: r() < 0.3 ? 100 : 10 }, progressByDate: pbd, qtyProses: {}, qtyProsesByDate: {}, progressHistory: [] }
    }
    panelsMap[i] = { id: i, nama: 'P' + i, tipe: r() < 0.1 ? 'TANPA_CFG' : 'FS', checklist }
    for (const proses of ['WIRING CONTROL', 'WIRING POWER', 'BUSBAR', 'POTONG']) {
      const asal = proses === 'BUSBAR' ? busbar : kodes
      const komponen = asal.filter(() => r() < 0.6)
      if (r() < 0.2) komponen.push('__wiring_2org_3')
      if (r() < 0.15 && komponen.length) komponen.push(komponen[0]) // kode ganda (safety-net dedupe kartu)
      tasks.push({ id: tasks.length + 1, panel_id: i, proses, komponen })
      if (r() < 0.1) tasks.push({ id: tasks.length + 1, panel_id: i, proses, komponen: komponen.slice(0, 2) }) // dua renhar panel+proses sama
    }
  }
  const getEffCfg = (tipe) => (tipe === 'FS' ? cfg : null)
  return { panelsMap, tasks, getEffCfg, kodes, busbar }
}
// Tanda acak (per kode & '*') utk BUSBAR / WIRING + baris proses lain yang WAJIB diabaikan.
function tandaSintetis(benih, nPanel = 60) {
  const r = acak(benih * 7 + 3)
  const rows = []
  for (let i = 1; i <= nPanel; i++) {
    for (const proses of ['WIRING CONTROL', 'WIRING POWER', 'BUSBAR', 'POTONG']) {
      if (r() < 0.08) rows.push({ panel_id: i, kode_komponen: '*', proses, status: 'tidak_diperlukan' })
      for (const k of ['FS.4', 'FS.13', 'WM.2', 'LINE', 'GROUND']) if (r() < 0.15) rows.push({ panel_id: i, kode_komponen: k, proses, status: 'tidak_dipakai' })
    }
  }
  return rows
}

// Aturan LAMA loop kartu OperatorView (sebelum B1) - disalin dari HEAD main: tiga pemeriksaan berurutan.
function lamaBarisTampil(A, panel, kode, proses, adaItem) {
  const isBusbarKomp = proses === 'BUSBAR'
  if (!adaItem && !isBusbarKomp) return false
  const cl = panel.checklist?.[kode] || { qty: 0, qtyProses: {}, progress: {}, progressByDate: {}, qtyProsesByDate: {} }
  const qtyKomp = isBusbarKomp ? 0 : cl.qty || 0
  if (!isBusbarKomp && qtyKomp <= 0) return false
  if (!isBusbarKomp && A.selesaiSebelumTanggal(cl, proses, TGL)) return false
  return true
}
// Loop kartu OperatorView (urutan sama: token dilewati, dedupe panel_kode SEBELUM saringan, lalu keadaanBarisTugas + timer).
function bangunKartu(A, d, proses, { fitur, peta, timers = [] }) {
  const kartu = [], dilihat = new Set()
  for (const task of d.tasks.filter((t) => t.proses === proses)) {
    const panel = d.panelsMap[task.panel_id]
    if (!panel) continue
    const cfg = d.getEffCfg(panel.tipe)
    if (!cfg) continue
    const items = cfg.wps.flatMap((w) => w.items)
    for (const kode of task.komponen || []) {
      if (kode.startsWith('__wiring_')) continue
      const k = `${task.panel_id}_${kode}`
      if (dilihat.has(k)) continue
      dilihat.add(k)
      const keadaan = A.keadaanBarisTugas({ panel, panelId: task.panel_id, kode, proses, viewDate: TGL, adaItem: items.some((it) => it.kode === kode), fitur, peta })
      if (keadaan === 'buang') continue
      const bertanda = keadaan === 'bertanda'
      if (bertanda && !A.adaTimerBerjalanKode(timers, task.panel_id, kode, proses)) continue
      kartu.push({ panelId: task.panel_id, kode, bertanda })
    }
  }
  return kartu
}

// ── potongan KODE ASLI OperatorView (loop kartu & chip) ─────────────────────────────────────────────────────
let vMainTeks = null
try { vMainTeks = execSync('git show main:src/components/OperatorView.tsx', { cwd: AKAR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }).replace(/\r\n/g, '\n') } catch { /* tanpa git */ }
function potongOperatorView(teks) {
  const a = teks.indexOf('let rows:any[]=[];'), b = teks.indexOf('// Urutkan per WP', a)
  const c = teks.indexOf('const bukanSisaSelesai=(panel:any,k:string)=>'), e = teks.indexOf('const pc=PROSES_COLOR[pr]', c)
  const js = (t) => ts.transpileModule(t, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText
  return {
    loop: a > 0 && b > a ? new Function('scope', 'with(scope){' + js(teks.slice(a, b)) + '\nreturn rows;}') : null,
    chip: c > 0 && e > c ? new Function('scope', 'with(scope){' + js(teks.slice(c, e)) + '\nreturn {total:totalKomp,selesai:doneKomp};}') : null,
  }
}
function jalankanPotongan(A, pot, d, proses, fitur, timers) {
  const tasks = d.tasks.filter((t) => t.proses === proses)
  const scope = {
    tasks, proses, pr: proses, panelsMap: d.panelsMap, getEffCfg: d.getEffCfg, viewDate: TGL, PRIORITAS_COLOR: {}, timerHariIni: timers,
    timerPernahMulai: {}, prosesRelevanSet: new Set(), prosesRelevanHasMapping: new Set(), FITUR_TIDAK_DIPERLUKAN: fitur,
    keadaanBarisTugas: A.keadaanBarisTugas, adaTimerBerjalanKode: A.adaTimerBerjalanKode, kodeBertandaOperator: A.kodeBertandaOperator,
    selesaiSebelumTanggal: A.selesaiSebelumTanggal, getLatestProgress: A.getLatestProgress, getProgressOnDate: A.getProgressOnDate,
    sudahDisimpan100Pada: A.sudahDisimpan100Pada, getFlatOperatorIds: A.getFlatOperatorIds, getRelevantProsesForKode: A.getRelevantProsesForKode,
    getBestProgressMap: A.getBestProgressMap, computeProsesStatus: A.computeProsesStatus, alasanNotYet: A.alasanNotYet, getFirstCompletionDate: A.getFirstCompletionDate,
  }
  const rows = pot.loop(scope)
  return { kartu: rows.map((r) => ({ panelId: r.panelId, kode: r.kode, bertanda: !!r.bertanda })), chip: pot.chip(scope) }
}
// rumus chip LAMA (main) dgn saringan tambahan - pembanding R3
function jalanChipLama(A, d, proses, tambahan) {
  const tasks = d.tasks.filter((t) => t.proses === proses)
  const bukanSisa = (panel, k) => proses === 'BUSBAR' || !A.selesaiSebelumTanggal(panel?.checklist?.[k], proses, TGL)
  let total = 0, selesai = 0
  for (const t of tasks) {
    const panel = d.panelsMap[t.panel_id]
    for (const k of t.komponen || []) {
      if ((panel?.checklist?.[k]?.qty || 0) > 0 && bukanSisa(panel, k) && tambahan(t.panel_id, k)) total++
      if (A.getLatestProgress(panel?.checklist?.[k], proses) >= 100 && bukanSisa(panel, k) && tambahan(t.panel_id, k)) selesai++
    }
  }
  return { total, selesai }
}

// ── kerangka uji ─────────────────────────────────────────────────────────────────────────────────────────
async function jalankanUji(sumber, cetak) {
  let lulus = 0, gagal = 0
  const cek = (nama, kondisi, info = '') => { if (kondisi) lulus++; else { gagal++; if (cetak) console.log('GAGAL', nama, info) } }
  let A
  try { A = await bundel(sumber) } catch (e) { if (cetak) console.log('GAGAL bundel', e.message); return { lulus, gagal: gagal + 1 } }
  const { K, M } = A
  const tunggu = () => new Promise((r) => setImmediate(r))
  try {
    // F. flag & bentuk dasar
    cek('F1 flag default mati (tanpa VITE_FITUR_TIDAK_DIPERLUKAN)', A.FITUR_TIDAK_DIPERLUKAN === false)
    cek('F2 proses tanda = BUSBAR + WIRING saja', JSON.stringify([...A.PROSES_TANDA_OPERATOR].sort()) === JSON.stringify(['BUSBAR', 'WIRING CONTROL', 'WIRING POWER']))

    // S. saringan baris
    const peta = K.bangunPetaDikecualikan([
      { panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING CONTROL' },
      { panel_id: 2, kode_komponen: '*', proses: 'WIRING POWER' },
      { panel_id: 3, kode_komponen: 'LINE', proses: 'BUSBAR' },
      { panel_id: 4, kode_komponen: '*', proses: 'BUSBAR' },
      { panel_id: 5, kode_komponen: '*', proses: 'POTONG' }, // '*' proses lain diabaikan
      { panel_id: 5, kode_komponen: 'FS.4', proses: 'POTONG' }, // per kode proses lain: operator tidak menyaring
    ])
    const pnl = (id) => ({ id, tipe: 'FS', checklist: { 'FS.4': { qty: 2 }, 'FS.5': { qty: 1 }, LINE: {}, NETRAL: {} } })
    const kb = (id, kode, proses, fitur = true) => A.keadaanBarisTugas({ panel: pnl(id), panelId: id, kode, proses, viewDate: TGL, adaItem: true, fitur, peta })
    cek('S1 WIRING per kode bertanda', kb(1, 'FS.4', 'WIRING CONTROL') === 'bertanda')
    cek('S2 WIRING kode lain tetap tampil', kb(1, 'FS.5', 'WIRING CONTROL') === 'tampil')
    cek('S3 WIRING proses lain (POWER) tidak terpengaruh tanda CONTROL', kb(1, 'FS.4', 'WIRING POWER') === 'tampil')
    cek("S4 WIRING '*' menandai semua kode", kb(2, 'FS.4', 'WIRING POWER') === 'bertanda' && kb(2, 'FS.5', 'WIRING POWER') === 'bertanda')
    cek('S5 BUSBAR per kode bertanda, kode lain tampil', kb(3, 'LINE', 'BUSBAR') === 'bertanda' && kb(3, 'NETRAL', 'BUSBAR') === 'tampil')
    cek("S6 BUSBAR '*' menandai semua kode", kb(4, 'LINE', 'BUSBAR') === 'bertanda' && kb(4, 'NETRAL', 'BUSBAR') === 'bertanda')
    cek("S7 proses lain ('*' & per kode POTONG) tidak disaring", kb(5, 'FS.4', 'POTONG') === 'tampil')
    cek('S8 flag mati: bertanda tetap tampil', kb(1, 'FS.4', 'WIRING CONTROL', false) === 'tampil' && kb(4, 'LINE', 'BUSBAR', false) === 'tampil')
    cek('S9 peta global dipakai bila peta tidak diberikan', (() => { K.setPetaDikecualikanGlobal(peta); const h = A.keadaanBarisTugas({ panel: pnl(1), panelId: 1, kode: 'FS.4', proses: 'WIRING CONTROL', viewDate: TGL, adaItem: true, fitur: true }); K.setPetaDikecualikanGlobal(new Map()); return h === 'bertanda' })())

    // I. identik: flag mati / tanpa tanda = aturan lama, data sintetis banyak (qty aneh, selesai kemarin/hari ini, kode ganda)
    let nBanding = 0, beda = 0, bedaTanpaTanda = 0
    for (let benih = 1; benih <= 25; benih++) {
      const d = dataSintetis(benih)
      const petaAcak = K.bangunPetaDikecualikan(tandaSintetis(benih))
      for (const t of d.tasks) {
        const panel = d.panelsMap[t.panel_id]; const cfg = d.getEffCfg(panel.tipe); if (!cfg) continue
        const items = cfg.wps.flatMap((w) => w.items)
        for (const kode of t.komponen) {
          if (kode.startsWith('__wiring_')) continue
          const adaItem = items.some((it) => it.kode === kode)
          const lama = lamaBarisTampil(A, panel, kode, t.proses, adaItem)
          const mati = A.keadaanBarisTugas({ panel, panelId: t.panel_id, kode, proses: t.proses, viewDate: TGL, adaItem, fitur: false, peta: petaAcak }) === 'tampil'
          const nyalaKosong = A.keadaanBarisTugas({ panel, panelId: t.panel_id, kode, proses: t.proses, viewDate: TGL, adaItem, fitur: true, peta: new Map() }) === 'tampil'
          nBanding++; if (lama !== mati) beda++; if (lama !== nyalaKosong) bedaTanpaTanda++
        }
      }
    }
    cek(`I1 flag MATI (walau ada tanda) = aturan lama loop kartu (${nBanding} baris)`, beda === 0 && nBanding > 3000, `beda ${beda}`)
    cek('I2 flag nyala TANPA tanda = aturan lama loop kartu', bedaTanpaTanda === 0, `beda ${bedaTanpaTanda}`)

    // R / I3. LOOP KARTU & CHIP ASLI: potongan kode diambil dari OperatorView.tsx (branch) dan dari main (git), ditranspilasi,
    // lalu dijalankan pada data sintetis yang sama. Membandingkan KODE SUNGGUHAN, bukan salinan.
    const potBranch = potongOperatorView(sumber.view), potMain = vMainTeks ? potongOperatorView(vMainTeks) : null
    cek('R0 potongan loop kartu & chip ditemukan (branch & main)', !!potBranch.loop && !!potBranch.chip && (!vMainTeks || (!!potMain.loop && !!potMain.chip)))
    if (potBranch.loop && potMain?.loop) {
      let nKartu = 0, bedaMati = 0, bedaNyalaKosong = 0, bedaChipMati = 0, bedaChipKosong = 0, salahNyala = 0, salahChipNyala = 0, nBertandaTimer = 0, nHilang = 0
      for (let benih = 1; benih <= 20; benih++) {
        const d = dataSintetis(benih)
        const tanda = K.bangunPetaDikecualikan(tandaSintetis(benih))
        const timers = d.tasks.slice(0, 60).flatMap((t) => t.komponen.slice(0, 1).map((k) => ({ panel_id: t.panel_id, kode_komponen: k, proses: t.proses, selesai: null })))
        for (const proses of ['WIRING CONTROL', 'WIRING POWER', 'BUSBAR', 'POTONG']) {
          const jalan = (pot, fitur, peta) => { K.setPetaDikecualikanGlobal(peta); return jalankanPotongan(A, pot, d, proses, fitur, timers) }
          const lama = jalan(potMain, false, new Map())
          const mati = jalan(potBranch, false, tanda)
          const nyalaKosong = jalan(potBranch, true, new Map())
          const nyala = jalan(potBranch, true, tanda)
          nKartu += lama.kartu.length
          if (JSON.stringify(mati.kartu) !== JSON.stringify(lama.kartu)) bedaMati++
          if (JSON.stringify(nyalaKosong.kartu) !== JSON.stringify(lama.kartu)) bedaNyalaKosong++
          if (JSON.stringify(mati.chip) !== JSON.stringify(lama.chip)) bedaChipMati++
          if (JSON.stringify(nyalaKosong.chip) !== JSON.stringify(lama.chip)) bedaChipKosong++
          // flag nyala + tanda: kartu = kartu lama tanpa bertanda, kecuali bertanda ber-timer (ditandai bertanda)
          const bert = (k) => A.kodeBertandaOperator(k.panelId, proses, k.kode, true, tanda)
          const timerJalan = (k) => A.adaTimerBerjalanKode(timers, k.panelId, k.kode, proses)
          const harap = lama.kartu.filter((k) => !bert(k) || timerJalan(k)).map((k) => ({ ...k, bertanda: bert(k) }))
          if (JSON.stringify(nyala.kartu) !== JSON.stringify(harap)) { salahNyala++; if (cetak) console.log('   kartu nyala', proses, benih) }
          nBertandaTimer += harap.filter((k) => k.bertanda).length; nHilang += lama.kartu.length - harap.length
          // chip nyala + tanda = rumus lama dikurangi kode bertanda (per entri task, sama dgn rumus lama)
          const harapChip = jalanChipLama(A, d, proses, (pid, k) => !A.kodeBertandaOperator(pid, proses, k, true, tanda))
          if (JSON.stringify(nyala.chip) !== JSON.stringify(harapChip)) { salahChipNyala++; if (cetak) console.log('   chip nyala', proses, benih, nyala.chip, harapChip) }
        }
      }
      K.setPetaDikecualikanGlobal(new Map())
      cek(`R1 loop kartu ASLI flag MATI (walau ada tanda) = main (${nKartu} kartu)`, bedaMati === 0 && nKartu > 1500, `beda ${bedaMati}`)
      cek('I3a loop kartu ASLI flag NYALA tanpa tanda = main', bedaNyalaKosong === 0, `beda ${bedaNyalaKosong}`)
      cek('I3b chip ASLI flag MATI (walau ada tanda) = main', bedaChipMati === 0, `beda ${bedaChipMati}`)
      cek('I3c chip ASLI flag NYALA tanpa tanda = main (BUSBAR qty, kode ganda, kode di luar BOM sama)', bedaChipKosong === 0, `beda ${bedaChipKosong}`)
      cek('R2 flag nyala + tanda: bertanda tanpa timer hilang, bertanda ber-timer tetap (bertanda)', salahNyala === 0 && nHilang > 0 && nBertandaTimer > 0, `salah ${salahNyala} hilang ${nHilang} bertimer ${nBertandaTimer}`)
      cek('R3 flag nyala + tanda: chip = rumus lama dikurangi kode bertanda', salahChipNyala === 0, `salah ${salahChipNyala}`)
    }

    // T. kartu bertanda ber-timer tetap tampil; tanpa timer / timer selesai -> hilang
    const dT = { panelsMap: { 1: { id: 1, tipe: 'FS', checklist: { 'FS.4': { qty: 2 }, 'FS.5': { qty: 1 } } } }, tasks: [{ panel_id: 1, proses: 'WIRING CONTROL', komponen: ['FS.4', 'FS.5'] }], getEffCfg: () => ({ wps: [{ items: [{ kode: 'FS.4' }, { kode: 'FS.5' }] }] }) }
    const tanpaTimer = bangunKartu(A, dT, 'WIRING CONTROL', { fitur: true, peta })
    const denganTimer = bangunKartu(A, dT, 'WIRING CONTROL', { fitur: true, peta, timers: [{ panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING CONTROL', selesai: null }] })
    const timerSelesai = bangunKartu(A, dT, 'WIRING CONTROL', { fitur: true, peta, timers: [{ panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING CONTROL', selesai: '2026-12-30T03:00:00Z' }] })
    cek('T1 bertanda tanpa timer -> kartu hilang', tanpaTimer.length === 1 && tanpaTimer[0].kode === 'FS.5')
    cek('T2 bertanda + timer berjalan -> kartu tetap (bertanda)', denganTimer.length === 2 && denganTimer.find((k) => k.kode === 'FS.4')?.bertanda === true)
    cek('T3 timer sudah selesai -> kartu hilang', timerSelesai.length === 1)
    cek('T4 timer proses lain tidak dihitung', !A.adaTimerBerjalanKode([{ panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING POWER', selesai: null }], 1, 'FS.4', 'WIRING CONTROL'))
    cek('T5 tahap timer berjalan (BUSBAR semua tahap)', JSON.stringify(A.tahapTimerBerjalan([{ panel_id: 3, kode_komponen: 'LINE', proses: 'BUSBAR', tahap: 'FABRIKASI', selesai: null }, { panel_id: 3, kode_komponen: 'LINE', proses: 'BUSBAR', tahap: 'PLATING', selesai: null }, { panel_id: 3, kode_komponen: 'LINE', proses: 'BUSBAR', tahap: 'PASANG', selesai: 'x' }], 3, 'LINE', 'BUSBAR').sort()) === '["FABRIKASI","PLATING"]')

    // L. pemuatan peta (klien tiruan)
    K.setPetaDikecualikanGlobal(new Map())
    const r00 = await M.muatKodeDikecualikanTerurut(klienTiruan([]), [])
    cek('L0 (K2) daftar panel kosong: ok tanpa query, TIDAK dihitung pernah berhasil', r00.ok && !M.pemuatPernahBerhasil())
    const barisDb = [{ panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING CONTROL', status: 'tidak_dipakai' }, { panel_id: 9, kode_komponen: '*', proses: 'BUSBAR', status: 'tidak_diperlukan' }]
    const db1 = klienTiruan(barisDb); db1.gagalView = 1
    const r1 = await M.muatKodeDikecualikanTerurut(db1, [1, 9])
    cek('L1 muat PERTAMA gagal -> ok=false, belum pernah berhasil, peta kosong (kartu tampil biasa)', !r1.ok && !M.pemuatPernahBerhasil() && K.petaDikecualikanGlobal().size === 0)
    const r2 = await M.muatKodeDikecualikanTerurut(db1, [1, 9])
    cek('L2 muat berikutnya berhasil -> peta terpasang', r2.ok && M.pemuatPernahBerhasil() && K.kodeDikecualikan(1, 'WIRING CONTROL', 'FS.4') && K.prosesDikecualikan(9, 'BUSBAR'))
    db1.gagalView = 1
    const r3 = await M.muatKodeDikecualikanTerurut(db1, [1, 9])
    cek('L3 muat ULANG gagal -> data terakhir tetap dipakai', !r3.ok && K.kodeDikecualikan(1, 'WIRING CONTROL', 'FS.4') && K.prosesDikecualikan(9, 'BUSBAR'))
    const v0 = K.versiDikecualikanGlobal(); await M.muatKodeDikecualikanTerurut(db1, [1, 9])
    cek('L4 hasil sama -> versi tidak naik (tanpa render ulang)', K.versiDikecualikanGlobal() === v0)
    const db0 = klienTiruan(barisDb); const r0 = await M.muatKodeDikecualikanTerurut(db0, [])
    cek('L5 tanpa panel -> tanpa query, peta kosong', r0.ok && db0.panggilView.length === 0 && K.petaDikecualikanGlobal().size === 0)
    const banyak = Array.from({ length: 2500 }, (_, i) => ({ panel_id: 1 + (i % 1200), kode_komponen: 'K' + i, proses: 'WIRING CONTROL', status: 's' }))
    const dbB = klienTiruan(banyak); const ids = Array.from({ length: 1200 }, (_, i) => i + 1)
    const rB = await M.muatKodeDikecualikanTerurut(dbB, ids)
    const nKode = [...K.petaDikecualikanGlobal().values()].reduce((a, s) => a + s.size, 0)
    cek('L6 .range 1000 + panel dipecah per 1000 -> 2500 baris utuh', rB.ok && nKode === 2500 && dbB.panggilView.every((p) => p.ids.length <= 1000 && p.z - p.a === 999) && dbB.panggilView.length >= 4, `kode ${nKode} panggilan ${dbB.panggilView.length}`)
    // penjaga urutan: muat lama yang terlambat tidak menimpa
    const dbL = klienTiruan([{ panel_id: 1, kode_komponen: 'LAMA', proses: 'BUSBAR' }]); let lepas; dbL.tunda = () => new Promise((r) => { lepas = r })
    const pLama = M.muatKodeDikecualikanTerurut(dbL, [1]); await tunggu()
    const rBaru = await M.muatKodeDikecualikanTerurut(klienTiruan([{ panel_id: 1, kode_komponen: 'BARU', proses: 'BUSBAR' }]), [1])
    lepas(); const rLama = await pLama
    cek('L7 penjaga urutan: hasil muat lama yang terlambat diabaikan', rBaru.terbaru && !rLama.terbaru && K.kodeDikecualikan(1, 'BUSBAR', 'BARU') && !K.kodeDikecualikan(1, 'BUSBAR', 'LAMA'))
    K.setPetaDikecualikanGlobal(new Map())

    // P. penjaga Mulai (cek server)
    let jam = 1_000_000; const sekarang = () => jam
    A._resetCacheTanda()
    const dbP = klienTiruan([{ panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING CONTROL' }, { panel_id: 3, kode_komponen: 'LINE', proses: 'BUSBAR' }, { panel_id: 4, kode_komponen: '*', proses: 'BUSBAR' }, { panel_id: 2, kode_komponen: '*', proses: 'WIRING POWER' }])
    const kosong = new Map()
    const p1 = await A.periksaMulaiTanda(dbP, 1, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P1 jalur tunggal: WIRING bertanda di server (peta HP basi) -> ditolak', !p1.boleh && p1.alasan === 'bertanda' && dbP.panggilRpc.length === 1 && dbP.panggilRpc[0].nama === 'komponen_dikecualikan_aktif' && dbP.panggilRpc[0].args.p_proses === 'WIRING CONTROL' && dbP.panggilRpc[0].args.p_panel_ids[0] === 1)
    const p2 = await A.periksaMulaiTanda(dbP, 1, 'FS.5', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P2 kode lain tidak bertanda -> boleh', p2.boleh)
    const p3 = await A.periksaMulaiTanda(dbP, 3, 'LINE', 'BUSBAR', { peta: kosong, sekarang })
    cek('P3 BUSBAR (dgn tahap) per kode bertanda -> ditolak', !p3.boleh && p3.alasan === 'bertanda')
    const p4 = await A.periksaMulaiTanda(dbP, 4, 'NETRAL', 'BUSBAR', { peta: kosong, sekarang })
    const p4b = await A.periksaMulaiTanda(dbP, 2, 'FS.4', 'WIRING POWER', { peta: kosong, sekarang })
    cek("P4 '*' BUSBAR & '*' WIRING -> ditolak", !p4.boleh && !p4b.boleh)
    const nRpc = dbP.panggilRpc.length
    const p5 = await A.periksaMulaiTanda(dbP, 5, 'FS.4', 'POTONG', { peta: kosong, sekarang })
    const p5b = await A.periksaMulaiTanda(dbP, 5, 'Box Control', 'PASANG KOMPONEN', { peta: kosong, sekarang })
    cek('P5 proses lain (POTONG, PASANG KOMPONEN tahap WIRING) -> boleh tanpa query', p5.boleh && p5b.boleh && dbP.panggilRpc.length === nRpc)
    const petaHp = K.bangunPetaDikecualikan([{ panel_id: 7, kode_komponen: 'FS.4', proses: 'WIRING CONTROL' }])
    const p6 = await A.periksaMulaiTanda(dbP, 7, 'FS.4', 'WIRING CONTROL', { peta: petaHp, sekarang })
    cek('P6 peta HP sudah bertanda -> ditolak tanpa query', !p6.boleh && dbP.panggilRpc.length === nRpc)
    A._resetCacheTanda(); dbP.gagalRpc = 1
    const p7 = await A.periksaMulaiTanda(dbP, 8, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P7 cek gagal pada WIRING -> ditolak (koneksi)', !p7.boleh && p7.alasan === 'koneksi')
    const p7b = await A.periksaMulaiTanda(dbP, 8, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P8 hasil gagal tidak disimpan: tekan lagi = periksa ulang -> boleh', p7b.boleh)
    dbP.gagalRpc = 1
    const p9 = await A.periksaMulaiTanda(dbP, 8, 'NETRAL', 'BUSBAR', { peta: kosong, sekarang })
    cek('P9 cek gagal pada BUSBAR -> timer tetap boleh', p9.boleh)
    // massal: 5 operator x komponen bertanda sama -> 1 query, 1 pesan
    A._resetCacheTanda(); const nAwal = dbP.panggilRpc.length; const pesan = []
    const hasilMassal = await Promise.all([1, 2, 3, 4, 5].map(async () => {
      const p = await A.periksaMulaiTanda(dbP, 1, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
      if (!p.boleh) A.pesanTandaDitolak(1, 'FS.4', 'WIRING CONTROL', p.alasan, { tampil: (s) => pesan.push(s), sekarang })
      return p.boleh
    }))
    cek('P10 Mulai massal (5 operator): semua ditolak, 1 query, 1 pesan', hasilMassal.every((b) => !b) && dbP.panggilRpc.length - nAwal === 1 && pesan.length === 1, `query ${dbP.panggilRpc.length - nAwal} pesan ${pesan.length}`)
    jam += 3500; await A.periksaMulaiTanda(dbP, 1, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P11 cache 3 dtk: lewat 3 dtk -> periksa ulang ke server', dbP.panggilRpc.length - nAwal === 2)
    // pesan dibatasi
    A._resetCacheTanda(); const psn = []
    const t1 = A.pesanTandaDitolak(1, 'FS.4', 'WIRING CONTROL', 'bertanda', { tampil: (s) => psn.push(s), sekarang })
    const t2 = A.pesanTandaDitolak(1, 'FS.4', 'WIRING CONTROL', 'bertanda', { tampil: (s) => psn.push(s), sekarang })
    jam += 5001
    const t3 = A.pesanTandaDitolak(1, 'FS.4', 'WIRING CONTROL', 'bertanda', { tampil: (s) => psn.push(s), sekarang })
    const t4 = A.pesanTandaDitolak(1, 'FS.4', 'WIRING CONTROL', 'koneksi', { tampil: (s) => psn.push(s), sekarang })
    cek('P12 pesan dibatasi 5 dtk per komponen+alasan', t1 && !t2 && t3 && t4 && psn.length === 3)
    A._resetCacheTanda()
    const dbGantung = { rpc: () => ({ range: () => new Promise(() => {}) }) }
    const tw = await A.periksaMulaiTanda(dbGantung, 11, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang, batasMs: 30 })
    const tb = await A.periksaMulaiTanda(dbGantung, 11, 'LINE', 'BUSBAR', { peta: kosong, sekarang, batasMs: 30 })
    cek('P14 (M1) cek server menggantung -> batas waktu: WIRING ditolak (koneksi), BUSBAR boleh', !tw.boleh && tw.alasan === 'koneksi' && tb.boleh)
    cek('P15 batas waktu bawaan 4 dtk', A.BATAS_CEK_TANDA_MS === 4000)
    cek('P13 teks pesan jelas', /TIDAK DIPERLUKAN/.test(psn[0]) && /koneksi/.test(psn[2]))
  } catch (e) { gagal++; if (cetak) console.log('GAGAL (pengecualian)', e.stack) }

  // V. pemasangan di OperatorView (pemeriksaan sumber)
  cek('V11 loop kartu membuang bertanda tanpa timer berjalan', sumber.view.includes('if(bertanda&&!adaTimerBerjalanKode(timerHariIni,panelId,kode,proses))return;'))
  cek('V12 startTimer: tombol nonaktif selama cek & peta dimuat ulang saat ditolak karena tanda', sumber.view.includes('setTimerLoading(kunciCek);') && sumber.view.includes('finally{setTimerLoading(prev=>prev===kunciCek?null:prev);}') && sumber.view.includes('if(putusan.alasan==="bertanda")muatTanda(panelIdsRenhar(renharRef.current));'))
  cek('V13 Selesai kartu bertanda: galat ditangkap & dilaporkan', /\}catch\(err\)\{ \/\/ \(B1\.1 M2\)[\s\S]{0,400}alertGagalSimpan\(err,/.test(sumber.view))
  cek('V14 popup pilih komponen bersumber dari rows (bertanda tanpa timer sudah tersaring)', sumber.view.includes('const panelRows=rows.filter((r:any)=>r.panelId===komponenPopup.panelId&&tampilDiPopup(r));') && sumber.view.includes("rows.filter((r:any)=>(r.item?.nama||r.kode)===komponenPopupJenis.namaKomponen&&tampilDiPopup(r))"))
  cek('V15 kartu bertanda ber-timer tampil walau belum dikumpulkan; sel desktop menempel kiri', sumber.view.includes('rows.filter((r:any)=>r.bertanda||(selectedKomponen[') && sumber.view.includes('position:"sticky",left:0,width:"fit-content"'))
  const v = sumber.view
  const blokStart = v.slice(v.indexOf('const startTimer=async('), v.indexOf('const tanggal=hariKerjaWib();', v.indexOf('const startTimer=async(')))
  cek('V1 startTimer: penjaga tanda di balik flag, sebelum timer dibuat', /if\(FITUR_TIDAK_DIPERLUKAN\)\{[\s\S]{0,200}putusan=await periksaMulaiTanda\(supabase,panelId,kode,proses\);[\s\S]{0,200}if\(!putusan\.boleh\)\{\s*pesanTandaDitolak\(panelId,kode,proses,putusan\.alasan\);[\s\S]{0,150}return;/.test(blokStart))
  const nPanggil = (s) => (s.match(/startTimer\(/g) || []).length
  const vLama = vMainTeks
  cek('V0 main tersedia lewat git (uji pembanding main tidak dilewati)', !!vMainTeks)
  cek('V2 semua Mulai tetap lewat startTimer (jumlah pemanggil sama dgn main)', !vLama || nPanggil(v) === nPanggil(vLama), vLama ? `${nPanggil(v)} vs ${nPanggil(vLama)}` : '')
  cek('V3 muatTanda tidak melakukan apa pun saat flag mati', /const muatTanda=\(panelIds:\(number\|string\)\[\]\)=>\{\s*if\(!FITUR_TIDAK_DIPERLUKAN\)return;/.test(v))
  cek('V4 loop kartu memakai keadaanBarisTugas dgn flag', v.includes('keadaanBarisTugas({panel,panelId,kode,proses,viewDate,adaItem:!!item,fitur:FITUR_TIDAK_DIPERLUKAN})') && !/\n\s*if\(!item&&!isBusbarKomp\)return;/.test(v) && !/\n\s*if\(!isBusbarKomp&&qtyKomp<=0\)return;/.test(v))
  cek('V5 chip: rumus lama + kurangi kodeBertandaOperator', v.includes('const bukanBertandaChip=(t:{panel_id?:number;panelId?:number},k:string)=>!kodeBertandaOperator(t.panel_id||t.panelId,pr,k,FITUR_TIDAK_DIPERLUKAN);') && !v.includes('hitungChipProses'))
  cek('V6 aksi massal mengecualikan baris bertanda', v.includes('visibleRows.filter((r:any)=>!rowNotYetTanpaTimer(r)&&!r.bertanda)') && v.includes('&&!(FITUR_TIDAK_DIPERLUKAN&&kodeDikecualikan(r.panelId,"BUSBAR",r.kode))'))
  cek('V7 kartu bertanda (HP & desktop) hanya tombol Selesai', (v.match(/if\(r\.bertanda\)return\(/g) || []).length === 2 && (v.match(/onSelesai=\{\(\)=>selesaiTimerBertanda\(/g) || []).length === 2)
  cek('V8 rows.bertanda hanya dari keadaanBarisTugas', v.includes('...(bertanda?{bertanda:true}:{})') && v.includes('const bertanda=keadaanBaris==="bertanda";'))
  cek('V9 pesan "tanda admin belum termuat" di balik flag', v.includes('{FITUR_TIDAK_DIPERLUKAN&&tandaBelumTermuat&&('))
  if (vLama) {
    let bersih = true
    try {
      const beda = execSync('git diff --name-only main -- src/components/KomponenPasangView.tsx src/components/RiwayatKerjaView.tsx src/components/ArsipSeksiView.tsx src/components/PengingatWiring.tsx src/lib/pengingatWiring.ts src/lib/usePengingatWiring.ts src/lib/panelHelpers.tsx src/components/ProsesAktifView.tsx', { cwd: AKAR, encoding: 'utf8' }).trim()
      bersih = beda === ''
    } catch { bersih = false }
    cek('V10 tidak tersentuh: PASANG KOMPONEN, Riwayat, Arsip, Pengingat, panelHelpers, Proses Aktif', bersih)
  }
  return { lulus, gagal }
}

// ── mutasi ───────────────────────────────────────────────────────────────────────────────────────────────
const MUTASI = [
  ['tanda', 'keadaanBarisTugas tanpa cabang bertanda', `if (kodeBertandaOperator(a.panelId, a.proses, a.kode, a.fitur, a.peta)) return 'bertanda'`, `if (false) return 'bertanda'`],
  ['tanda', 'predikat bertanda berlaku utk semua proses', `fitur && PROSES_TANDA_OPERATOR.includes(proses) &&`, `fitur &&`],
  ['tanda', 'qty <= 0 menjadi < 0', `if (!busbar && (cl.qty || 0) <= 0) return 'buang'`, `if (!busbar && (cl.qty || 0) < 0) return 'buang'`],
  ['tanda', 'selesai sebelum tanggal dihapus', `if (!busbar && selesaiSebelumTanggal(cl, a.proses, a.viewDate)) return 'buang'`, ``],
  ['tanda', 'timer selesai ikut dihitung berjalan', `.some((t: any) => !t?.selesai &&`, `.some((t: any) => true &&`],
  ['tanda', 'predikat bertanda mengabaikan flag', `return fitur && PROSES_TANDA_OPERATOR.includes(proses) &&`, `return PROSES_TANDA_OPERATOR.includes(proses) &&`],
  ['tanda', 'batas waktu cek server diperpanjang (15 dtk)', `export const BATAS_CEK_TANDA_MS = 4000`, `export const BATAS_CEK_TANDA_MS = 15000`],
  ['tanda', 'cek gagal WIRING tetap boleh', `if (h === 'gagal' && PROSES_TANDA_WIRING.includes(proses)) return { boleh: false, alasan: 'koneksi' }`, ``],
  ['tanda', 'cek gagal BUSBAR ditolak', `if (h === 'gagal' && PROSES_TANDA_WIRING.includes(proses))`, `if (h === 'gagal')`],
  ['tanda', 'tanpa periksa peta lokal', `if (kodeDikecualikan(panelId, proses, kode, o.peta ?? petaDikecualikanGlobal())) return { boleh: false, alasan: 'bertanda' }`, ``],
  ['tanda', 'tanpa cache 3 dtk', `if (!ada || now - ada.t >= 3000) {`, `if (true) {`],
  ['tanda', 'pesan tanpa batas', `if (now - (terakhirPesan.get(k) ?? -Infinity) < 5000) return false`, ``],
  ['tanda', 'proses lain ikut query', `if (!PROSES_TANDA_OPERATOR.includes(proses)) return { boleh: true }`, ``],
  ['tanda', 'server bertanda diabaikan', `if (h === 'bertanda') return { boleh: false, alasan: 'bertanda' }`, ``],
  ['kode', "'*' tidak menandai kode", `return !!s && (s.has(kode) || s.has(KODE_SELURUH_PROSES))`, `return !!s && s.has(kode)`],
  ['muat', 'muat pertama gagal tidak mengosongkan', `(kartu tampil seperti biasa):', err)
      if (boleh()) setPetaDikecualikanGlobal(new Map())`, `(kartu tampil seperti biasa):', err)
      if (boleh()) setPetaDikecualikanGlobal(new Map([['0|X', new Set(['X'])]]))`],
  ['muat', 'muat ulang gagal menghapus data', `console.error('[Komponen dikecualikan] gagal memuat ulang - data terakhir yang berhasil tetap dipakai:', err)`, `setPetaDikecualikanGlobal(new Map())`],
  ['muat', 'tanpa penjaga urutan', `{ bolehPasang: () => ke === URUTAN_MUAT }`, `{ bolehPasang: () => true }`],
  ['muat', 'tanpa halaman berikutnya', `if (!data || data.length < HALAMAN) break`, `break`],
  ['muat', 'tanpa pecah 1000 panel', `const ids = unik.slice(i, i + MAKS_PANEL_PER_PANGGILAN)`, `const ids = unik; i = unik.length`],
  ['view', 'startTimer tanpa penjaga', `try{putusan=await periksaMulaiTanda(supabase,panelId,kode,proses);}`, `try{putusan={boleh:true};}`],
  ['view', 'aksi massal tanpa kecualikan bertanda', `!rowNotYetTanpaTimer(r)&&!r.bertanda)`, `!rowNotYetTanpaTimer(r))`],
  ['view', 'chip tanpa pengurangan bertanda (total)', `bukanSisaSelesai(panel,k)&&bukanBertandaChip(t,k)).length;
          },0);
          const doneKomp`, `bukanSisaSelesai(panel,k)).length;
          },0);
          const doneKomp`],
  ['view', 'chip memakai aturan kartu (BUSBAR tanpa syarat qty)', `return a+(t.komponen||[]).filter((k:string)=>(panel?.checklist?.[k]?.qty||0)>0&&bukanSisaSelesai(panel,k)&&bukanBertandaChip(t,k)).length;`, `return a+(t.komponen||[]).filter((k:string)=>(pr==="BUSBAR"||(panel?.checklist?.[k]?.qty||0)>0)&&bukanSisaSelesai(panel,k)&&bukanBertandaChip(t,k)).length;`],
  ['view', 'LOOP ASLI: bertanda tanpa timer tidak dibuang', `if(bertanda&&!adaTimerBerjalanKode(timerHariIni,panelId,kode,proses))return;`, ``],
  ['view', 'startTimer: loading tidak dilepas', `finally{setTimerLoading(prev=>prev===kunciCek?null:prev);}`, `finally{}`],
  ['view', 'startTimer: tanpa muat ulang saat ditolak', `if(putusan.alasan==="bertanda")muatTanda(panelIdsRenhar(renharRef.current));`, ``],
  ['view', 'Selesai bertanda tanpa catch', `alertGagalSimpan(err,\`Selesai-in timer \${proses} \${kode} panel \${panelId} (tidak diperlukan)\``, `console.log(err,\`x\``],
  ['muat', 'daftar panel kosong dihitung pernah berhasil', `    if (boleh()) setPetaDikecualikanGlobal(new Map())
    return true
  }`, `    if (boleh()) setPetaDikecualikanGlobal(new Map())
    PERNAH_BERHASIL = true
    return true
  }`],
  ['view', 'muatTanda tanpa flag', `const muatTanda=(panelIds:(number|string)[])=>{\n    if(!FITUR_TIDAK_DIPERLUKAN)return;`, `const muatTanda=(panelIds:(number|string)[])=>{`],
  ['view', 'loop kartu flag selalu nyala', `adaItem:!!item,fitur:FITUR_TIDAK_DIPERLUKAN})`, `adaItem:!!item,fitur:true})`],
  ['view', 'kartu bertanda desktop memakai baris biasa', `if(r.bertanda)return(<tr key=`, `if(false)return(<tr key=`],
]

// galat yang SENGAJA dipicu klien tiruan (jaringan putus) tidak dicetak; dihitung lewat pemeriksaan.
const galatAsli = console.error; let nGalat = 0; console.error = () => { nGalat++ }
const dasar = await jalankanUji(ASLI, true)
console.log(`\nuji-tanda-operator: ${dasar.lulus} lulus, ${dasar.gagal} gagal`)
if (dasar.gagal) process.exitCode = 1
if (process.argv.includes('--mutasi')) {
  let lolos = 0
  for (const [berkas, nama, dari, ke] of MUTASI) {
    const s = { ...ASLI }
    if (s[berkas].split(dari).length !== 2) { console.log('MUTASI TIDAK TERPASANG (teks tidak ditemukan tepat 1x):', nama); lolos++; continue }
    s[berkas] = s[berkas].replace(dari, () => ke)
    const h = await jalankanUji(s, false)
    console.log((h.gagal > 0 ? 'TERTANGKAP ' : 'LOLOS      ') + nama + ` (${h.gagal} gagal)`)
    if (h.gagal === 0) lolos++
  }
  console.log(`\nmutasi: ${MUTASI.length - lolos}/${MUTASI.length} tertangkap`)
  if (lolos) process.exitCode = 1
}
console.error = galatAsli
