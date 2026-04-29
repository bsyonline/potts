import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './components/App'

const root = document.getElementById('root')!
createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
