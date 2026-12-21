import { motion } from 'motion/react'
import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react'

export function Field({ label, hint, children, ...props }: { label: string; hint?: string; children?: ReactNode } & ComponentProps<'input'>) {
  const id = useId()
  return (
    <label className="field" htmlFor={children ? undefined : id}>
      <span>{label}</span>
      {children ?? <input id={id} aria-describedby={hint ? `${id}h` : undefined} {...props} />}
      {hint && <small id={`${id}h`}>{hint}</small>}
    </label>
  )
}

export const Alert = ({ children }: { children?: ReactNode }) =>
  children ? <motion.p className="alert" role="alert" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>{children}</motion.p> : null

export const Loading = () => <div className="loading" role="status"><i /><i /><i /><span className="sr">Carregando</span></div>

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <motion.div className="sheet" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}>
        <header><h2>{title}</h2><button type="button" className="close" aria-label="Fechar" onClick={() => ref.current?.close()}>×</button></header>
        {children}
      </motion.div>
    </dialog>
  )
}

export function Toggle<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string
}) {
  const id = useId()
  return (
    <div className="toggle" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.value === value && <motion.i layoutId={id} transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}
