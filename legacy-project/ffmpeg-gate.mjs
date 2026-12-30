// FIFO across services. Never let a stream of short jobs starve a waiting encode.
const queue = [];
let active = 0;
let exclusive = false;
function drain() {
  const limit = Math.max(1, Math.min(2, Math.floor(Number(process.env.FFMPEG_MAX_CONCURRENT) || 2)));
  while (queue.length && !exclusive && active < limit) {
    if (active && !queue[0].light) return;
    const job = queue.shift();
    active++;
    exclusive = !job.light;
    Promise.resolve().then(job.run).then(job.resolve, job.reject).finally(() => {
      active--;
      exclusive = false;
      drain();
    });
  }
}

export function scheduleMedia(args, run) {
  // Only local audio-to-audio work may overlap. Unknown formats remain exclusive.
  const audio = /\.(?:wav|mp3|flac|aac|m4a|ogg|opus)$/i;
  const inputs = args.flatMap((arg, i) => arg === '-i' ? [args[i+1]] : []);
  const light = inputs.length > 0 && inputs.every(file => audio.test(file))
    && (audio.test(args.at(-1)) || (args.includes('-vn') && args.includes('null')));
  return new Promise((resolve, reject) => {
    queue.push({ light, run, resolve, reject });
    drain();
  });
}
