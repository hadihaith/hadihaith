/** 1 → 'I', 9 → 'IX'. Builds and certificates are numbered the way a reign is. */
export const roman = (n: number) => {
  let out = ''
  for (const [value, sign] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) {
    while (n >= value) {
      out += sign
      n -= value
    }
  }
  return out
}
