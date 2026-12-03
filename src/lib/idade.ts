import { differenceInYears, isValid, parseISO } from 'date-fns'

/**
 * Her age, derived from her date of birth whenever we have it.
 *
 * A typed-in age is a fact with an expiry date: it is right for at most a year
 * and then quietly wrong, which matters here because the clinical reading of a
 * cycle changes with age (FIGO widens the normal variation again from 42, and
 * the menopause-transition note only makes sense from 40). A stored birth date
 * stays true. The old numeric 'idade' setting is still honoured so nobody who
 * already filled it in loses anything.
 */
export function idadeAtual(settings: Record<string, string>, hoje = new Date()): number | null {
  const nascimento = settings['dataNascimento']
  if (nascimento) {
    const d = parseISO(nascimento)
    if (isValid(d)) {
      const anos = differenceInYears(hoje, d)
      if (anos >= 8 && anos <= 70) return anos
    }
  }
  const legado = settings['idade'] ? parseInt(settings['idade'], 10) : NaN
  return Number.isFinite(legado) ? legado : null
}

/** Age from a date string being typed into the form, for live feedback. */
export function idadeDeDataISO(iso: string, hoje = new Date()): number | null {
  if (!iso) return null
  const d = parseISO(iso)
  if (!isValid(d)) return null
  const anos = differenceInYears(hoje, d)
  return anos >= 8 && anos <= 70 ? anos : null
}
