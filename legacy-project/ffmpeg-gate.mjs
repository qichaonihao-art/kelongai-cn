// Shared concurrency gate for local FFmpeg processes on 2-vCPU / 2-GiB servers.
// Limits simultaneous FFmpeg workers so bursts under 100 Mbps never exhaust CPU or OOM Node.
const MAX_FFMPEG_CONCURRENT = Math.max(1, Math.min(4, Number(process.env.FFMPEG_MAX_CONCURRENT) || 2));
let activeFfmpeg = 0;
const ffmpegQueue = [];

function runWithFfmpegGate(fn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeFfmpeg += 1;
      Promise.resolve().then(fn).then(resolve, reject).finally(() => {
        activeFfmpeg -= 1;
        const next = ffmpegQueue.shift();
        if (next) next();
      });
    };
    if (activeFfmpeg < MAX_FFMPEG_CONCURRENT) start();
    else ffmpegQueue.push(start);
  });
}

export function wrapFfmpegExec(execImpl) {
  if (typeof execImpl !== 'function') return execImpl;
  return function gatedExec(cmd, args, options) {
    if (cmd !== 'ffmpeg' || !Array.isArray(args)) {
      return execImpl(cmd, args, options);
    }
    const hasThreads = args.includes('-threads');
    const safeArgs = hasThreads ? args : ['-threads', '1', ...args];
    return runWithFfmpegGate(() => execImpl(cmd, safeArgs, options));
  };
}
