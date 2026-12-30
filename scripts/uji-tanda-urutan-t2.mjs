// UJI T2 (30 Des 2026) - cap/floor qty urutan & status pipeline operator menghormati proses mekanik bertanda admin.
// Tanpa jaringan, tanpa Supabase (lib/supabase diganti tiruan). Versi LAMA = git archive basis (default a74ccec = sebelum T2).
// Jalankan: node scripts/uji-tanda-urutan-t2.mjs [basis] [--mutasi]
//   (a) TANPA tanda: getUrutanCap/getUrutanFloor & computeProsesStatus/alasanNotYet lama vs baru IDENTIK (150 panel acak).
//   (b) kesetaraan dgn trigger panels_validate_urutan_progres versi 20261230010000 (disalin di simulasiTrigger di bawah):
//       pada keadaan acak yang konsisten (tanpa data lama terbalik), dgn/tanpa tanda, trigger MENERIMA nilai baru proses X
//       <=> nilai itu <= cap DAN >= floor.
//   (c) kasus: pendahulu bertanda, beberapa bertanda berurutan, proses sendiri bertanda, data lama terbalik, tanda BUSBAR/
//       WIRING/'*' mekanik tidak berpengaruh; petaStatusDenganTanda membuka NOT YET.
//   (d) OperatorView memakai petaStatusDenganTanda (status & alasan) dan prosesMekanikBertanda (cap & floor).
//   --mutasi: sumber panelHelpers.tsx dirusak DI MEMORI (berkas tidak disentuh) -> uji wajib gagal.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argumen = process.argv.slice(2)
const MUTASI = argumen.includes('--mutasi')
const basis = argumen.find((x) => !x.startsWith('--')) || 'a74ccec'
if (!/^\w[\w./-]*$/.test(basis)) { console.log('basis tidak sah (hanya huruf, angka, . / - _): ' + basis); process.exit(2) } // disisipkan ke perintah shell
const CACHE = path.join(AKAR, 'node_modules', '.cache', 'uji-tanda-urutan-t2')
const LAMA = path.join(CACHE, 'lama')
fs.rmSync(LAMA, { recursive: true, force: true }); fs.mkdirSync(LAMA, { recursive: true })
execSync(`git archive --format=tar ${basis} src | tar -x -C "${LAMA.replace(/\\/g, '/')}"`, { cwd: AKAR, shell: 'bash' })

let NOMOR = 0
async function muat(akar, gantiHelper) {
  const helper = path.normalize(path.join(akar, 'src/lib/panelHelpers.tsx'))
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
        if (id === 'masuk-uji') return `export * from ${JSON.stringify(helper)}; export * as KD from ${JSON.stringify(path.join(akar, 'src/lib/kodeDikecualikan.ts'))};`
        if (id === 'supabase-tiruan') return 'export const supabase = {}; export const supabaseUrl = ""; export const supabaseAnonKey = "";'
        if (gantiHelper && path.normalize(id) === helper) return gantiHelper
        return null
      },
    }],
  })
  const { output } = await b.generate({ format: 'esm' })
  const f = path.join(os.tmpdir(), `uji-tanda-urutan-t2-${process.pid}-${NOMOR++}.mjs`)
  fs.writeFileSync(f, output[0].code)
  try { return await import(pathToFileURL(f).href) } finally { try { fs.unlinkSync(f) } catch { /* biarkan */ } }
}

const ATURAN = [
  ['POTONG', [], 'kunci'], ['BENDING', ['POTONG'], 'kunci'], ['STEL', ['BENDING', 'POTONG'], 'kunci'],
  ['FINISHING', ['STEL', 'BENDING', 'POTONG'], 'kunci'], ['RENDAM', ['FINISHING', 'STEL', 'BENDING', 'POTONG'], 'kunci'],
  ['PAINTING', ['RENDAM', 'FINISHING', 'STEL', 'BENDING', 'POTONG'], 'kunci'],
  ['RAKIT', ['PAINTING', 'RENDAM', 'FINISHING', 'STEL', 'BENDING', 'POTONG'], 'kunci'],
  ['PASANG KOMPONEN', ['RAKIT', 'PAINTING', 'RENDAM', 'FINISHING', 'STEL', 'BENDING', 'POTONG'], 'peringatan'],
  ['WIRING CONTROL', ['PAINTING', 'RENDAM', 'FINISHING', 'STEL', 'BENDING', 'POTONG'], 'peringatan'],
  ['WIRING POWER', ['PAINTING', 'RENDAM', 'FINISHING', 'STEL', 'BENDING', 'POTONG'], 'peringatan'],
].map(([proses, pendahulu, mode]) => ({ proses, pendahulu, mode }))
const dbTiruan = { from: () => { const q = { select: () => q, order: () => q, range: () => Promise.resolve({ data: ATURAN, error: null }) }; return q } }
const MEK = ['POTONG', 'BENDING', 'STEL', 'FINISHING', 'RENDAM', 'PAINTING', 'RAKIT']

// Salinan aturan trigger panels_validate_urutan_progres (vista-teknik supabase/migrations/20261230010000, bagian (2)) utk SATU
// komponen. true = diterima. relevan(p) = (tanpa mapping) atau ada baris bom_proses_relevan; tanda = proses mekanik bertanda.
function simulasiTrigger(lama, baru, relevan, adaMapping, tanda) {
  const angka = (v) => (/^-?[0-9]+(\.[0-9]+)?$/.test(String(v ?? '')) ? Number(v) : 0)
  if (JSON.stringify(lama) === JSON.stringify(baru)) return true
  for (const r of ATURAN) {
    if (r.mode !== 'kunci' || r.pendahulu.length === 0) continue
    if (tanda.has(r.proses)) continue
    if (adaMapping && !relevan(r.proses)) continue
    const awal = r.pendahulu.find((p) => (!adaMapping || relevan(p)) && !tanda.has(p))
    if (!awal) continue
    const bc = angka(baru[r.proses]), bp = angka(baru[awal])
    if (bc <= bp) continue
    const lc = angka(lama[r.proses]), lp = angka(lama[awal])
    if (bc === lc && bp === lp) continue
    if (lc > lp && (bc - bp) <= (lc - lp)) continue
    return false
  }
  return true
}

async function jalankan(B, L, diam) {
  let gagal = 0, lulus = 0
  const cek = (syarat, pesan) => { if (syarat) lulus++; else { gagal++; if (!diam && gagal <= 30) console.log('  GAGAL:', pesan) } }
  const j = (x) => JSON.stringify(x)
  await B.muatAturanUrutan(dbTiruan); if (L) await L.muatAturanUrutan(dbTiruan)
  let s = 5; const acak = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
  const SEMUA = [...MEK, 'PASANG KOMPONEN', 'WIRING CONTROL', 'WIRING POWER', 'BUSBAR', 'QC TEST']
  const kosong = B.KD.bangunPetaDikecualikan([])
  const relevanSet = new Set(), hasMappingSet = new Set(), data = []
  for (let pid = 1; pid <= 150; pid++) for (let k = 1; k <= 6; k++) {
    const kode = 'K' + k, tipe = 'T' + (pid % 4)
    const mapping = acak() < 0.8
    if (mapping) { hasMappingSet.add(`${kode}|${tipe}`); for (const p of SEMUA) if (acak() < 0.75) relevanSet.add(`${kode}|${tipe}|${p}`) }
    const progress = Object.fromEntries(SEMUA.map((p) => [p, acak() < 0.3 ? 0 : acak() < 0.3 ? 100 : Math.floor(acak() * 11) * 10]))
    data.push({ pid, kode, tipe, progress, mapping })
  }
  const relevan = (d) => (p) => relevanSet.has(`${d.kode}|${d.tipe}|${p}`)
  // (a) tanpa tanda: identik lama
  if (L) {
    let beda = 0, n = 0
    for (const d of data) for (const p of SEMUA) {
      n++
      const set0 = B.prosesMekanikBertanda(d.pid, d.kode, kosong)
      if (j(L.getUrutanCap(d.kode, d.tipe, p, d.progress, relevanSet, hasMappingSet)) !== j(B.getUrutanCap(d.kode, d.tipe, p, d.progress, relevanSet, hasMappingSet, set0))) beda++
      if (j(L.getUrutanCap(d.kode, d.tipe, p, d.progress, relevanSet, hasMappingSet)) !== j(B.getUrutanCap(d.kode, d.tipe, p, d.progress, relevanSet, hasMappingSet))) beda++
      if (j(L.getUrutanFloor(d.kode, d.tipe, p, d.progress, relevanSet, hasMappingSet)) !== j(B.getUrutanFloor(d.kode, d.tipe, p, d.progress, relevanSet, hasMappingSet, set0))) beda++
      const rel = d.mapping ? SEMUA.filter(relevan(d)) : undefined
      const m = B.petaStatusDenganTanda(d.progress, d.pid, d.kode, kosong)
      if (m !== d.progress) beda++
      if (L.computeProsesStatus(d.progress, p, rel) !== B.computeProsesStatus(m, p, rel) || L.alasanNotYet(d.progress, p, rel) !== B.alasanNotYet(m, p, rel)) beda++
    }
    cek(n >= 9000 && beda === 0, `(a) tanpa tanda: cap/floor/status/alasan identik lama (${beda} beda dari ${n})`)
  }
  // (b) kesetaraan dgn trigger, keadaan konsisten acak
  {
    let diuji = 0, beda = 0, contoh = ''
    for (let i = 0; i < 4000; i++) {
      const d = data[i % data.length]
      const tanda = new Set(MEK.filter(() => acak() < 0.25))
      const rel = relevan(d)
      // keadaan konsisten: bangun naik sepanjang rantai (dgn aturan tanda yang sama), lalu pastikan trigger menerima dari nol
      const prog = {}; let atas = 100
      for (const p of MEK) { const v = Math.min(atas, Math.floor(acak() * 11) * 10); prog[p] = v; if (!tanda.has(p) && (!d.mapping || rel(p))) atas = v }
      if (!simulasiTrigger(Object.fromEntries(MEK.map((p) => [p, 0])), prog, rel, d.mapping, new Set()) && !simulasiTrigger(Object.fromEntries(MEK.map((p) => [p, 0])), prog, rel, d.mapping, tanda)) continue
      if (!simulasiTrigger({}, prog, rel, d.mapping, tanda)) continue
      for (const x of MEK) for (let v = 0; v <= 100; v += 10) {
        const baru = { ...prog, [x]: v }
        const terima = simulasiTrigger(prog, baru, rel, d.mapping, tanda)
        const cap = B.getUrutanCap(d.kode, d.tipe, x, prog, relevanSet, hasMappingSet, tanda)
        const fl = B.getUrutanFloor(d.kode, d.tipe, x, prog, relevanSet, hasMappingSet, tanda)
        const ramal = (!cap || v <= cap.pctSebelum) && (!fl || v >= fl.pctSesudah)
        diuji++
        if (terima !== ramal) { beda++; if (!contoh) contoh = j({ kode: d.kode, mapping: d.mapping, tanda: [...tanda], prog, x, v, terima, cap, fl }) }
      }
    }
    cek(diuji > 20000, '(b) kasus kesetaraan trigger: ' + diuji)
    cek(beda === 0, `(b) cap/floor = trigger 20261230010000 (${beda} beda) ${contoh}`)
  }
  // (b2) T2b: gerbang status = pendahulu getUrutanCap/trigger. Proses x progres 0: cap ada -> status NOT YET <=> pct pendahulu < 25
  //      (tidak ada TO DO dgn batas qty 0); cap tidak ada (tanpa pendahulu tersisa) -> TO DO. Semua 128 kombinasi tanda.
  {
    let beda = 0, contoh = '', n = 0
    for (let i = 0; i < 1500; i++) {
      const d = data[i % data.length]
      const tanda = new Set(MEK.filter(() => acak() < 0.3))
      const petaT = B.KD.bangunPetaDikecualikan([...tanda].map((p) => ({ panel_id: d.pid, kode_komponen: d.kode, proses: p })))
      const tandaSet = B.prosesMekanikBertanda(d.pid, d.kode, petaT)
      const relList = d.mapping ? SEMUA.filter(relevan(d)) : undefined
      for (const x of MEK) {
        const prog = { ...Object.fromEntries(MEK.map((p) => [p, [0, 0, 10, 24, 25, 60, 100][Math.floor(acak() * 7)]])), [x]: 0 }
        if (d.mapping && !relevanSet.has(`${d.kode}|${d.tipe}|${x}`)) continue
        n++
        const status = B.computeProsesStatus(B.petaStatusDenganTanda(prog, d.pid, d.kode, petaT, x), x, B.relevanStatusDenganTanda(relList, d.pid, d.kode, petaT, x))
        // proses x yang bertanda sendiri: cap null (trigger melewatinya); statusnya tetap dari gerbang asli -> pembanding = cap
        // dgn tanda x sendiri diabaikan
        const tandaBanding = tandaSet.has(x) ? new Set([...tandaSet].filter((p) => p !== x)) : tandaSet
        const cap = B.getUrutanCap(d.kode, d.tipe, x, prog, relevanSet, hasMappingSet, tandaBanding)
        const harap = cap ? (cap.pctSebelum < 25 ? 'NOT YET' : 'TO DO') : (x === 'POTONG' || ![...MEK.slice(0, MEK.indexOf(x))].some((p) => (!d.mapping || relevanSet.has(`${d.kode}|${d.tipe}|${p}`)) && !tandaBanding.has(p)) ? 'TO DO' : '?')
        if (status !== harap || (status === 'TO DO' && cap && cap.pctSebelum === 0)) { beda++; if (!contoh) contoh = j({ kode: d.kode, mapping: d.mapping, tanda: [...tanda], x, prog, status, cap }) }
      }
    }
    cek(n > 3000 && beda === 0, `(b2) gerbang status = pendahulu getUrutanCap (${beda} beda dari ${n}) ${contoh}`)
  }
  // (c) kasus
  {
    const T = (rows) => B.KD.bangunPetaDikecualikan(rows.map(([pid, kode, proses]) => ({ panel_id: pid, kode_komponen: kode, proses })))
    const R = new Set(), H = new Set() // kode X tanpa mapping = semua relevan
    const prog = { POTONG: 100, BENDING: 100, STEL: 0, FINISHING: 0, RENDAM: 0, PAINTING: 0, RAKIT: 0 }
    const cap = (p, t) => B.getUrutanCap('X', 'FS', p, prog, R, H, t)
    const fl = (p, t, pr = prog) => B.getUrutanFloor('X', 'FS', p, pr, R, H, t)
    const tS = B.prosesMekanikBertanda(1, 'X', T([[1, 'X', 'STEL']]))
    cek(j([...tS]) === j(['STEL']), '(c) prosesMekanikBertanda: STEL')
    cek(j(cap('FINISHING')) === j({ prosesSebelum: 'STEL', pctSebelum: 0 }), '(c) tanpa tanda: FINISHING dicap STEL 0')
    cek(j(cap('FINISHING', tS)) === j({ prosesSebelum: 'BENDING', pctSebelum: 100 }), '(c) STEL bertanda: FINISHING dicap BENDING 100')
    const tSF = B.prosesMekanikBertanda(1, 'X', T([[1, 'X', 'STEL'], [1, 'X', 'FINISHING']]))
    cek(j(cap('RENDAM', tSF)) === j({ prosesSebelum: 'BENDING', pctSebelum: 100 }), '(c) STEL+FINISHING bertanda: RENDAM dicap BENDING')
    cek(cap('STEL', tS) === null && fl('STEL', tS, { ...prog, FINISHING: 50 }) === null, '(c) proses sendiri bertanda: tanpa cap & tanpa floor')
    cek(j(fl('BENDING', tS, { ...prog, FINISHING: 50 })) === j({ prosesSesudah: 'FINISHING', pctSesudah: 50 }), '(c) STEL bertanda: floor BENDING dari FINISHING')
    cek(fl('BENDING', undefined, { ...prog, FINISHING: 50 }) === null, '(c) tanpa tanda: floor BENDING hanya dari STEL (0) -> null')
    const tLain = B.prosesMekanikBertanda(1, 'X', T([[1, 'X', 'BUSBAR'], [1, 'X', 'WIRING CONTROL'], [1, '*', 'STEL'], [2, 'X', 'STEL'], [1, 'Y', 'STEL']]))
    cek(tLain.size === 0, "(c) tanda BUSBAR/WIRING, '*' mekanik, panel/kode lain -> himpunan kosong")
    // data lama terbalik (RENDAM 80 > FINISHING 20): cap tetap dari nilai sekarang (sama dgn sebelum T2)
    const terbalik = { ...prog, STEL: 20, FINISHING: 20, RENDAM: 80 }
    cek(j(B.getUrutanCap('X', 'FS', 'RENDAM', terbalik, R, H)) === j({ prosesSebelum: 'FINISHING', pctSebelum: 20 }), '(c) data terbalik tanpa tanda: cap RENDAM = FINISHING 20 (perilaku lama)')
    cek(simulasiTrigger(terbalik, { ...terbalik, RENDAM: 70 }, () => true, false, new Set()) && !simulasiTrigger(terbalik, { ...terbalik, RENDAM: 90 }, () => true, false, new Set()), '(c) trigger: data terbalik boleh dipersempit, tidak boleh diperlebar')
    const tF = B.prosesMekanikBertanda(1, 'X', T([[1, 'X', 'FINISHING']]))
    cek(j(B.getUrutanCap('X', 'FS', 'RENDAM', terbalik, R, H, tF)) === j({ prosesSebelum: 'STEL', pctSebelum: 20 }), '(c) data terbalik + FINISHING bertanda: cap RENDAM = STEL')
    // status
    const st = (p, t, pr = prog) => B.computeProsesStatus(B.petaStatusDenganTanda(pr, 1, 'X', t, p), p, B.relevanStatusDenganTanda(MEK, 1, 'X', t, p))
    cek(st('FINISHING', T([[1, 'X', 'STEL']]), { ...prog, BENDING: 0 }) === 'NOT YET' && j(B.getUrutanCap('X', 'FS', 'FINISHING', { ...prog, BENDING: 0 }, R, H, tS)) === j({ prosesSebelum: 'BENDING', pctSebelum: 0 }), '(c) STEL bertanda + BENDING 0: status NOT YET & cap BENDING 0 (konsisten)')
    cek(st('FINISHING', T([[1, 'X', 'STEL']]), { ...prog, BENDING: 100 }) === 'TO DO', '(c) STEL bertanda + BENDING 100: TO DO')
    const relP = [...MEK, 'PASANG KOMPONEN', 'WIRING CONTROL']
    const stP = (p, t, pr) => B.computeProsesStatus(B.petaStatusDenganTanda(pr, 1, 'X', t, p), p, B.relevanStatusDenganTanda(relP, 1, 'X', t, p))
    cek(stP('PASANG KOMPONEN', T([[1, 'X', 'RAKIT']]), { ...prog, RAKIT: 0 }) === 'TO DO' && stP('PASANG KOMPONEN', T([]), { ...prog, RAKIT: 0 }) === 'NOT YET', '(c) peringatan: RAKIT bertanda dianggap 100 -> PASANG KOMPONEN TO DO')
    cek(stP('WIRING CONTROL', T([[1, 'X', 'RAKIT']]), { ...prog, RAKIT: 0 }) === 'TO DO', '(c) peringatan: pintasan WIRING -> RAKIT bertanda = TO DO')
    cek(B.petaStatusDenganTanda(prog, 1, 'X', T([[1, 'X', 'STEL']]), 'FINISHING') === prog && B.relevanStatusDenganTanda(relP, 1, 'X', T([[1, 'X', 'RAKIT']]), 'PASANG KOMPONEN') === relP, '(c) proses kunci: peta tidak diubah; peringatan: daftar tidak diubah')
    cek(st('FINISHING', B.KD.bangunPetaDikecualikan([])) === 'NOT YET' && st('FINISHING', T([[1, 'X', 'STEL']])) === 'TO DO', '(c) status: STEL bertanda membuka FINISHING')
    cek(st('STEL', T([[1, 'X', 'STEL']]), { ...prog, STEL: 40 }) === 'IN PROGRESS' && st('STEL', T([[1, 'X', 'STEL']])) === 'TO DO', '(c) status proses sendiri bertanda = dari progres asli (bukan DONE)')
  }
  // (d) OperatorView
  if (!diam) {
    const OV = fs.readFileSync(path.join(AKAR, 'src/components/OperatorView.tsx'), 'utf8')
    cek(/const petaStatus=petaStatusDenganTanda\(petaPipeline,panelId,kode,petaDikecualikanGlobal\(\),proses\);\s*\n\s*const relevanStatus=relevanStatusDenganTanda\(relevantProsesKode,panelId,kode,petaDikecualikanGlobal\(\),proses\);[^\n]*\n\s*const pipelineStatus=computeProsesStatus\(petaStatus,proses,relevanStatus\);\s*\n\s*const alasanStatus=isBusbarKomp\?null:alasanNotYet\(petaStatus,proses,relevanStatus\);/.test(OV), '(d) OperatorView: status & alasan lewat peta & daftar status')
    cek((OV.match(/prosesRelevanHasMapping,prosesMekanikBertanda\(panelId,kode,petaDikecualikanGlobal\(\)\)\)/g) || []).length === 2, '(d) OperatorView: cap & floor diberi prosesMekanikBertanda')
    const lain = OV.split('\n').filter((l) => /computeProsesStatus\(|alasanNotYet\(|getUrutanCap\(|getUrutanFloor\(/.test(l) && !/petaStatus|prosesMekanikBertanda|^\s*\/\//.test(l))
    cek(lain.length === 0, '(d) tidak ada pemanggil lain tanpa tanda: ' + j(lain))
  }
  return { gagal, lulus }
}

const B = await muat(AKAR), L = await muat(LAMA)
const h = await jalankan(B, L, false)
console.log(`${h.lulus} lulus, ${h.gagal} gagal`)
let lolos = 0
if (MUTASI) {
  const SUMBER = fs.readFileSync(path.join(AKAR, 'src/lib/panelHelpers.tsx'), 'utf8').replace(/\r\n/g, '\n')
  const MUT = [
    ['pendahulu bertanda tidak dilewati', '&&!bertanda?.has(p))||null;', ')||null;'],
    ['proses sendiri bertanda tetap dicap', '||bertanda?.has(proses)||', '||'],
    ['floor tidak mengoper tanda', 'pendahuluKunci(kode,tipe,r.proses,relevanSet,hasMappingSet,bertanda)!==proses', 'pendahuluKunci(kode,tipe,r.proses,relevanSet,hasMappingSet)!==proses'],
    ['himpunan tanda memuat semua proses', 'return new Set(PROSES_MEKANIK_TANDA.filter(p=>kodeDikecualikan(panelId,p,kode,petaTanda)));', 'return new Set(["BUSBAR",...PROSES_MEKANIK_TANDA].filter(p=>kodeDikecualikan(panelId,p,kode,petaTanda)||kodeDikecualikan(panelId,"BUSBAR",kode,petaTanda)));'],
    ['status: nilai 100 jadi 20', 'salin[p]=100;', 'salin[p]=20;'],
    ['status: pendahulu bertanda tidak dibuang', 'const hasil=dasar.filter(p=>!buang.includes(p));', 'const hasil=dasar;'],
    ['status: proses kunci tetap diisi 100', 'if(prosesDihitung!==undefined&&PROSES_MEKANIK_TANDA.includes(prosesDihitung))return progressMap;\n', ''],
    ['status: proses sendiri ikut dibuang', 'p!==prosesDihitung&&kodeDikecualikan(panelId,p,kode,petaTanda)', 'kodeDikecualikan(panelId,p,kode,petaTanda)'],
  ]
  for (const [nama, a, b] of MUT) {
    if (SUMBER.split(a).length !== 2) { console.log('  MUTASI TIDAK TERPASANG:', nama); lolos++; continue }
    const r = await jalankan(await muat(AKAR, SUMBER.replace(a, b)), L, true)
    console.log(`  mutasi "${nama}": ${r.gagal > 0 ? 'TERTANGKAP' : 'LOLOS (buruk)'} (${r.gagal} gagal)`)
    if (r.gagal === 0) lolos++
  }
  console.log(`mutasi: ${MUT.length - lolos}/${MUT.length} tertangkap`)
}
process.exit(h.gagal || lolos ? 1 : 0)
