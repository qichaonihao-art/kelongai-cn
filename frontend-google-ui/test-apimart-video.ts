import assert from 'node:assert/strict';
import { getSeedanceRatePerSecond, getVideoGenerationDurationLimits, getPaintingBatchDefaultResolution, SEEDANCE_BATCH_MODEL_OPTIONS, getCreativeConfigStatus } from './src/lib/creative';

const model = 'apimart-wan3.0-video';
assert.ok(SEEDANCE_BATCH_MODEL_OPTIONS.some(option => option.value === model));
assert.equal(getPaintingBatchDefaultResolution(model), '480p');
assert.deepEqual(getVideoGenerationDurationLimits(model), { min: 2, max: 30 });
const fetchBefore = globalThis.fetch;
try {
  globalThis.fetch = async () => Response.json({serverManaged:{gptImageApiKey:true,dashscopeApiKey:false}});
  const status = await getCreativeConfigStatus();
  assert.equal(status.gptImageApiKey,true);
  assert.equal(status.dashscopeApiKey,false,'official key absence must not disable the relay');
} finally { globalThis.fetch = fetchBefore; }
assert.equal(Number((getSeedanceRatePerSecond(model, '480p')! * 8).toFixed(2)), 1.68);
assert.equal(getSeedanceRatePerSecond('wan3.0-video', '480p'), .3);
console.log('PASS: frontend relay model availability, default 480P, duration range and 480P cost and independent credential gating');
