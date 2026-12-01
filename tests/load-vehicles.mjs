// `npm test` loads every vehicle's modules before the tests run (node --import), as the page does
// for the vehicle on show (vehicle-loader.js). Tests can then read any vehicle at once.
import {loadAllVehicles} from '../garage/vehicle-loader.js';

await loadAllVehicles();
