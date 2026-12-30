import { scheduleMedia } from './ffmpeg-gate.mjs';

// Start process timeouts only after admission. Preserve explicit codec and filter options.
export function createMediaProcessExecutor(exec) {
  return function execute(file, args = [], options) {
    if (file !== 'ffmpeg' && file !== process.env.DRAMA_FFMPEG) return exec(file, args, options);
    return scheduleMedia(args, () => {
      if (!args.includes('-i')) return exec(file, args, options);
      const bounded = [];
      for (const flag of ['-filter_threads', '-filter_complex_threads']) {
        if (!args.includes(flag)) bounded.push(flag, '1');
      }
      let threads = false;
      for (const arg of args) {
        if (arg === '-threads') threads = true;
        if (arg === '-i') {
          if (!threads) bounded.push('-threads', '1');
          threads = false;
        }
        bounded.push(arg);
      }
      if (!threads) bounded.splice(bounded.length - 1, 0, '-threads', '1');
      return exec(file, bounded, options);
    });
  };
}
