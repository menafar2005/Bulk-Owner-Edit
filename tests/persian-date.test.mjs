import {test} from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ='Asia/Tehran';
const {persianDay,persianParts,persianMonth,activitySchedule}=await import('../public/persian-date.js');
const day=(year,month,date)=>Date.UTC(year,month-1,date)/86_400_000;

test('Persian calendar crosses Nowruz and only includes Esfand 30 in a leap year',()=>{
  assert.deepEqual(persianParts(day(2025,3,20)),{year:1403,month:12,day:30});
  assert.equal(persianDay(1404,1,1),day(2025,3,21));
  assert.equal(persianDay(1404,12,30),null);
  assert.equal(persianMonth(1403,12).length,30);
  assert.equal(persianMonth(1404,12).length,29);
  assert.equal(persianMonth(1404,1).offset,6); // The first of Farvardin was Friday.
});

test('the selected Persian date keeps the local hour when sent to Didar as UTC',()=>{
  const date=persianDay(1404,1,1);
  const schedule=activitySchedule(date,'09:10');
  assert.equal(schedule.iso,'2025-03-21T05:40:00.000Z');
  assert.match(schedule.label,/۱ فروردین ۱۴۰۴.*۰۹:۱۰/);
  assert.equal(activitySchedule(date,'00:15').iso,'2025-03-20T20:45:00.000Z');
  assert.equal(activitySchedule(null,''),null);
  assert.throws(()=>activitySchedule(date,''),/تاریخ شمسی و ساعت/);
  assert.throws(()=>activitySchedule(null,'09:10'),/تاریخ شمسی و ساعت/);
});
