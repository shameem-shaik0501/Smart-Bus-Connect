import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { TrackingPage } from './pages/TrackingPage';

const DEFAULT_ORIGIN = '4851';
const DEFAULT_DEST = '14701';
const ID_REGEX = /^[A-Za-z0-9_-]{1,24}$/;
const BUS_REGEX = /^[A-Za-z0-9-]{1,20}$/;

function LegacyTrackingRedirect() {
  const [searchParams] = useSearchParams();
  const fromParam = searchParams.get('from')?.trim() ?? '';
  const toParam = searchParams.get('to')?.trim() ?? '';
  const busParam = searchParams.get('bus')?.trim().toUpperCase() ?? '';

  const originId = ID_REGEX.test(fromParam) ? fromParam : DEFAULT_ORIGIN;
  const destId = ID_REGEX.test(toParam) ? toParam : DEFAULT_DEST;
  const query = BUS_REGEX.test(busParam) ? `?bus=${encodeURIComponent(busParam)}` : '';

  return (
    <Navigate
      to={`/tracking/${encodeURIComponent(originId)}/${encodeURIComponent(destId)}${query}`}
      replace
    />
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LegacyTrackingRedirect />} />
        <Route path="/track" element={<LegacyTrackingRedirect />} />
        <Route path="/tracking" element={<LegacyTrackingRedirect />} />
        <Route path="/tracking/:originId/:destId" element={<TrackingPage />} />
        <Route
          path="*"
          element={<Navigate to={`/tracking/${DEFAULT_ORIGIN}/${DEFAULT_DEST}`} replace />}
        />
      </Routes>
    </BrowserRouter>
  );
}
