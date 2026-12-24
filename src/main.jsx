import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import {Notifications} from './Notifications'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    <Notifications />
  </StrictMode>,
)
