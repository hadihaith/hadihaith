const certFiles = import.meta.glob('./media/certs/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** A certificate's image by file name in src/media/certs (PDFs are rendered to JPEG). */
export const certImage = (name: string): string => {
  const url = certFiles[`./media/certs/${name}.jpg`]
  if (!url) throw new Error(`missing certificate image: ${name}`)
  return url
}
