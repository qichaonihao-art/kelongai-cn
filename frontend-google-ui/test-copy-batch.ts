import { runCopyBatch, serializeRenderAttempt } from './src/lib/copyBatch.ts';

function check(value: boolean) {
  if (!value) throw new Error('unexpected batch state');
}
const rows = Array.from({ length: 10 }, (_, i) => i);
for (const workers of [1, 2]) {
  let started = 0, completed = 0, finished = false;
  let unblock!: () => void;
  const held = new Promise<void>(resolve => { unblock = resolve; });
  const batch = runCopyBatch(rows, workers, () => false, async (row, park) => {
    started++;
    if (row < 2) {
      park();
      park();
      await held;
    }
    completed++;
  }).then(() => { finished = true; });
  await new Promise(resolve => setTimeout(resolve, 5));
  check(started === 10 && completed === 8 && !finished);
  unblock();
  await batch;
  check(completed === 10 && finished);
}
let count = 0;
await runCopyBatch(rows, 1, () => count >= 2, async () => { count++; });
check(count === 2);
let active = 0, peak = 0;
await runCopyBatch(rows, 2, () => false, async (_, park) => {
  active++;
  peak = Math.max(active, peak);
  park();
  await new Promise(resolve => setTimeout(resolve, 1));
  active--;
});
check(peak === 4 && active === 0);
console.log('copy batch checks passed');

const attempts: string[] = [];
await runCopyBatch(['A','B','A'], 2, () => false, async revision => {
  attempts.push(serializeRenderAttempt({planId:'same-plan', revisions:[revision]}));
});
const submissions = attempts.map(body => JSON.parse(body));
check(submissions.length === 3 && submissions.every(item => item.planId === 'same-plan'));
check(new Set(submissions.map(item => item.operationId)).size === 3);
check(submissions.every(item => /^[a-zA-Z0-9_-]{1,100}$/.test(item.operationId)));
const request = new Request('https://example.invalid/api/copy-transfer/render', {method:'POST',body:attempts[2]});
check((await request.clone().json()).operationId === submissions[2].operationId);
const uuidDescriptor = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
try {
  Object.defineProperty(crypto, 'randomUUID', { configurable:true, value:undefined });
  const fallback = () => JSON.parse(serializeRenderAttempt({planId:'plan', revisions:['A']})).operationId;
  const id = fallback();
  check(/^[a-f0-9]{32}$/.test(id) && id !== fallback());
} finally {
  if (uuidDescriptor) Object.defineProperty(crypto, 'randomUUID', uuidDescriptor);
  else Reflect.deleteProperty(crypto, 'randomUUID');
}
console.log('render attempt checks passed');
