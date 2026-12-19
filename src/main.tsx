import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { lightPlates } from './engine/torch'
import './styles.css'

history.scrollRestoration = 'manual'
lightPlates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
