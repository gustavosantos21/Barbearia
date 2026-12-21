const at = (angle: number, radius: number) => `${(24 + Math.sin(angle) * radius).toFixed(2)} ${(24 - Math.cos(angle) * radius).toFixed(2)}`
/** Juba: 18 pontas arredondadas em volta do rosto. */
const mane = Array.from({ length: 18 }, (_, i) => {
  const a = (Math.PI * 2 * i) / 18, h = Math.PI / 18
  return `${i ? '' : `M${at(a - h, 17.5)}`}Q${at(a - h * 0.35, 24.6)} ${at(a + h * 0.15, 23.4)}Q${at(a + h * 0.7, 20)} ${at(a + h, 17.5)}`
}).join('') + 'Z'
const face = 'M24 10.5C30.5 10.5 34.5 14 34.5 20C34.5 25 33 27 32 31C31 35.5 28 38.5 24 38.5C20 38.5 17 35.5 16 31C15 27 13.5 25 13.5 20C13.5 14 17.5 10.5 24 10.5Z'
const features = 'M15.8 19.2L21.6 21.6L21.2 23.2C19 23.3 16.9 22 15.8 19.2ZM32.2 19.2L26.4 21.6L26.8 23.2C29 23.3 31.1 22 32.2 19.2ZM20 27.5H28L24.9 31V33C26.3 34.2 28 34 29.2 32.9C28.6 35.4 26 36 24 34.8C22 36 19.4 35.4 18.8 32.9C20 34 21.7 34.2 23.1 33V31Z'

/** O leão da casa, em uma cor só: assina o topo, o rodapé e separa as palavras da faixa. */
export const Mark = ({ className = 'mark' }: { className?: string }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true" fill="currentColor"><path fillRule="evenodd" d={mane + face} /><path d={features} /></svg>
)
