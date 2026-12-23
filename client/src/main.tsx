import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/jua';
import '@fontsource/gowun-dodum';
import '@fontsource/gamja-flower';
import '@fontsource/do-hyeon';
import './styles.css';

// 참가자 폰이 3D 엔진까지 내려받지 않도록 화면별로 나눈다
const Home = lazy(() => import('./pages/Home'));
const Host = lazy(() => import('./pages/Host'));
const Setting = lazy(() => import('./pages/Setting'));
const Join = lazy(() => import('./pages/Join'));
const Remote = lazy(() => import('./pages/Remote'));
const Admin = lazy(() => import('./pages/Admin'));

function App() {
  const path = location.pathname.replace(/\/+$/, '');
  const join = path.match(/^\/join(?:\/(\d{4}))?$/);
  if (join) return <Join code={join[1] ?? ''} />;
  if (path === '/setting') return <Setting />;
  if (path === '/remote') return <Remote />;
  if (path === '/admin') return <Admin />;
  if (path === '/host') return <Host />;
  return <Home />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<div className="loading">불러오는 중</div>}>
      <App />
    </Suspense>
  </StrictMode>,
);
