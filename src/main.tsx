import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// Debe cargarse cuanto antes: captura el evento de instalación del navegador.
import '@/lib/install';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
