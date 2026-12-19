const logoFiles = import.meta.glob('./media/logos/*.{svg,webp}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** An issuer's logo by file name in src/media/logos (SVG preferred, WebP for the detailed seals). */
export const logo = (name: string): string => {
  const url = logoFiles[`./media/logos/${name}.svg`] ?? logoFiles[`./media/logos/${name}.webp`]
  if (!url) throw new Error(`missing logo: ${name}`)
  return url
}
