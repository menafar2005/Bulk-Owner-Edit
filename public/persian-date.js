// Represent calendar days independently of time zones. Apply the user's local
// time only when a day and hour have both been selected for the activity.
const DAY = 86_400_000;
const MAX_YEAR = 9377; // Keep the Gregorian dates within the API's four-digit years.
const persian = (options, locale = 'fa-IR') => new Intl.DateTimeFormat(locale, {calendar:'persian',timeZone:'UTC',...options});
const parts = persian({year:'numeric',month:'numeric',day:'numeric',numberingSystem:'latn'});
const fullDate = persian({year:'numeric',month:'long',day:'numeric'});
const shortDate = persian({year:'numeric',month:'2-digit',day:'2-digit'});
const monthName = persian({year:'numeric',month:'long'});
const clock = new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const digits = new Intl.NumberFormat('fa-IR');
const weekdays = ['ش','ی','د','س','چ','پ','ج'];

const utcDay = (year, month, day) => Date.UTC(year, month-1, day)/DAY;

export function persianParts(day) {
  const result = {};
  for (const part of parts.formatToParts(day*DAY)) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day') result[part.type]=Number(part.value);
  }
  return result;
}

export function persianDay(year, month, day) {
  if (![year,month,day].every(Number.isInteger) || year<1 || year>MAX_YEAR || month<1 || month>12 || day<1 || day>31) return null;
  // Intl supplies the forward conversion. Search civil days in the two
  // Gregorian years that contain this Persian year for an exact reverse match.
  let low=utcDay(year+621,1,1), high=utcDay(year+622,4,1);
  const key = year*10000+month*100+day;
  while(low<=high){
    const mid=Math.floor((low+high)/2);
    const date=persianParts(mid);
    const value=date.year*10000+date.month*100+date.day;
    if(value===key)return mid;
    if(value<key)low=mid+1;else high=mid-1;
  }
  return null;
}

export function persianMonth(year, month) {
  const first=persianDay(year,month,1);
  if(first===null)throw new RangeError('Invalid Persian month');
  const length=month<=6?31:month<12?30:persianDay(year,12,30)===null?29:30;
  return {first,length,offset:(new Date(first*DAY).getUTCDay()+1)%7};
}

export function activitySchedule(day, time) {
  if (day===null && !time) return null;
  if (day===null || !time) throw new Error('برای تعیین زمان فعالیت، تاریخ شمسی و ساعت را وارد کنید.');
  if (!Number.isInteger(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('زمان انجام فعالیت معتبر نیست.');
  const civil=new Date(day*DAY);
  const [hour,minute]=time.split(':').map(Number);
  const y=civil.getUTCFullYear(),m=civil.getUTCMonth(),d=civil.getUTCDate();
  const local=new Date(y,m,d,hour,minute);
  if (!Number.isFinite(+local) || local.getFullYear()!==y || local.getMonth()!==m || local.getDate()!==d || local.getHours()!==hour || local.getMinutes()!==minute) {
    throw new Error('این ساعت در تاریخ انتخابی معتبر نیست. ساعت دیگری انتخاب کنید.');
  }
  return {iso:local.toISOString(), label:`${fullDate.format(day*DAY)}، ساعت ${clock.format(local)}`};
}

export function mountActivitySchedule(form) {
  const input = form.querySelector('#due-time');
  const trigger = form.querySelector('#due-date');
  const calendar = form.querySelector('#due-calendar');
  const days = form.querySelector('#due-days');
  const heading = form.querySelector('#due-month');
  const prev = form.querySelector('#due-prev');
  const next = form.querySelector('#due-next');
  const earliest = persianDay(1,1,1);
  const latest = persianDay(MAX_YEAR,12,29)+(persianDay(MAX_YEAR,12,30)===null?0:1);
  let selected=null, today, focused;

  function render(day, focus=false) {
    focused=Math.min(latest,Math.max(earliest,day));
    const {year,month}=persianParts(focused);
    const {first,length,offset}=persianMonth(year,month);
    heading.textContent=monthName.format(first*DAY);
    prev.disabled=first===earliest;
    next.disabled=first+length>latest;
    days.innerHTML=weekdays.map(name=>`<span class="calendar-weekday" aria-hidden="true">${name}</span>`).join('')
      +'<span aria-hidden="true"></span>'.repeat(offset)
      +Array.from({length},(_,i)=>{
        const value=first+i;
        return `<button type="button" data-day="${value}" aria-label="${fullDate.format(value*DAY)}" aria-pressed="${value===selected}"${value===today?' aria-current="date"':''} tabindex="${value===focused?0:-1}">${digits.format(i+1)}</button>`;
      }).join('');
    if (focus) days.querySelector('button[tabindex="0"]').focus();
  }

  function moveMonth(delta, focus=false) {
    const {year,month,day}=persianParts(focused);
    const index=(year-1)*12+month-1+delta;
    const y=Math.floor(index/12)+1,m=index%12+1;
    if (y<1 || y>MAX_YEAR) return;
    const {first,length}=persianMonth(y,m);
    render(first+Math.min(day,length)-1,focus);
  }

  function choose(day) {
    selected=day;
    trigger.textContent=shortDate.format(day*DAY);
    trigger.setAttribute('aria-label',`تاریخ شمسی: ${fullDate.format(day*DAY)}`);
    calendar.close();
  }

  trigger.addEventListener('click',()=>{
    const now=new Date();
    today=utcDay(now.getFullYear(),now.getMonth()+1,now.getDate());
    render(selected??today);
    calendar.showModal();
    days.querySelector('button[tabindex="0"]').focus();
  });
  calendar.addEventListener('close',()=>trigger.focus());
  prev.addEventListener('click',()=>moveMonth(-1));
  next.addEventListener('click',()=>moveMonth(1));
  form.querySelector('#due-today').addEventListener('click',()=>choose(today));
  form.querySelector('#due-cancel').addEventListener('click',()=>calendar.close());
  form.querySelector('#due-clear').addEventListener('click',()=>{
    selected=null;input.value='';trigger.textContent='انتخاب تاریخ';trigger.setAttribute('aria-label','انتخاب تاریخ شمسی');calendar.close();
  });
  days.addEventListener('click',event=>{
    const button=event.target.closest('button[data-day]');
    if (button) choose(Number(button.dataset.day));
  });
  days.addEventListener('keydown',event=>{
    const button=event.target.closest('button[data-day]');
    if (!button) return;
    const day=Number(button.dataset.day);
    const offsets={ArrowLeft:1,ArrowRight:-1,ArrowDown:7,ArrowUp:-7};
    if (Object.hasOwn(offsets,event.key)) {event.preventDefault();render(day+offsets[event.key],true);}
    else if (event.key==='PageUp'||event.key==='PageDown') {event.preventDefault();moveMonth((event.key==='PageUp'?-1:1)*(event.shiftKey?12:1),true);}
  });

  return () => {
    if (selected===null && input.value) trigger.focus();
    if (selected!==null && !input.value) input.focus();
    return activitySchedule(selected,input.value);
  };
}
