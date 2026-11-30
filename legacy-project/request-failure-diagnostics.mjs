import { readFileSync } from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';

// A high load is an observation, not proof that it caused an upstream timeout.
export function sampleHostPressure() {
  const load = loadavg()[0];
  const cores = availableParallelism();
  let availableBytes = null;
  let totalBytes = null;
  try {
    const meminfo = readFileSync('/proc/meminfo', 'utf8');
    availableBytes = Number(meminfo.match(/^MemAvailable:\s*(\d+) kB/m)?.[1]) * 1024;
    totalBytes = Number(meminfo.match(/^MemTotal:\s*(\d+) kB/m)?.[1]) * 1024;
  } catch { /* Other hosts may not provide Linux memory metrics. */ }
  const highLoad = Number.isFinite(load) && Number.isFinite(cores) && cores > 0 && load > cores * 1.5;
  const lowMemory = Number.isFinite(availableBytes) && Number.isFinite(totalBytes)
    && totalBytes > 0 && availableBytes < totalBytes * 0.08 && availableBytes < 256 * 1024 * 1024;
  return { highLoad, lowMemory, load: Number.isFinite(load) ? Number(load.toFixed(2)) : null, cores, availableBytes };
}

export function diagnoseCreativeFailure({ source, stage, upstreamStatus, timeout = false, networkError = false, pressure, requestId } = {}) {
  const status = Number(upstreamStatus) || null;
  const provider = source === 'video' ? '视频模型' : '豆包';
  const pendingNotice = source === 'video' && (status === 504 || ((timeout || networkError) && ['request_upstream', 'read_upstream_response'].includes(stage)))
    ? '提交结果未确认，模型可能已受理；请先核对任务记录，避免重复提交。'
    : '';
  let summary;
  let origin;
  if (status) {
    origin = 'upstream';
    summary = `${provider}接口返回 HTTP ${status}。`;
  } else if (timeout) {
    origin = 'connection';
    summary = stage === 'read_body' ? '上传请求在服务端读取阶段超时。'
      : stage === 'prepare_media' ? '服务器准备参考素材时超时，具体原因尚未确认。'
        : `服务器连接${provider}或等待响应时超时，具体是网络还是模型响应缓慢尚未确认。`;
  } else if (networkError) {
    origin = 'connection';
    summary = stage === 'prepare_media' ? '服务器准备参考素材时连接中断，原因尚未确认。'
      : `服务器与${provider}的连接中断，原因尚未确认。`;
  } else {
    origin = 'unknown';
    summary = `请求在${stage === 'read_body' ? '上传读取' : '服务器处理'}阶段失败，具体原因尚未确认。`;
  }
  const pressureNote = pressure?.highLoad || pressure?.lowMemory
    ? `同时监测到服务器${[pressure.highLoad ? '系统负载偏高' : '', pressure.lowMemory ? '可用内存偏低' : ''].filter(Boolean).join('、')}，尚不能确定它是否导致本次错误。`
    : '';
  return {
    origin,
    stage: String(stage || 'unknown'),
    requestId: String(requestId || ''),
    upstreamStatus: status,
    message: [summary, pressureNote, pendingNotice].filter(Boolean).join(' '),
    pressureObserved: Boolean(pressureNote),
    hostSnapshot: pressure ? {
      systemLoad1m: pressure.load ?? null,
      logicalCores: pressure.cores ?? null,
      availableMemoryMb: Number.isFinite(pressure.availableBytes) ? Math.round(pressure.availableBytes / 1024 / 1024) : null,
    } : null,
  };
}
