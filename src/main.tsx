import { render } from 'preact';
import { startApp } from './state/app';
import { MARK, markOnce } from './state/marks';
import { startSwUpdate } from './state/swUpdate';
import { App } from './ui/App';
import { startSheetBehavior } from './ui/Panel';
import { startShortcuts } from './ui/shortcuts';
import './ui/styles/tokens.css';
import './ui/styles/app.css';
import './ui/styles/glass.css';

startSwUpdate();
startApp();
startSheetBehavior();
startShortcuts();

const root = document.getElementById('app');
if (root) {
  render(<App />, root);
  requestAnimationFrame(() => markOnce(MARK.shell));
}
