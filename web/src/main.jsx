import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { importFromOldSite } from './lib/migrate.js'

// Data carried over from the old address goes in first, so the app starts with it.
importFromOldSite().finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
