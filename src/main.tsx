import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import '@fortawesome/fontawesome-free/css/all.min.css'
import '@fortawesome/fontawesome-free/css/v4-shims.min.css'
import App from './App.tsx'
import { containsProfanity } from './utils/contentValidation'

document.addEventListener('input', (event) => {
  const field = event.target
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.setCustomValidity('')
  }
}, true)

document.addEventListener('submit', (event) => {
  if (!(event.target instanceof HTMLFormElement)) return

  const fields = event.target.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"], input[type="tel"], textarea'
  )
  for (const field of fields) {
    field.setCustomValidity('')
    const fieldMetadata = `${field.name} ${field.id} ${field.autocomplete}`.toLowerCase()
    if (field.type === 'password' || fieldMetadata.includes('password')) continue
    if (!containsProfanity(field.value)) continue
    field.setCustomValidity('No se permiten palabras ofensivas.')
    event.preventDefault()
    event.stopImmediatePropagation()
    field.reportValidity()
    break
  }
}, true)

function waitForServiceWorkerControl(timeoutMs: number): Promise<void> {
  if (navigator.serviceWorker.controller) return Promise.resolve()

  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timeout)
      navigator.serviceWorker.removeEventListener('controllerchange', finish)
      resolve()
    }
    const timeout = window.setTimeout(finish, timeoutMs)
    navigator.serviceWorker.addEventListener('controllerchange', finish, { once: true })
  })
}

async function startApp() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('/offline-image-cache.js')
      await waitForServiceWorkerControl(1200)
    } catch (error) {
      console.error('No se pudo activar la caché sin conexión de imágenes:', error)
    }
  }

  if ('storage' in navigator && navigator.storage.persist) {
    void navigator.storage.persist().then((persisted) => {
      if (!persisted) {
        console.info('El navegador no concedió almacenamiento persistente para la caché de imágenes.')
      }
    }).catch((error: unknown) => {
      console.warn('No se pudo solicitar almacenamiento persistente para las imágenes:', error)
    })
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void startApp()
