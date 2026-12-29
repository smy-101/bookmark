import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('新标签页缺少 #root 挂载点');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
