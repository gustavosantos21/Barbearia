import '@fontsource-variable/host-grotesk'
import '@fontsource-variable/bodoni-moda/wght-italic.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { listenInstall } from './lib/device'

listenInstall()

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
)
