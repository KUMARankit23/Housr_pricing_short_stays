import '@fontsource-variable/plus-jakarta-sans';
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { applyEmbed } from './lib/embed'

// ?embed=1 (the founder dashboard's frame): mark the page before the first paint, so no sidebar flashes.
applyEmbed()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
