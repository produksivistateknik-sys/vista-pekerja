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

// (T4) 7 proses mekanik yang kini juga dihormati operator (per kode; '*' diabaikan)
const MEK = ['POTONG', 'BENDING', 'STEL', 'FINISHING', 'RENDAM', 'PAINTING', 'RAKIT']
const PROSES_UJI = ['WIRING CONTROL', 'WIRING POWER', 'BUSBAR', ...MEK]
const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = (p) => path.join(AKAR, 'src', p)
const baca = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
const ASLI = {
  tanda: baca(SRC('lib/tandaOperator.ts')),
  kode: baca(SRC('lib/kodeDikecualikan.ts')),
  muat: baca(SRC('lib/muatKodeDikecualikan.ts')),
  view: baca(SRC('components/OperatorView.tsx')),
  kartu: baca(SRC('components/KartuTidakDiperlukan.tsx')),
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
        if (id === 'masuk-uji') return `export * from ${JSON.stringify(SRC('lib/tandaOperator.ts'))}; export * as K from ${JSON.stringify(SRC('lib/kodeDikecualikan.ts'))}; export * as M from ${JSON.stringify(SRC('lib/muatKodeDikecualikan.ts'))}; export { selesaiSebelumTanggal, getLatestProgress, getProgressOnDate, sudahDisimpan100Pada, getFlatOperatorIds, getRelevantProsesForKode, getBestProgressMap, computeProsesStatus, alasanNotYet, getFirstCompletionDate, petaStatusDenganTanda, relevanStatusDenganTanda } from ${JSON.stringify(SRC('lib/panelHelpers.tsx'))};`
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
      for (const p of MEK) if (r() < 0.25) pbd[p] = { [r() < 0.5 ? '2026-12-28' : TGL]: r() < 0.5 ? 100 : 40 } // (T4)
      checklist[k] = { qty: qtys[Math.floor(r() * qtys.length)], progress: { 'WIRING CONTROL': r() < 0.3 ? 100 : 0, BUSBAR: r() < 0.3 ? 100 : 10 }, progressByDate: pbd, qtyProses: {}, qtyProsesByDate: {}, progressHistory: [] }
    }
    panelsMap[i] = { id: i, nama: 'P' + i, tipe: r() < 0.1 ? 'TANPA_CFG' : 'FS', checklist }
    for (const proses of PROSES_UJI) {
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
// Tanda acak (per kode & '*') utk BUSBAR / WIRING / (T4) 7 proses mekanik per kode; '*' mekanik & PASANG KOMPONEN WAJIB diabaikan.
function tandaSintetis(benih, nPanel = 60) {
  const r = acak(benih * 7 + 3)
  const rows = []
  for (let i = 1; i <= nPanel; i++) {
    for (const proses of [...PROSES_UJI, 'PASANG KOMPONEN']) {
      if (r() < 0.08) rows.push({ panel_id: i, kode_komponen: '*', proses, status: 'tidak_diperlukan' })
      for (const k of ['FS.4', 'FS.5', 'FS.13', 'WM.2', 'F3B.2', 'LINE', 'GROUND']) if (r() < 0.15) rows.push({ panel_id: i, kode_komponen: k, proses, status: 'tidak_dipakai' })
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
// (B1.2 K-4) potongan ASLI saringan daftar kartu HP (adaTimerJalanKartu + cardListRows)
function potongDaftarKartu(teks) {
  const a = teks.indexOf('const adaTimerJalanKartu='), b = teks.indexOf('const komponenGroups', a)
  if (a < 0 || b < 0) return null
  const js = ts.transpileModule(teks.slice(a, b), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText
  return new Function('scope', 'with(scope){' + js + '\nreturn cardListRows;}')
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
    // (T2) status pipeline lewat peta status bertanda (uji sendiri: scripts/uji-tanda-urutan-t2.mjs)
    petaStatusDenganTanda: A.petaStatusDenganTanda, relevanStatusDenganTanda: A.relevanStatusDenganTanda, petaDikecualikanGlobal: A.K.petaDikecualikanGlobal,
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
    cek('F2 (T4) proses tanda = BUSBAR + WIRING + 7 proses mekanik (tanpa PASANG KOMPONEN)', JSON.stringify([...A.PROSES_TANDA_OPERATOR]) === JSON.stringify(['BUSBAR', 'WIRING CONTROL', 'WIRING POWER', ...MEK]) && !A.PROSES_TANDA_OPERATOR.includes('PASANG KOMPONEN'))
    cek('F3 (T4) PROSES_TANDA_OPERATOR dibentuk dari konstanta kodeDikecualikan (tidak disalin)', sumber.tanda.includes('PROSES_TANDA_OPERATOR: readonly string[] = [...PROSES_BOLEH_SEMUA, ...PROSES_MEKANIK_TANDA]') && JSON.stringify([...K.PROSES_MEKANIK_TANDA]) === JSON.stringify(MEK))
    {
      // (T4) daftar proses mekanik vista-pekerja SAMA dgn vista-teknik (dibaca dari berkas keduanya)
      const fTeknik = path.resolve(AKAR, '..', 'vista-teknik', 'src', 'lib', 'kodeDikecualikan.ts')
      const ambil = (t) => { const m = /export const PROSES_MEKANIK_TANDA: readonly string\[\] = (\[[^\]]*\])/.exec(t || ''); return m ? JSON.stringify(JSON.parse(m[1].replace(/'/g, '"'))) : null }
      const dTeknik = fs.existsSync(fTeknik) ? ambil(baca(fTeknik)) : null, dPekerja = ambil(sumber.kode)
      cek('F4 (T4) PROSES_MEKANIK_TANDA vista-pekerja = vista-teknik', !!dTeknik && dTeknik === dPekerja && dPekerja === JSON.stringify(MEK), `teknik ${dTeknik} pekerja ${dPekerja}`)
    }

    // S. saringan baris
    const peta = K.bangunPetaDikecualikan([
      { panel_id: 1, kode_komponen: 'FS.4', proses: 'WIRING CONTROL' },
      { panel_id: 2, kode_komponen: '*', proses: 'WIRING POWER' },
      { panel_id: 3, kode_komponen: 'LINE', proses: 'BUSBAR' },
      { panel_id: 4, kode_komponen: '*', proses: 'BUSBAR' },
      { panel_id: 5, kode_komponen: '*', proses: 'POTONG' }, // '*' proses lain diabaikan
      { panel_id: 5, kode_komponen: 'FS.4', proses: 'POTONG' }, // (T4) per kode mekanik: DISARING
      { panel_id: 5, kode_komponen: 'FS.4', proses: 'PASANG KOMPONEN' }, // PASANG KOMPONEN: tidak disaring
      ...MEK.slice(1).map((p) => ({ panel_id: 6, kode_komponen: 'FS.5', proses: p })),
    ])
    const pnl = (id) => ({ id, tipe: 'FS', checklist: { 'FS.4': { qty: 2 }, 'FS.5': { qty: 1 }, LINE: {}, NETRAL: {} } })
    const kb = (id, kode, proses, fitur = true) => A.keadaanBarisTugas({ panel: pnl(id), panelId: id, kode, proses, viewDate: TGL, adaItem: true, fitur, peta })
    cek('S1 WIRING per kode bertanda', kb(1, 'FS.4', 'WIRING CONTROL') === 'bertanda')
    cek('S2 WIRING kode lain tetap tampil', kb(1, 'FS.5', 'WIRING CONTROL') === 'tampil')
    cek('S3 WIRING proses lain (POWER) tidak terpengaruh tanda CONTROL', kb(1, 'FS.4', 'WIRING POWER') === 'tampil')
    cek("S4 WIRING '*' menandai semua kode", kb(2, 'FS.4', 'WIRING POWER') === 'bertanda' && kb(2, 'FS.5', 'WIRING POWER') === 'bertanda')
    cek('S5 BUSBAR per kode bertanda, kode lain tampil', kb(3, 'LINE', 'BUSBAR') === 'bertanda' && kb(3, 'NETRAL', 'BUSBAR') === 'tampil')
    cek("S6 BUSBAR '*' menandai semua kode", kb(4, 'LINE', 'BUSBAR') === 'bertanda' && kb(4, 'NETRAL', 'BUSBAR') === 'bertanda')
    cek("S7 (T4) POTONG per kode bertanda; '*' POTONG diabaikan (kode lain tampil)", kb(5, 'FS.4', 'POTONG') === 'bertanda' && kb(5, 'FS.5', 'POTONG') === 'tampil')
    cek('S7b (T4) BENDING..RAKIT per kode bertanda; kode lain & panel lain tampil', MEK.slice(1).every((p) => kb(6, 'FS.5', p) === 'bertanda' && kb(6, 'FS.4', p) === 'tampil' && kb(5, 'FS.5', p) === 'tampil'))
    cek('S7c (T4) PASANG KOMPONEN tidak disaring; flag mati: mekanik bertanda tetap tampil', kb(5, 'FS.4', 'PASANG KOMPONEN') === 'tampil' && kb(5, 'FS.4', 'POTONG', false) === 'tampil' && MEK.slice(1).every((p) => kb(6, 'FS.5', p, false) === 'tampil'))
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
        for (const proses of PROSES_UJI) {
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
    {
      // (T4) 7 proses mekanik (termasuk POTONG yang timernya di toolbar): bertanda + timer berjalan -> kartu bertanda (hentikan);
      // tanpa timer -> hilang. Kode lain tetap kartu biasa.
      const petaM = K.bangunPetaDikecualikan(MEK.map((p) => ({ panel_id: 1, kode_komponen: 'FS.4', proses: p })))
      const ok = MEK.every((p) => {
        const dM = { ...dT, tasks: [{ panel_id: 1, proses: p, komponen: ['FS.4', 'FS.5'] }] }
        const tanpa = bangunKartu(A, dM, p, { fitur: true, peta: petaM })
        const jalan = bangunKartu(A, dM, p, { fitur: true, peta: petaM, timers: [{ panel_id: 1, kode_komponen: 'FS.4', proses: p, selesai: null }] })
        const mati = bangunKartu(A, dM, p, { fitur: false, peta: petaM })
        return tanpa.length === 1 && tanpa[0].kode === 'FS.5' && jalan.length === 2 && jalan.find((k) => k.kode === 'FS.4')?.bertanda === true && !jalan.find((k) => k.kode === 'FS.5').bertanda && mati.length === 2 && mati.every((k) => !k.bertanda)
      })
      cek('T6 (T4) 7 proses mekanik: bertanda tanpa timer hilang, ber-timer -> kartu hentikan; flag mati = biasa', ok)
    }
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
    // (B1.2 M-1) peta mengingat daftar panel muat terakhir yang BERHASIL
    M._resetPemuatTanda(); K.setPetaDikecualikanGlobal(new Map())
    const dbM = klienTiruan(barisDb)
    const m1 = await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    const m2 = await M.muatKodeDikecualikanTerurut(dbM, [])
    dbM.gagalView = 1; const m3 = await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    cek('L8 berhasil -> daftar kosong -> gagal: TIDAK diam-diam (pesan) & peta kosong', m1.ok && !m1.perluPesan && m2.ok && !m2.perluPesan && !m3.ok && m3.perluPesan && K.petaDikecualikanGlobal().size === 0)
    await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    dbM.gagalView = 1; const m4 = await M.muatKodeDikecualikanTerurut(dbM, [1, 9, 5])
    cek('L9 gagal utk daftar panel BEDA -> spt muat pertama gagal (pesan, peta lama tidak dipakai)', !m4.ok && m4.perluPesan && K.petaDikecualikanGlobal().size === 0)
    dbM.gagalView = 1; const m5 = await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    cek('L9b sesudah itu gagal utk daftar semula -> tetap pesan (peta sudah dikosongkan, tidak sah)', !m5.ok && m5.perluPesan)
    await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    dbM.gagalView = 1; const m6 = await M.muatKodeDikecualikanTerurut(dbM, [9, 1, 9])
    cek('L10 gagal utk daftar SAMA (urutan/duplikat beda) -> tanpa pesan, data terakhir tetap', !m6.ok && !m6.perluPesan && K.kodeDikecualikan(1, 'WIRING CONTROL', 'FS.4'))
    const g0 = nGalat
    dbM.gagalView = 2; await M.muatKodeDikecualikanTerurut(dbM, [1, 9]); await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    const gRangkaian = nGalat - g0 // m6 sudah membuka rangkaian -> 0 catatan baru
    await M.muatKodeDikecualikanTerurut(dbM, [1, 9]) // berhasil -> rangkaian selesai
    const g1 = nGalat; dbM.gagalView = 2; await M.muatKodeDikecualikanTerurut(dbM, [1, 9]); await M.muatKodeDikecualikanTerurut(dbM, [1, 9])
    cek('L11 galat dicatat SATU kali per rangkaian gagal', gRangkaian === 0 && nGalat - g1 === 1, `rangkaian ${gRangkaian}, baru ${nGalat - g1}`)
    const m7 = await M.muatKodeDikecualikanTerurut(dbM, [1, 9, 5])
    cek('L12 berhasil sesudah gagal -> pesan hilang', m7.ok && !m7.perluPesan && M.petaSahUntuk([5, 1, 9]))
    // muat basi yang gagal belakangan tidak membuka rangkaian -> kegagalan nyata berikutnya tetap dicatat
    const dbS = klienTiruan(barisDb); let lepasS; dbS.tunda = () => new Promise((r) => { lepasS = r }); dbS.gagalView = 1
    const pBasi = M.muatKodeDikecualikanTerurut(dbS, [1, 9]); await tunggu()
    await M.muatKodeDikecualikanTerurut(klienTiruan(barisDb), [1, 9])
    lepasS(); await pBasi
    const g2 = nGalat; const dbS2 = klienTiruan(barisDb); dbS2.gagalView = 1; await M.muatKodeDikecualikanTerurut(dbS2, [1, 9])
    cek('L13 muat basi yang gagal tidak membuka rangkaian (galat nyata berikutnya tetap dicatat)', nGalat - g2 === 1, `baru ${nGalat - g2}`)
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
    let nRpc = dbP.panggilRpc.length
    const p5b = await A.periksaMulaiTanda(dbP, 5, 'Box Control', 'PASANG KOMPONEN', { peta: kosong, sekarang })
    const p5c = await A.periksaMulaiTanda(dbP, 5, 'FS.4', 'QC TEST', { peta: kosong, sekarang })
    cek('P5 proses lain (PASANG KOMPONEN tahap WIRING, QC TEST) -> boleh tanpa query', p5b.boleh && p5c.boleh && dbP.panggilRpc.length === nRpc)
    // (T4) 7 proses mekanik: cek server (1 RPC per panel+kode+proses); per kode bertanda -> tolak; '*' mekanik diabaikan -> boleh
    dbP.baris.push(...MEK.map((p) => ({ panel_id: 12, kode_komponen: 'FS.4', proses: p })), ...MEK.map((p) => ({ panel_id: 13, kode_komponen: '*', proses: p })))
    const hasilMek = []
    for (const p of MEK) {
      const n0 = dbP.panggilRpc.length
      const a = await A.periksaMulaiTanda(dbP, 12, 'FS.4', p, { peta: kosong, sekarang })
      const b = await A.periksaMulaiTanda(dbP, 12, 'FS.5', p, { peta: kosong, sekarang })
      const c = await A.periksaMulaiTanda(dbP, 13, 'FS.4', p, { peta: kosong, sekarang })
      const rpc = dbP.panggilRpc.slice(n0)
      hasilMek.push(!a.boleh && a.alasan === 'bertanda' && b.boleh && c.boleh && rpc.length === 3 && rpc.every((x) => x.nama === 'komponen_dikecualikan_aktif' && x.args.p_proses === p))
    }
    cek('P5m (T4) 7 proses mekanik: server bertanda per kode -> ditolak; kode lain & \'*\' -> boleh; 1 RPC per Mulai', hasilMek.every(Boolean), JSON.stringify(hasilMek))
    nRpc = dbP.panggilRpc.length
    const petaHp = K.bangunPetaDikecualikan([{ panel_id: 7, kode_komponen: 'FS.4', proses: 'WIRING CONTROL' }, ...MEK.map((p) => ({ panel_id: 7, kode_komponen: 'FS.9', proses: p }))])
    const p6 = await A.periksaMulaiTanda(dbP, 7, 'FS.4', 'WIRING CONTROL', { peta: petaHp, sekarang })
    const p6m = await Promise.all(MEK.map((p) => A.periksaMulaiTanda(dbP, 7, 'FS.9', p, { peta: petaHp, sekarang })))
    cek('P6 peta HP sudah bertanda (WIRING & 7 mekanik) -> ditolak tanpa query', !p6.boleh && p6m.every((x) => !x.boleh && x.alasan === 'bertanda') && dbP.panggilRpc.length === nRpc)
    A._resetCacheTanda(); dbP.gagalRpc = 1
    const p7 = await A.periksaMulaiTanda(dbP, 8, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P7 cek gagal pada WIRING -> ditolak (koneksi)', !p7.boleh && p7.alasan === 'koneksi')
    const p7b = await A.periksaMulaiTanda(dbP, 8, 'FS.4', 'WIRING CONTROL', { peta: kosong, sekarang })
    cek('P8 hasil gagal tidak disimpan: tekan lagi = periksa ulang -> boleh', p7b.boleh)
    dbP.gagalRpc = 1
    const p9 = await A.periksaMulaiTanda(dbP, 8, 'NETRAL', 'BUSBAR', { peta: kosong, sekarang })
    cek('P9 cek gagal pada BUSBAR -> timer tetap boleh', p9.boleh)
    // (T4) kebijakan gagal mekanik = TETAP BOLEH (spt BUSBAR); hasil gagal tidak disimpan (tekan lagi = periksa ulang)
    const gagalMek = []
    for (const p of MEK) { A._resetCacheTanda(); dbP.gagalRpc = 1; const n0 = dbP.panggilRpc.length; const a = await A.periksaMulaiTanda(dbP, 12, 'FS.4', p, { peta: kosong, sekarang }); const b = await A.periksaMulaiTanda(dbP, 12, 'FS.4', p, { peta: kosong, sekarang }); gagalMek.push(a.boleh && !b.boleh && b.alasan === 'bertanda' && dbP.panggilRpc.length - n0 === 2) }
    cek('P9m (T4) cek gagal pada 7 proses mekanik -> boleh; tekan lagi -> periksa ulang (bertanda -> tolak)', gagalMek.every(Boolean), JSON.stringify(gagalMek))
    dbP.gagalRpc = 0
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
    const tm = await Promise.all(MEK.map((p) => A.periksaMulaiTanda(dbGantung, 11, 'FS.4', p, { peta: kosong, sekarang, batasMs: 30 })))
    cek('P14m (T4) cek server menggantung pada 7 proses mekanik -> batas waktu -> boleh', tm.every((x) => x.boleh))
    cek('P15 batas waktu bawaan 4 dtk', A.BATAS_CEK_TANDA_MS === 4000)
    cek('P13 teks pesan jelas', /TIDAK DIPERLUKAN/.test(psn[0]) && /koneksi/.test(psn[2]))
  } catch (e) { gagal++; if (cetak) console.log('GAGAL (pengecualian)', e.stack) }

  // D. (B1.2 K-4) saringan daftar kartu ASLI: bertanda ber-timer SELALU dipertahankan; tanpa bertanda = main
  {
    const dkB = potongDaftarKartu(sumber.view), dkM = vMainTeks ? potongDaftarKartu(vMainTeks) : null
    cek('D0 potongan saringan daftar kartu ditemukan (branch & main)', !!dkB && !!dkM)
    if (dkB && dkM) {
      const isDone = (x) => x.pct === 100
      let bedaTanpaTanda = 0, hilangBertanda = 0, nKasus = 0
      for (const proses of PROSES_UJI) {
        for (let i = 0; i < 64; i++) {
          const pct = [0, 50, 100, 100][i % 4], simpan = !!(i & 4), timer = !!(i & 8), tahap = (i & 16) ? 'FABRIKASI' : null, bertanda = !!(i & 32)
          const baris = { panelId: 7, kode: 'K' + i, pct, sudahDisimpan100: simpan, ...(bertanda ? { bertanda: true } : {}) }
          const timers = timer ? [{ selesai: null, panel_id: 7, kode_komponen: 'K' + i, proses, tahap }] : []
          const sc = { proses, timerHariIni: timers, visibleRows: [baris], isDone }
          const hB = dkB(sc).length, hM = dkM(sc).length
          nKasus++
          if (!bertanda && hB !== hM) bedaTanpaTanda++
          if (bertanda && hB !== 1) hilangBertanda++
        }
      }
      cek(`D1 tanpa tanda: saringan daftar kartu = main (${nKasus} kasus)`, bedaTanpaTanda === 0, `beda ${bedaTanpaTanda}`)
      cek('D2 bertanda SELALU dipertahankan (BUSBAR per tahap, WIRING, T4: 7 proses mekanik termasuk POTONG)', hilangBertanda === 0, `hilang ${hilangBertanda}`)
    }
  }

  // E. (T4) potongan ASLI popup pilih komponen (tampilDiPopup) & target aksi massal (bulkTargetRows, toolbar POTONG/RENDAM/PAINTING)
  {
    const potong = (teks, awal, kembali) => {
      const a = teks.indexOf(awal); if (a < 0) return null
      const b = teks.indexOf(';\n', a); if (b < 0) return null
      const js = ts.transpileModule(teks.slice(a, b + 1), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText
      return new Function('scope', 'with(scope){' + js + '\nreturn ' + kembali + ';}')
    }
    const popB = potong(sumber.view, 'const tampilDiPopup=', 'tampilDiPopup'), popM = vMainTeks ? potong(vMainTeks, 'const tampilDiPopup=', 'tampilDiPopup') : null
    const bulkB = potong(sumber.view, 'const bulkTargetRows=', 'bulkTargetRows'), bulkM = vMainTeks ? potong(vMainTeks, 'const bulkTargetRows=', 'bulkTargetRows') : null
    cek('E0 potongan popup & aksi massal ditemukan (branch & main)', !!popB && !!popM && !!bulkB && !!bulkM)
    if (popB && popM && bulkB && bulkM) {
      let bedaPop = 0, bertandaPop = 0, bedaBulk = 0, bertandaBulk = 0, n = 0
      for (const proses of PROSES_UJI) for (const statusFilter of ['ALL', 'TO DO', 'NOT YET']) for (let i = 0; i < 32; i++) {
        const r = { panelId: 3, kode: 'K' + i, pipelineStatus: ['TO DO', 'NOT YET', 'DONE', 'IN PROGRESS'][i % 4], terkunci: !!(i & 4), ...((i & 8) ? { bertanda: true } : {}) }
        const sc = { statusFilter, proses, selectedKomponen: { [`${proses}_3`]: (i & 16) ? [r.kode] : [] }, visibleRows: [r], rowNotYetTanpaTimer: (x) => x.terkunci }
        n++
        const pB = popB(sc)(r), pM = popM(sc)(r), bB = bulkB(sc).length, bM = bulkM(sc).length
        if (r.bertanda) { if (pB) bertandaPop++; if (bB) bertandaBulk++ } else { if (pB !== pM) bedaPop++; if (bB !== bM) bedaBulk++ }
      }
      cek(`E1 (T4) popup pilih komponen: tanpa tanda = main; kartu bertanda tidak bisa dipilih (${n} kasus)`, bedaPop === 0 && bertandaPop === 0, `beda ${bedaPop} bertanda ${bertandaPop}`)
      cek('E2 aksi massal (toolbar POTONG, Pilih Operator & Mulai RENDAM/PAINTING): tanpa tanda = main; bertanda tidak ikut', bedaBulk === 0 && bertandaBulk === 0, `beda ${bedaBulk} bertanda ${bertandaBulk}`)
    }
    // (T4, temuan ui-reviewer) toolbar POTONG & RENDAM/PAINTING saat SEMUA kartu terkumpul bertanda
    const sbB = potong(sumber.view, 'const semuaBertanda=', 'semuaBertanda')
    cek('E4 (T4) semuaBertanda: hanya bila semua kartu terlihat bertanda; tanpa tanda / kosong / campuran -> false', !!sbB
      && sbB({ proses: 'POTONG', selectedKomponen: { POTONG_1: ['a'] }, visibleRows: [{ panelId: 1, kode: 'a', bertanda: true }, { panelId: 1, kode: 'b', bertanda: true }] }) === true
      && sbB({ proses: 'POTONG', selectedKomponen: {}, visibleRows: [] }) === false
      && sbB({ proses: 'POTONG', selectedKomponen: { POTONG_1: ['a', 'x'] }, visibleRows: [{ panelId: 1, kode: 'a', bertanda: true }, { panelId: 1, kode: 'x' }] }) === false
      && sbB({ proses: 'POTONG', selectedKomponen: { POTONG_1: ['x'] }, visibleRows: [{ panelId: 1, kode: 'x' }] }) === false)
    cek('E4b (T4, M3) kartu bertanda ber-timer yang TIDAK dikumpulkan (belum pilih apa pun) -> bukan semuaBertanda', !!sbB
      && sbB({ proses: 'RENDAM', selectedKomponen: {}, visibleRows: [{ panelId: 1, kode: 'a', bertanda: true }] }) === false
      && sbB({ proses: 'RENDAM', selectedKomponen: { POTONG_1: ['a'] }, visibleRows: [{ panelId: 1, kode: 'a', bertanda: true }] }) === false)
    const vv = sumber.view
    cek('E5 (T4) POTONG: Mulai & Simpan nonaktif + keterangan saat semua bertanda; gaya tanpa tanda sama dgn main',
      vv.includes('<button disabled={mulaiPotongNonaktif} onClick={()=>adaTimerJalanPotong?bulkStopDesktop(') && vv.includes('const mulaiPotongNonaktif=semuaBertanda&&!adaTimerJalanPotong;')
      && vv.includes('<button disabled={semuaBertanda} onClick={()=>simpanSectionPaintingRendam(proses,bulkTargetRows)}') && vv.includes('{semuaBertanda&&<div style={{flexBasis:"100%",')
      && vv.includes('style={{display:"flex",gap:8,...(semuaBertanda?{flexWrap:"wrap" as const}:{})}}>'))
    cek('E6 (T4) RENDAM/PAINTING: pesan "Not Yet" tidak muncul bila semua bertanda; diganti pesan tanda admin',
      vv.includes('{bulkTargetRows.length===0&&visibleRows.length>0&&!semuaBertanda&&(') && (vv.match(/\{PESAN_SEMUA_BERTANDA\}/g) || []).length === 2
      && vv.split('<button disabled={semuaBertanda} onClick={()=>simpanSectionPaintingRendam(proses,bulkTargetRows)}').length === 3)
    cek('E3 (T4) muat ulang tanda dari event timer: semua proses PROSES_TANDA_OPERATOR (bukan daftar sendiri)', sumber.view.includes('if(FITUR_TIDAK_DIPERLUKAN&&row?.panel_id&&PROSES_TANDA_OPERATOR.includes(row.proses)){') && !sumber.view.includes('["BUSBAR","WIRING CONTROL","WIRING POWER"].includes(row.proses)'))
  }

  // V. pemasangan di OperatorView (pemeriksaan sumber)
  // (B1.2 K-1/K-2) loading cek Mulai per kartu
  {
    const v2 = sumber.view, iSt = v2.indexOf('const startTimer=async('), iTg = v2.indexOf('const tanggal=hariKerjaWib();', iSt)
    const iAtur = v2.indexOf('aturCekMulai(kunciKartu,true);', iSt), iPer = v2.indexOf('try{putusan=await periksaMulaiTanda(', iSt)
    const iWir = v2.indexOf('hasilCek=await cekMulaiWiring(', iSt), iLepas = v2.indexOf('setTimerLoading(key);\n    lepasCekKartu();', iSt)
    cek('V16 loading cek per kartu dipasang sebelum cek tanda, dilepas SESUDAH cekMulaiWiring & setelah timerLoading lama terpasang', iAtur > iSt && iAtur < iPer && iPer < iTg && iWir > iTg && iLepas > iWir)
    cek('V17 semua jalan keluar cek melepas loading kartu (tolak/galat tanda, tolak/galat cekMulaiWiring)', v2.includes('try{putusan=await periksaMulaiTanda(supabase,panelId,kode,proses);}catch(err){lepasCekKartu();throw err;}') && v2.includes('if(!putusan.boleh){\n        lepasCekKartu();') && v2.includes('catch(err){lepasCekKartu();throw err;}') && v2.includes('if(hasilCek!=="boleh"){lepasCekKartu();'))
    cek('V18 loading per kartu hanya saat flag nyala', v2.includes('const lepasCekKartu=()=>{if(FITUR_TIDAK_DIPERLUKAN)aturCekMulai(kunciKartu,false);};') && /if\(FITUR_TIDAK_DIPERLUKAN\)\{\s*aturCekMulai\(kunciKartu,true\);/.test(v2))
    cek('V19 ketiga tombol Mulai membaca loading per kartu', v2.includes('timerKeysTahap.some((k:string)=>timerLoading===k||cekMulaiKartu.has(k))') && v2.includes('timerKeys.some((k:string)=>timerLoading===k||cekMulaiKartu.has(k))') && v2.includes('const loading=timerLoading===key||cekMulaiKartu.has(key);'))
    // (B1.2 K-3) hitungan tanpa kartu bertanda
    cek('V20 header x/y selesai tanpa bertanda', v2.includes('{visibleRows.filter((r)=>!r.bertanda&&isDone(r)).length}/{visibleRows.filter((r)=>!r.bertanda).length} selesai'))
    cek('V21 hitungan tab status tanpa bertanda', v2.includes('const cnt=s==="ALL"?rows.filter((r)=>!r.bertanda).length:rows.filter((r)=>!r.bertanda&&r.pipelineStatus===s).length;'))
    cek('V22 pesan "semua selesai" & kartu pemilih tanpa bertanda', v2.includes('const semuaSudahSelesai=visibleRows.some((r)=>!r.bertanda)&&cardListRows.length===0;') && v2.includes('.filter((r)=>!r.bertanda); // (B1.2 K-3) kartu jenis/panel pemilih'))
    cek('V23 hitungan grup (panel, komponen, Mulai Bareng/Pilih Operator) tanpa bertanda', v2.includes('const rowsKerjaGrup=group.rows.filter((r)=>!r.bertanda);') && !/\$\{group\.rows\.length\}|\{group\.rows\.length\}/.test(v2) && !/group\.rows\.(filter|map)\(\(r:\{panelId/.test(v2) && !v2.includes('Start(group.rows,') && !v2.includes('Start(proses,group.rows,'))
    cek('V26 grup tanpa baris kerja: tombol aksi massal disembunyikan, label timer perlu dihentikan', v2.includes('&&!operatorPerKartu&&rowsKerjaGrup.length>0&&(') && v2.includes('{nTimerBertandaGrup>0?'))
    cek('V24 (M-1) pesan belum termuat memakai perluPesan', v2.includes('setTandaBelumTermuat(perluPesan);'))
    cek('V25 sel desktop dibatasi calc(100vw - 48px); tombol Selesai memakai token WARNA.bahaya', v2.includes('maxWidth:"calc(100vw - 48px)"') && sumber.kartu.includes('background: sibuk ? "#94a3b8" : WARNA.bahaya'))
  }
  cek('V11 loop kartu membuang bertanda tanpa timer berjalan', sumber.view.includes('if(bertanda&&!adaTimerBerjalanKode(timerHariIni,panelId,kode,proses))return;'))
  cek('V12 startTimer: peta dimuat ulang saat ditolak karena tanda', sumber.view.includes('if(putusan.alasan==="bertanda")muatTanda(panelIdsRenhar(renharRef.current));'))
  cek('V13 Selesai kartu bertanda: galat ditangkap & dilaporkan', /\}catch\(err\)\{ \/\/ \(B1\.1 M2\)[\s\S]{0,400}alertGagalSimpan\(err,/.test(sumber.view))
  cek('V14 popup pilih komponen bersumber dari rows (bertanda tanpa timer sudah tersaring)', sumber.view.includes('const panelRows=rows.filter((r:any)=>r.panelId===komponenPopup.panelId&&tampilDiPopup(r));') && sumber.view.includes("rows.filter((r:any)=>(r.item?.nama||r.kode)===komponenPopupJenis.namaKomponen&&tampilDiPopup(r))"))
  cek('V15 kartu bertanda ber-timer tampil walau belum dikumpulkan; sel desktop menempel kiri', sumber.view.includes('rows.filter((r:any)=>r.bertanda||(selectedKomponen[') && sumber.view.includes('position:"sticky",left:0,width:"fit-content"'))
  const v = sumber.view
  const blokStart = v.slice(v.indexOf('const startTimer=async('), v.indexOf('const tanggal=hariKerjaWib();', v.indexOf('const startTimer=async(')))
  cek('V1 startTimer: penjaga tanda di balik flag, sebelum timer dibuat', /if\(FITUR_TIDAK_DIPERLUKAN\)\{[\s\S]{0,200}try\{putusan=await periksaMulaiTanda\(supabase,panelId,kode,proses\);[\s\S]{0,200}if\(!putusan\.boleh\)\{\s*lepasCekKartu\(\);\s*pesanTandaDitolak\(panelId,kode,proses,putusan\.alasan\);[\s\S]{0,150}return;/.test(blokStart))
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
      const beda = execSync('git diff --name-only main -- src/components/KomponenPasangView.tsx src/components/RiwayatKerjaView.tsx src/components/ArsipSeksiView.tsx src/components/PengingatWiring.tsx src/lib/pengingatWiring.ts src/lib/usePengingatWiring.ts src/components/ProsesAktifView.tsx', { cwd: AKAR, encoding: 'utf8' }).trim()
      bersih = beda === ''
    } catch { bersih = false }
    // (T2, 30 Des 2026) panelHelpers.tsx dikeluarkan dari V10: T2 sengaja mengubahnya (dijaga scripts/uji-tanda-urutan-t2.mjs)
    cek('V10 tidak tersentuh: PASANG KOMPONEN, Riwayat, Arsip, Pengingat, Proses Aktif', bersih)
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
  ['muat', 'muat pertama gagal tidak mengosongkan', `      if (boleh()) { setPetaDikecualikanGlobal(new Map()); KUNCI_BERHASIL = null }`, `      if (boleh()) { setPetaDikecualikanGlobal(new Map([['0|X', new Set(['X'])]])); KUNCI_BERHASIL = null }`],
  ['muat', 'muat ulang gagal menghapus data', `      if (catat) console.error('[Komponen dikecualikan] gagal memuat ulang - data terakhir yang berhasil (daftar panel sama) tetap dipakai:', err)`, `      setPetaDikecualikanGlobal(new Map())`],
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
  ['view', 'startTimer: loading kartu tidak dilepas sesudah cekMulaiWiring', `setTimerLoading(key);\n    lepasCekKartu();`, `setTimerLoading(key);`],
  ['view', 'startTimer: tanpa muat ulang saat ditolak', `if(putusan.alasan==="bertanda")muatTanda(panelIdsRenhar(renharRef.current));`, ``],
  ['view', 'Selesai bertanda tanpa catch', `alertGagalSimpan(err,\`Selesai-in timer \${proses} \${kode} panel \${panelId} (tidak diperlukan)\``, `console.log(err,\`x\``],
  ['muat', 'daftar panel kosong dihitung pernah berhasil', `KUNCI_BERHASIL = ''; DALAM_RANGKAIAN_GAGAL = false }`, `KUNCI_BERHASIL = '1'; DALAM_RANGKAIAN_GAGAL = false }`],
  ['view', 'muatTanda tanpa flag', `const muatTanda=(panelIds:(number|string)[])=>{\n    if(!FITUR_TIDAK_DIPERLUKAN)return;`, `const muatTanda=(panelIds:(number|string)[])=>{`],
  ['view', 'loop kartu flag selalu nyala', `adaItem:!!item,fitur:FITUR_TIDAK_DIPERLUKAN})`, `adaItem:!!item,fitur:true})`],
  ['view', 'kartu bertanda desktop memakai baris biasa', `if(r.bertanda)return(<tr key=`, `if(false)return(<tr key=`],
  // B1.2
  ['muat', 'M-1: gagal daftar beda tetap memakai peta lama', `if (KUNCI_BERHASIL === kunci) {`, `if (true) {`],
  ['muat', 'M-1: daftar kosong tidak diingat sbg daftar berhasil', `setPetaDikecualikanGlobal(new Map()); KUNCI_BERHASIL = ''; DALAM_RANGKAIAN_GAGAL = false }`, `setPetaDikecualikanGlobal(new Map()) }`],
  ['muat', 'M-1: perluPesan selalu false', `perluPesan: !ok && !petaSahUntuk(panelIds)`, `perluPesan: false`],
  ['muat', 'M-1: gagal daftar beda tidak membatalkan kunci', `if (boleh()) { setPetaDikecualikanGlobal(new Map()); KUNCI_BERHASIL = null }`, `if (boleh()) { setPetaDikecualikanGlobal(new Map()) }`],
  ['muat', 'M-1: galat dicatat setiap kali', `const catat = !DALAM_RANGKAIAN_GAGAL`, `const catat = true`],
  ['muat', 'M-1: berhasil tidak menutup rangkaian gagal', `    KUNCI_BERHASIL = kunci\n    DALAM_RANGKAIAN_GAGAL = false`, `    KUNCI_BERHASIL = kunci`],
  ['muat', 'M-1: kunci peka urutan/duplikat', `.sort((a, b) => a - b).join(',')`, `.join(',')`],
  ['view', 'M-1: pesan memakai aturan lama', `setTandaBelumTermuat(perluPesan);`, `setTandaBelumTermuat(false);`],
  ['view', 'K-4: bertanda tidak dipertahankan', `visibleRows.filter((r:any)=>r.bertanda||!(isDone(r)&&r.sudahDisimpan100)||adaTimerJalanKartu(r))`, `visibleRows.filter((r:any)=>!(isDone(r)&&r.sudahDisimpan100)||adaTimerJalanKartu(r))`],
  ['view', 'K-1: loading kartu tidak dipasang', `if(FITUR_TIDAK_DIPERLUKAN){\n      aturCekMulai(kunciKartu,true);`, `if(FITUR_TIDAK_DIPERLUKAN){`],
  ['view', 'K-1: tolak cekMulaiWiring tidak melepas loading', `if(hasilCek!=="boleh"){lepasCekKartu();`, `if(hasilCek!=="boleh"){`],
  ['view', 'K-2: tombol Mulai kartu tidak membaca loading per kartu', `const anyLoading=timerKeys.some((k:string)=>timerLoading===k||cekMulaiKartu.has(k));`, `const anyLoading=timerKeys.some((k:string)=>timerLoading===k);`],
  ['view', 'K-2: tombol tahap BUSBAR tidak membaca loading per kartu', `timerKeysTahap.some((k:string)=>timerLoading===k||cekMulaiKartu.has(k))`, `timerKeysTahap.some((k:string)=>timerLoading===k)`],
  ['view', 'K-2: loading per kartu tanpa flag', `const lepasCekKartu=()=>{if(FITUR_TIDAK_DIPERLUKAN)aturCekMulai(kunciKartu,false);};`, `const lepasCekKartu=()=>{aturCekMulai(kunciKartu,false);};`],
  ['view', 'K-3: header x/y menghitung bertanda', `{visibleRows.filter((r)=>!r.bertanda&&isDone(r)).length}/{visibleRows.filter((r)=>!r.bertanda).length} selesai`, `{visibleRows.filter((r:any)=>isDone(r)).length}/{visibleRows.length} selesai`],
  ['view', 'K-3: tab status menghitung bertanda', `const cnt=s==="ALL"?rows.filter((r)=>!r.bertanda).length:`, `const cnt=s==="ALL"?rows.length:`],
  ['view', 'K-3: semua selesai menghitung bertanda', `const semuaSudahSelesai=visibleRows.some((r)=>!r.bertanda)&&`, `const semuaSudahSelesai=visibleRows.length>0&&`],
  ['view', 'K-3: kartu pemilih memuat bertanda', `.filter((r)=>!r.bertanda); // (B1.2 K-3) kartu jenis/panel pemilih`, `; // (B1.2 K-3) kartu jenis/panel pemilih`],
  ['view', 'K-3: hitungan grup memuat bertanda', `const rowsKerjaGrup=group.rows.filter((r)=>!r.bertanda);`, `const rowsKerjaGrup=group.rows;`],
  ['view', 'K-3: modal Mulai Bareng menghitung bertanda', `bulkAssignTahap?rowsKerjaGrup.filter(`, `bulkAssignTahap?group.rows.filter(`],
  ['view', 'K-3: tombol aksi massal tampil di grup tanpa baris kerja', `&&!operatorPerKartu&&rowsKerjaGrup.length>0&&(`, `&&!operatorPerKartu&&(`],
  ['view', 'K-1: galat cek tanda tidak melepas loading', `catch(err){lepasCekKartu();throw err;} // jaga-jaga`, `catch(err){throw err;} // jaga-jaga`],
  ['muat', 'M-1: muat basi yang gagal membuka rangkaian', `if (boleh()) DALAM_RANGKAIAN_GAGAL = true`, `DALAM_RANGKAIAN_GAGAL = true`],
  ['view', 'UI: batas lebar sel desktop lama', `maxWidth:"calc(100vw - 48px)"`, `maxWidth:"100vw"`],
  // T4
  ['tanda', 'T4: proses mekanik tidak ikut operator', `[...PROSES_BOLEH_SEMUA, ...PROSES_MEKANIK_TANDA]`, `[...PROSES_BOLEH_SEMUA]`],
  ['tanda', 'T4: PASANG KOMPONEN ikut', `[...PROSES_BOLEH_SEMUA, ...PROSES_MEKANIK_TANDA]`, `[...PROSES_BOLEH_SEMUA, ...PROSES_MEKANIK_TANDA, 'PASANG KOMPONEN']`],
  ['tanda', 'T4: cek gagal mekanik ditolak (koneksi)', `if (h === 'gagal' && PROSES_TANDA_WIRING.includes(proses))`, `if (h === 'gagal' && proses !== 'BUSBAR')`],
  ['tanda', 'T4: daftar disalin ulang tanpa RAKIT', `[...PROSES_BOLEH_SEMUA, ...PROSES_MEKANIK_TANDA]`, `[...PROSES_BOLEH_SEMUA, 'POTONG', 'BENDING', 'STEL', 'FINISHING', 'RENDAM', 'PAINTING']`],
  ['kode', 'T4: daftar mekanik vista-pekerja beda dgn vista-teknik', `['POTONG', 'BENDING', 'STEL', 'FINISHING', 'RENDAM', 'PAINTING', 'RAKIT']`, `['POTONG', 'BENDING', 'STEL', 'FINISHING', 'RENDAM', 'PAINTING']`],
  ['view', 'T4: popup bisa memilih kartu bertanda', `const tampilDiPopup=(r:any)=>!r.bertanda&&(`, `const tampilDiPopup=(r:any)=>(`],
  ['view', 'T4: semuaBertanda = ada satu bertanda', `visibleRows.every((r)=>r.bertanda)`, `visibleRows.some((r)=>r.bertanda)`],
  ['view', 'T4 M3: semuaBertanda tanpa syarat dikumpulkan', '&&visibleRows.some((r)=>(selectedKomponen[`${proses}_${r.panelId}`]||[]).includes(r.kode));', ';'],
  ['view', 'T4 K4: Simpan RENDAM/PAINTING tidak dinonaktifkan', '<button disabled={semuaBertanda} onClick={()=>simpanSectionPaintingRendam(proses,bulkTargetRows)}\n          style={{minHeight:48,', '<button onClick={()=>simpanSectionPaintingRendam(proses,bulkTargetRows)}\n          style={{minHeight:48,'],
  ['view', 'T4: Mulai POTONG tidak dinonaktifkan', `<button disabled={mulaiPotongNonaktif} onClick=`, `<button onClick=`],
  ['view', 'T4: pesan Not Yet tetap saat semua bertanda', `visibleRows.length>0&&!semuaBertanda&&(`, `visibleRows.length>0&&(`],
  ['view', 'T4: muat ulang tanda hanya BUSBAR/WIRING', `PROSES_TANDA_OPERATOR.includes(row.proses)){`, `["BUSBAR","WIRING CONTROL","WIRING POWER"].includes(row.proses)){`],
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
