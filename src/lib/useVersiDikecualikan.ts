// Versi data tanda "tidak diperlukan" (lib/kodeDikecualikan) - SALINAN dari vista-teknik src/hooks/useVersiDikecualikan.ts;
// JAGA SAMA. Naik hanya bila ISI peta berubah (muat ulang dgn hasil sama tidak memicu render). Rilis B1, 30 Des 2026.
import { useSyncExternalStore } from 'react'
import { dengarDikecualikan, versiDikecualikanGlobal } from './kodeDikecualikan'

export const useVersiDikecualikan = (): number => useSyncExternalStore(dengarDikecualikan, versiDikecualikanGlobal, versiDikecualikanGlobal)
