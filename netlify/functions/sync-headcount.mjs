import { getStore } from '@netlify/blobs';

// Only this scheduled function may replace the approved public snapshot.
export default async () => {
  try {
    const url = process.env.SHEET_API_URL;
    const token = process.env.SHEET_API_TOKEN;
    if (!url || !token) throw Error('configuration');
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(22000),
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, action: 'catalogV1' })
    });
    if (!res.ok) throw Error('upstream');
    const { version, sourceAt, lessons } = await res.json();
    if (version !== 1 || !Array.isArray(lessons) || lessons.length > 200 ||
        !Number.isSafeInteger(sourceAt) || sourceAt > Date.now() + 300000 || sourceAt < 1e12) throw Error('format');
    const ids = new Set();
    const safe = lessons.map(({id,category,day,startTime,endTime,place,name,grade,capacity,currentStudents,intake}) => {
      if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id) || ids.has(id) ||
          !['basketball','soccer','kids'].includes(category) || !/^[월화수목금토일]$/.test(day) ||
          ![startTime,endTime].every(t => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) || startTime >= endTime ||
          !['농구교실','실내풋살장','키즈짐'].includes(place) || !['auto','consult','closed','wait'].includes(intake) ||
          ![name,grade].every(t => typeof t === 'string' && t.trim() && t.length <= 80 && !/[<>@\r\n]/.test(t)) ||
          !Number.isInteger(capacity) || capacity < 1 || !Number.isInteger(currentStudents) || currentStudents < 0) {
        throw Error('invalid lesson');
      }
      ids.add(id);
      return {id,category,day,startTime,endTime,place,name,grade,capacity,currentStudents,intake};
    });
    const store = getStore('academy-schedule');
    const old = await store.get('published-v1', {type:'json'});
    if (old?.sourceAt > sourceAt) throw Error('out-of-order');
    await store.setJSON('published-v1', { lessons: safe, sourceAt, checkedAt: Date.now() });
    return new Response('published ' + safe.length);
  } catch {
    console.error('Catalog unavailable. Keeping previous approved schedule.');
    return new Response('schedule refresh failed', { status: 503 });
  }
};

export const config = { schedule: '*/1 * * * *' };
