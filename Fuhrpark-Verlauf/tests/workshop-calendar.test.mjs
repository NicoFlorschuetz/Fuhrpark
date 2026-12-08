import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {scriptSource} from './script-source.mjs';

const source=scriptSource('workshop.mjs');
const range=vm.runInNewContext(source+'\nworkshopCalendarRange');

test('An open visit covers at most three Berlin calendar dates across month and time changes',()=>{
  for(const [first,end] of [['2026-03-28','2026-03-31'],['2026-10-24','2026-10-27'],['2026-12-30','2027-01-02']]){
    for(const allDay of [true,false]){
      const date=range({start:first+'T18:30',all_day:allDay,status:'Geplant'});
      assert.equal(date.end,end+(allDay?'':'T00:00'));
      assert.equal(date.openEnd,true);
    }
  }
});

test('Actual drop-off anchors the visible period and a known return keeps its real duration',()=>{
  const visit={start:'2026-12-01T10:00',dropped:'2026-12-02T18:00',all_day:1,status:'In der Werkstatt'};
  assert.equal(range(visit).end,'2026-12-05');
  assert.equal(range({...visit,finish:'2026-12-20T00:00'}).end,'2026-12-20');
  const actual=range({...visit,returned:'2026-12-10T09:00'});
  assert.equal(actual.end,'2026-12-11');
  assert.equal(actual.openEnd,false);
});
