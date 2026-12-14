// Einstieg der Verwaltungsoberfläche. Reihenfolge wie bisher: Grundfunktionen, dann die Fachbereiche.
import './dom.js';
import {boot,wireStaticControls} from './main.js';
import './calendar-admin.js';
import '../defect-photo.js';
import './defect-admin.js';
import './workshop-admin.js';
import './operations.js';
import {call,connection,toast,vehicles} from './main.js';
import {configureChecklists} from './checklist-env.js';
import './checklists.js';
import './settings-admin.js';

configureChecklists({call,toast,roles:()=>connection?.me?.roles,vehicles:()=>vehicles,ready:()=>Boolean(connection)});

wireStaticControls();
boot();
