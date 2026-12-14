// Einstieg der Verwaltungsoberfläche. Reihenfolge wie bisher: Grundfunktionen, dann die Fachbereiche.
import './dom.js';
import {boot,wireStaticControls} from './main.js';
import './calendar-admin.js';
import '../defect-photo.js';
import './defect-admin.js';
import './workshop-admin.js';
import './operations.js';
import './checklists.js';

wireStaticControls();
boot();
