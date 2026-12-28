import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { watchReducedMotion } from './game/settings';
import { watchTeamColors } from './game/palette';
import './style.css';

watchReducedMotion();
watchTeamColors();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root in index.html');

// No <StrictMode>: its dev-only double mount would join, leave and rejoin the room,
// and leaving as the last player deletes the room.
createRoot(root).render(<ErrorBoundary><App /></ErrorBoundary>);
