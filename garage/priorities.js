// The priorities board reads every vehicle's parts and sources as it loads, so every vehicle's
// modules load first (vehicle-loader.js), then the board.
import {loadAllVehicles} from './vehicle-loader.js';

await loadAllVehicles();
await import('./priority-board.js');
