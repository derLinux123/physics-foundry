import './styles.css';
import { App } from './app/app';
import { registerServiceWorker } from './app/pwa';

const root = document.getElementById('app');
if (!root) throw new Error('#app fehlt');
const app = new App(root);
void app.start();
registerServiceWorker();
