export const EMPTY = '00000000-0000-0000-0000-000000000000';
export const validId = id => typeof id === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(id) && id !== EMPTY;
// Only inspect tokens received directly from the authenticated Marketplace
// exchange. This is not JWT verification and must not accept browser tokens.
export function tenantFromExchangedToken(token) {
  try {
    const part=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const bytes=Uint8Array.from(atob(part.padEnd(Math.ceil(part.length/4)*4,'=')),c=>c.charCodeAt(0));
    const tenant=JSON.parse(new TextDecoder().decode(bytes)).biz_domain_id;
    return validId(tenant)?tenant.toLowerCase():null;
  } catch { return null; }
}
export function fail(message, status = 400, code = 'INVALID_INPUT') { return Object.assign(new Error(message), {status, code}); }
export function validateContext(context) {
  if (context?.target !== 'extension' || context.entityType !== 'deal' || ![1,2].includes(context.location)
    || !Array.isArray(context.entityIds) || !context.entityIds.length || context.entityIds.length > 500 || !context.entityIds.every(validId))
    throw fail('اپ را از منوی معاملات انتخاب‌شده در دیدار باز کنید. حداکثر ۵۰۰ معامله در هر اجرا.', 403, 'INVALID_CONTEXT');
  return {...context, entityIds: [...new Set(context.entityIds.map(id => id.toLowerCase()))]};
}
export function usersList(rows) {
  if (!Array.isArray(rows)) throw fail('فهرست کاربران معتبر نیست.', 502);
  return rows.filter(r => !r.IsDisabled && r.IsActive !== false).map(r => ({id: validId(r.UserId) ? r.UserId : r.Id,
    label: r.DisplayName || [r.FirstName,r.LastName].filter(Boolean).join(' ') || r.UserName})).filter(r => validId(r.id));
}
export function typesList(rows) {
  if (!Array.isArray(rows)) throw fail('فهرست نوع فعالیت معتبر نیست.', 502);
  return rows.filter(r => !r.IsDisabled && r.ShowInAddTask !== false && validId(r.Id)).map(r => ({id:r.Id,label:r.Title || r.Name || r.Id}));
}
export function validateInput(kind, input, catalog) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('فرم معتبر نیست.');
  const allowed = kind === 'edit' ? ['ownerId','includePerson','includeCompany'] : ['title','activityTypeId','ownerId','dueDate','note'];
  if (Object.keys(input).some(k => !allowed.includes(k))) throw fail('فرم شامل فیلد ناشناخته است.');
  const out = {};
  if (input.ownerId) {
    if (!catalog.users.some(r => r.id === input.ownerId)) throw fail('مسئول را از کاربران همین کسب‌وکار انتخاب کنید.');
    out.ownerId = input.ownerId;
  }
  if (kind === 'edit') {
    if (!out.ownerId) throw fail('مسئول جدید را انتخاب کنید.');
    // The deal's own person and company links are never changed; these flags
    // only move the owner of the person/company already linked to each deal.
    for (const k of ['includePerson','includeCompany']) {
      if (input[k] !== undefined && typeof input[k] !== 'boolean') throw fail('فرم معتبر نیست.');
      out[k] = input[k] === true;
    }
  } else {
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 150) throw fail('عنوان فعالیت باید بین ۱ تا ۱۵۰ حرف باشد.');
    if (!catalog.types.some(r => r.id === input.activityTypeId)) throw fail('نوع فعالیت را انتخاب کنید.');
    out.title = input.title.trim(); out.activityTypeId = input.activityTypeId;
    if (input.note) { if (typeof input.note !== 'string' || input.note.length > 4000) throw fail('توضیحات بیش از حد مجاز است.'); out.note=input.note; }
    if (input.dueDate) { if (typeof input.dueDate !== 'string' || !Number.isFinite(Date.parse(input.dueDate))) throw fail('زمان فعالیت معتبر نیست.'); out.dueDate=new Date(input.dueDate).toISOString(); }
  }
  return out;
}
export function dealBody(record, changes, expectedId) {
  if (!record || record.Id?.toLowerCase() !== expectedId.toLowerCase()) throw fail('پاسخ معامله با شناسهٔ انتخاب‌شده هم‌خوانی ندارد.',502);
  if (record.CanEdit === false) throw fail('اجازهٔ ویرایش این معامله را ندارید.',403);
  // Preserve the fresh snapshot and its items, following the supplied reference.
  const {Items, DealItems, Owner, Person, Company, ...deal} = record;
  // Only the owner changes; PersonId and CompanyId stay exactly as they are.
  if (changes.ownerId) deal.OwnerId=changes.ownerId;
  const items=DealItems ?? Items;
  return {Deal:deal,...(Array.isArray(items)?{DealItems:structuredClone(items)}:{})};
}
const segmentId = s => typeof s === 'string' ? s : s?.Id ?? s?.SegmentId;
// Read-modify-write of a person or company linked to a selected deal: the fresh
// snapshot is sent back with only OwnerId changed.
export function contactBody(record, ownerId, expectedId, type) {
  if (!record || record.Id?.toLowerCase() !== expectedId.toLowerCase()) throw fail('پاسخ مخاطب با شناسهٔ معامله هم‌خوانی ندارد.',502);
  if (String(record.Type).toLowerCase() !== type.toLowerCase()) throw fail('نوع مخاطب با معامله هم‌خوانی ندارد.',502);
  if (record.CanEdit === false) throw fail(type === 'Person' ? 'اجازهٔ ویرایش شخص این معامله را ندارید.' : 'اجازهٔ ویرایش شرکت این معامله را ندارید.',403);
  const {Owner, Segments, ...contact} = record;
  contact.OwnerId = ownerId;
  const body = {Contact: contact};
  if (Array.isArray(Segments) && Segments.length) {
    const ids = Segments.map(segmentId);
    // Never risk dropping group memberships we cannot send back unchanged.
    if (!ids.every(validId)) throw fail('گروه‌های این مخاطب قابل حفظ نیستند؛ مسئول آن تغییر نکرد.',422);
    body.SegmentIds = ids;
  }
  return body;
}
export function activityBody(dealId, input, record) {
  const Activity={Title:input.title,ActivityTypeId:input.activityTypeId,DealId:dealId,IsDone:false,RecurrenceType:'OneTime'};
  const owner=input.ownerId || record?.OwnerId;
  if (validId(owner)) Activity.OwnerId=owner;
  if (input.dueDate) Activity.DueDate=input.dueDate;
  if (input.note) Activity.Note=input.note;
  // No contact/case associations outside the trusted deal context.
  return {Activity};
}
// Didar Open API (https://app.didar.me/api/...?apikey=...). Every endpoint is a
// POST; the API key travels only in the query string and is never logged.
export const OPEN_API = {
  users: '/api/User/List',
  activityTypes: '/api/activity/GetActivityType',
  dealDetail: '/api/deal/getdealdetail',
  saveDeal: '/api/deal/save_v2',
  saveActivity: '/api/activity/save',
  contactDetail: '/api/contact/GetContactDetail',
  saveContact: '/api/contact/save',
};
export function openApiUrl(env, path) {
  if (!env.DIDAR_API_KEY || !env.DIDAR_API_BASE_URL) throw fail('کلید API یا آدرس پایهٔ Open API دیدار روی سرور تنظیم نشده است.', 503, 'API_NOT_CONFIGURED');
  let url;
  try { url = new URL(path, env.DIDAR_API_BASE_URL); } catch { throw fail('آدرس پایهٔ Open API دیدار معتبر نیست.', 503, 'API_NOT_CONFIGURED'); }
  if (url.protocol !== 'https:') throw fail('آدرس پایهٔ Open API دیدار باید HTTPS باشد.', 503, 'API_NOT_CONFIGURED');
  url.searchParams.set('apikey', env.DIDAR_API_KEY);
  return url;
}
export async function openApi(env, path, body, {mutation = false, fetcher = fetch} = {}) {
  const url = openApiUrl(env, path);
  const operation = path.replace(/[0-9a-f-]{36}/gi, '[id]');
  let response, data;
  try {
    response = await fetcher(url, {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
      headers: {Accept: 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})});
    data = await response.json();
  } catch (error) {
    const diagnostic = {operation, status: response?.status, contentType: response?.headers.get('content-type'), errorName: error?.name};
    console.error(JSON.stringify({event: 'open_api_unavailable', ...diagnostic}));
    const failure = fail(mutation ? 'نتیجهٔ ثبت مشخص نیست؛ پیش از تکرار، معامله را در دیدار بررسی کنید.' : 'ارتباط با دیدار برقرار نشد.', 502, mutation ? 'WRITE_OUTCOME_UNKNOWN' : 'UPSTREAM_UNAVAILABLE');
    failure.diagnostic = diagnostic;
    throw failure;
  }
  if (!response.ok || data?.Response === undefined || data?.Response === null) {
    const status = response.status >= 400 ? response.status : 422;
    const message = status === 401 || status === 403 ? 'کلید API دیدار معتبر نیست یا دسترسی لازم را ندارد.' : 'دیدار درخواست را نپذیرفت.';
    throw fail(message, status === 401 || status === 403 ? 503 : status, mutation && status >= 500 ? 'WRITE_OUTCOME_UNKNOWN' : status === 401 || status === 403 ? 'API_KEY_REJECTED' : 'UPSTREAM_REJECTED');
  }
  return data.Response;
}
