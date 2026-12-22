import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Title } from '../components/Stage'
import { Alert, Field, Loading } from '../components/ui'
import { api, ApiError, derivePassword } from '../lib/api'
import { browserOf } from '../lib/device'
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

/** Volta do Google: o que falta fazer, e se a pessoa estava no meio de um agendamento. */
function useGoogle() {
  const q = new URLSearchParams(useLocation().search)
  return { step: q.get('google'), back: q.get('volta') === 'agendar' ? '/agendar' : undefined }
}

function GoogleButton({ back }: { back?: string }) {
  const { data } = useShop()
  // O Google recusa login dentro do navegador do Instagram.
  if (!data?.google || browserOf(navigator.userAgent)?.startsWith('inapp')) return null
  return (
    <>
      <a className="btn google" href={`/api/google/start${back === '/agendar' ? '?back=/agendar' : ''}`}>
        <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>
        Continuar com o Google
      </a>
      <p className="or"><span>ou</span></p>
    </>
  )
}

function useEnter() {
  const go = useNavigate()
  const { state } = useLocation()
  const { refresh } = useUser()
  const google = useGoogle()
  return async () => {
    const user = await refresh()
    go(state?.back ?? google.back ?? (user?.role === 'client' ? '/conta' : '/painel'), { replace: true })
  }
}

export function SignIn() {
  const { busy, error, run } = useAction()
  const enter = useEnter()
  const { state } = useLocation()
  const { data } = useShop()
  const google = useGoogle()
  const linking = google.step === 'ligar'
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e)
    void run(async () => {
      await api('/login', { body: { google: linking, email: f.email, password: await derivePassword(f.email, f.password) } })
      await enter()
    })
  }
  return (
    <section className="page narrow">
      <i className="slot-step" data-flat data-pole="14" />
      <Title lines={['Entre na', 'sua conta.']} />
      {state?.back === '/agendar' && <p>Falta pouco. Seu horário escolhido continua guardado.</p>}
      {linking ? <p className="verdict">Já existe uma conta com o e-mail do seu Google. Entre com a senha dela uma vez, e nas próximas é só tocar no botão do Google.</p>
        : <GoogleButton back={state?.back} />}
      <form onSubmit={submit}>
        <Field label="E-mail" name="email" type="email" autoComplete="email" required />
        <Field label="Senha" name="password" type="password" autoComplete="current-password" required />
        <Alert>{error || (google.step === 'erro' && 'O login com o Google não foi concluído. Tente de novo ou use e-mail e senha.')}</Alert>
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
  const { busy, error, run, setError } = useAction()
  const google = useGoogle().step === 'novo'
  const [who, setWho] = useState<{ name: string; email: string }>()
  useEffect(() => {
    if (google) api<{ name: string; email: string }>('/google/pending').then(setWho).catch((e) => setError(e.message))
  }, [google])
  const enter = useEnter()
  const { state } = useLocation()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const f = form(e)
    void run(async () => {
      if (!google) checkPassword(f.password, f.again)
      await api('/register', { body: {
        google, name: f.name, email: f.email, phone: f.phone, cpf: f.cpf, birth: f.birth, consent: f.consent === 'on',
        password: google ? undefined : await derivePassword(f.email, f.password),
      } })
      await enter()
    })
  }
  return (
    <section className="page narrow">
      <i className="slot-step" data-flat data-pole="-14" />
      <Title lines={google ? ['Falta', 'só mais', 'um pouco.'] : ['Crie sua', 'conta.']} />
      {google ? <>
        <p>O Google nos informou seu nome e e-mail. Para marcar horário, a barbearia também precisa destes dados:</p>
        <dl className="summary">
          <div><dt>Celular</dt><dd>Falar com você sobre o horário</dd></div>
          <div><dt>CPF</dt><dd>Evitar contas repetidas</dd></div>
          <div><dt>Nascimento</dt><dd>Confirmar a idade mínima</dd></div>
        </dl>
      </> : <GoogleButton back={state?.back} />}
      <form key={who?.email} onSubmit={submit}>
        <Field label="Nome completo" name="name" autoComplete="name" defaultValue={who?.name} minLength={3} required />
        {google ? <Field label="E-mail" name="email" type="email" value={who?.email ?? ''} readOnly hint="Vem da sua conta Google" />
          : <Field label="E-mail" name="email" type="email" autoComplete="email" required />}
        <Field label="Celular" name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="(41) 90000-0000" onInput={mask(maskPhone)} required />
        <div className="pair">
          <Field label="CPF" name="cpf" inputMode="numeric" placeholder="000.000.000-00" onInput={mask(maskCpf)} required />
          <Field label="Data de nascimento" name="birth" type="date" autoComplete="bday" required />
        </div>
        {!google && <Passwords />}
        <label className="check">
          <input type="checkbox" name="consent" required />
          <span>{google ? 'Autorizo o uso desses dados e aceito o' : 'Li e aceito o'} <Link to="/privacidade" target="_blank">aviso de privacidade</Link>. CPF, nascimento e contato ficam criptografados.</span>
        </label>
        <Alert>{error}</Alert>
        <button className="btn" disabled={busy || (google && !who)}>{busy ? 'Criando…' : 'Criar conta'}</button>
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
    <p>Nome, e-mail, celular, CPF, data de nascimento, o histórico dos seus atendimentos e os pagamentos da assinatura, se você tiver uma. Não guardamos dados de cartão.</p>
    <h2>Se você entrar com o Google</h2>
    <p>O Google nos informa só seu nome, seu e-mail e um código da sua conta. Não vemos sua senha, seus e-mails nem sua agenda, e nada é guardado antes de você aceitar este aviso.</p>
    <h2>Para que serve</h2>
    <p>Nome e celular servem para atender você e falar sobre o horário, inclusive nos lembretes que você autorizar. O CPF evita contas repetidas. A data de nascimento confirma a idade mínima de 16 anos.</p>
    <h2>Como protegemos</h2>
    <p>Esses dados ficam criptografados no banco. A senha é transformada no seu aparelho e nunca chega até nós. Quando alguém da administração abre um CPF completo, isso fica registrado.</p>
    <h2>Quem vê</h2>
    <p>O barbeiro vê seu nome e celular. No Google Agenda dele aparecem só seu primeiro nome, os serviços e o horário. O site fica hospedado na Cloudflare, que pode guardar os dados fora do Brasil.</p>
    <h2>Lembrete no WhatsApp</h2>
    <p>Só se você autorizar, mandamos um lembrete um dia antes do horário. Para isso, seu celular, seu primeiro nome, o dia, a hora e o nome do barbeiro passam pela Meta, dona do WhatsApp, que pode guardar os dados fora do Brasil. Para parar, use o botão da mensagem ou Minha conta.</p>
    <h2>Seus direitos</h2>
    <p>Em Minha conta você corrige seus dados, baixa uma cópia ou exclui a conta. Ao excluir, seus dados pessoais são apagados e o histórico de atendimentos fica sem identificação.</p>
  </section>
)
