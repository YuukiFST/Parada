import { render } from 'preact';
import { startApp } from './state/app';
import { MARK, markOnce } from './state/marks';
import { App } from './ui/App';
import { startSheetBehavior } from './ui/Panel';
import './ui/styles/tokens.css';
import './ui/styles/app.css';

startApp();
startSheetBehavior();

const root = document.getElementById('app');
if (root) {
  render(<App />, root);
  requestAnimationFrame(() => markOnce(MARK.shell));
}
