import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Title } from '../components/Stage'
import { Alert, Field, Loading } from '../components/ui'
import { api, ApiError, derivePassword } from '../lib/api'
import { maskCpf, maskPhone } from '../lib/format'
import { useAction, useShop, useUser } from '../lib/state'

const form = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
}
const mask = (fn: (s: string) => string) => (e: FormEvent<HTMLInputElement>) => { e.currentTarget.value = fn(e.currentTarget.value) }

/** O servidor nunca vê a senha, então a regra de tamanho é conferida aqui. */
function checkPassword(password: string, again: string) {
  if (password.length < 8) throw new ApiError(400, 'A senha precisa de pelo menos 8 caracteres.')
  if (password !== again) throw new ApiError(400, 'As duas senhas estão diferentes.')
}
const Passwords = () => (
  <div className="pair">
    <Field label="Senha" name="password" type="password" autoComplete="new-password" minLength={8} required hint="8 caracteres ou mais" />
    <Field label="Repita a senha" name="again" type="password" autoComplete="new-password" required />
  </div>
)

function useEnter() {
  const go = useNavigate()
  const { state } = useLocation()
  const { refresh } = useUser()
  return async () => {
    const user = await refresh()
    go(state?.back ?? (user?.role === 'client' ? '/conta' : '/painel'), { replace: true })
  }
}

export function SignIn() {
  const { busy, error, run } = useAction()
  const enter = useEnter()
  const { state } = useLocation()
  const { data } = useShop()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e)
    void run(async () => {
      await api('/login', { body: { email: f.email, password: await derivePassword(f.email, f.password) } })
      await enter()
    })
  }
  return (
    <section className="page narrow">
      <i className="slot-step" data-flat data-pole="14" />
      <Title lines={['Entre na', 'sua conta.']} />
      {state?.back === '/agendar' && <p>Falta pouco. Seu horário escolhido continua guardado.</p>}
      <form onSubmit={submit}>
        <Field label="E-mail" name="email" type="email" autoComplete="email" required />
        <Field label="Senha" name="password" type="password" autoComplete="current-password" required />
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
        <Link className="btn ghost" to="/criar-conta" state={state}>Criar conta</Link>
      </form>
      <p className="quiet">Esqueceu a senha? {data
        ? <a href={`https://wa.me/${data.shop.phone}?text=${encodeURIComponent('Oi! Esqueci a senha do site de agendamento. Pode me mandar um link novo?')}`} target="_blank" rel="noreferrer">Peça um link novo pelo WhatsApp</a>
        : 'Peça um link novo para a barbearia.'}</p>
    </section>
  )
}

export function SignUp() {
  const { busy, error, run } = useAction()
  const enter = useEnter()
  const { state } = useLocation()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e)
    void run(async () => {
      checkPassword(f.password, f.again)
      await api('/register', { body: {
        name: f.name, email: f.email, phone: f.phone, cpf: f.cpf, birth: f.birth, consent: f.consent === 'on',
        password: await derivePassword(f.email, f.password),
      } })
      await enter()
    })
  }
  return (
    <section className="page narrow">
      <i className="slot-step" data-flat data-pole="-14" />
      <Title lines={['Crie sua', 'conta.']} />
      <form onSubmit={submit}>
        <Field label="Nome completo" name="name" autoComplete="name" minLength={3} required />
        <Field label="E-mail" name="email" type="email" autoComplete="email" required />
        <Field label="Celular" name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="(41) 90000-0000" onInput={mask(maskPhone)} required />
        <div className="pair">
          <Field label="CPF" name="cpf" inputMode="numeric" placeholder="000.000.000-00" onInput={mask(maskCpf)} required />
          <Field label="Data de nascimento" name="birth" type="date" autoComplete="bday" required />
        </div>
        <Passwords />
        <label className="check">
          <input type="checkbox" name="consent" required />
          <span>Li e aceito o <Link to="/privacidade" target="_blank">aviso de privacidade</Link>. CPF, nascimento e contato ficam criptografados.</span>
        </label>
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy}>{busy ? 'Criando…' : 'Criar conta'}</button>
        <Link className="btn ghost" to="/entrar" state={state}>Já tenho conta</Link>
      </form>
    </section>
  )
}

export function NewPassword() {
  const token = useLocation().hash.slice(1)
  const [who, setWho] = useState<{ name: string; email: string }>()
  const { busy, error, run, setError } = useAction()
  const enter = useEnter()
  useEffect(() => {
    api<{ name: string; email: string }>('/password-link', { body: { token } }).then(setWho).catch((e) => setError(e.message))
  }, [token])
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e)
    void run(async () => {
      checkPassword(f.password, f.again)
      await api('/password-link', { body: { token, password: await derivePassword(who!.email, f.password) } })
      await enter()
    })
  }
  return (
    <section className="page narrow">
      <h1>Criar senha</h1>
      {who ? (
        <form onSubmit={submit}>
          <p>{who.name.split(' ')[0]}, você vai entrar com {who.email}.</p>
          <input type="hidden" name="email" autoComplete="username" value={who.email} readOnly />
          <Passwords />
          <Alert>{error}</Alert>
          <button className="btn" disabled={busy}>{busy ? 'Salvando…' : 'Salvar senha'}</button>
        </form>
      ) : error ? <Alert>{error}</Alert> : <Loading />}
    </section>
  )
}

export function Setup() {
  const [recover, setRecover] = useState(false)
  const { busy, error, run } = useAction()
  const enter = useEnter()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e)
    void run(async () => {
      checkPassword(f.password, f.again)
      await api('/setup', { body: { recover, token: f.token, name: f.name, email: f.email, phone: f.phone, password: await derivePassword(f.email, f.password) } })
      await enter()
    })
  }
  return (
    <section className="page narrow">
      <h1>{recover ? 'Recuperar acesso do dono' : 'Primeiro acesso do dono'}</h1>
      <p>{recover ? 'Use o código guardado quando o site foi publicado e o e-mail da conta do dono.' : 'Esta conta altera tudo na barbearia. Só pode ser criada uma vez.'}</p>
      <form onSubmit={submit}>
        <Field label="Código do dono" name="token" autoComplete="off" defaultValue={location.hash.slice(1)} required />
        {!recover && <Field label="Nome completo" name="name" autoComplete="name" required />}
        <Field label="E-mail" name="email" type="email" autoComplete="email" required />
        {!recover && <Field label="Celular" name="phone" type="tel" onInput={mask(maskPhone)} required />}
        <Passwords />
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy}>{recover ? 'Trocar senha e entrar' : 'Criar conta do dono'}</button>
        <button type="button" className="btn ghost" onClick={() => setRecover(!recover)}>{recover ? 'É o primeiro acesso' : 'Já tenho conta e perdi a senha'}</button>
      </form>
    </section>
  )
}

export const Privacy = () => (
  <section className="page narrow prose">
    <h1>Aviso de privacidade</h1>
    <h2>O que guardamos</h2>
    <p>Nome, e-mail, celular, CPF, data de nascimento e o histórico dos seus atendimentos.</p>
    <h2>Para que serve</h2>
    <p>Nome e celular servem para atender você e falar sobre o horário. O CPF evita contas repetidas. A data de nascimento confirma a idade mínima de 16 anos.</p>
    <h2>Como protegemos</h2>
    <p>Esses dados ficam criptografados no banco. A senha é transformada no seu aparelho e nunca chega até nós. Quando alguém da administração abre um CPF completo, isso fica registrado.</p>
    <h2>Quem vê</h2>
    <p>O barbeiro vê seu nome e celular. No Google Agenda dele aparecem só seu primeiro nome, os serviços e o horário. O site fica hospedado na Cloudflare, que pode guardar os dados fora do Brasil.</p>
    <h2>Seus direitos</h2>
    <p>Em Minha conta você corrige seus dados, baixa uma cópia ou exclui a conta. Ao excluir, seus dados pessoais são apagados e o histórico de atendimentos fica sem identificação.</p>
  </section>
)
