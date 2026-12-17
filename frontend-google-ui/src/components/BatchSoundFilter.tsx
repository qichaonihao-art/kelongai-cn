import { useRef, useEffect } from 'react';
export default function BatchSoundFilter() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const {
        sin,
        cos,
        PI
      } = Math,
      pi2 = PI * 2;
    let seed = 4941,
      rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const dust = Array.from({
      length: 750
    }, () => [rand(), rand() * pi2, rand() ** .55, .65 + rand() * .65, .34 + rand() ** 3 * 1.61, rand()]);
    function glow(x: number, y: number, a: number, b: number, col: string) {
      g.save();
      g.translate(x, y);
      g.scale(a, b);
      let grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      grad.addColorStop(0, col);
      grad.addColorStop(1, col.slice(0, 7) + '00');
      g.fillStyle = grad;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false,
      raf = 0,
      prev = -Infinity;
    function frame(ms: number) {
      if (!reduced.matches) raf = requestAnimationFrame(frame);
      if (ms - prev < 32) return;
      prev = ms;
      const t = ms * .001;
      g.setTransform(2, 0, 0, 2, 0, 190);
      g.clearRect(0, -95, 900, 190);
      glow(404, 0, 310, 95, '#838bff35');
      glow(618, 0, 253, 90, '#25cfff22');
      glow(413, 81, 94, 8, '#4355de33');
      // Tilted glass filter and rim highlights.
      g.save();
      g.translate(408, 0);
      g.rotate(.16);
      const lens = g.createLinearGradient(-40, -60, 38, 72);
      ['#87ebff', '#4056e6', '#a090ff', '#edefff', '#438dfa', '#39ddff'].forEach((c, i) => lens.addColorStop(i / 5, c));
      for (let j = 0; j < 14; j++) {
        g.beginPath();
        g.ellipse(j - 7, 0, 37, 77, 0, 0, pi2);
        g.lineWidth = j === 0 || j === 13 ? 2 : 1.2;
        g.strokeStyle = j === 11 ? 'white' : lens;
        g.globalAlpha = j === 0 || j > 10 ? .93 : .32;
        g.stroke();
        if (j === 13) {
          g.globalAlpha = .26;
          g.fillStyle = lens;
          g.fill();
        }
      }
      g.restore();
      // Incoming particles converge at the filter center.
      for (let j = 0; j < 32; j++) {
        g.beginPath();
        for (let i = 0; i <= 100; i++) {
          const u = i / 100;
          g.lineTo(8 + u * 400, (1 - u ** 2) * (38 * sin(u * 8 - t * 1.32 + j * .09) + 16 * cos(u * 5 + t + j * .23)));
        }
        g.strokeStyle = '#677afa16';
        g.lineWidth = .7;
        g.stroke();
      }
      for (const [p, a, r, s, z, f] of dust) {
        let u = (p + t * .155 * s) % 1,
          x = 8 + u * 400,
          y = (1 - u ** 2) * (37 * sin(u * 8 - t * 1.32 + a * .45) + 16 * cos(u * 5 + t + a) + r * 36 * sin(a * 10 + t));
        g.globalAlpha = Math.min(1, u * 3) * (.24 + .65 * f);
        g.fillStyle = f < .29 ? '#00addf' : f < .74 ? '#5054eb' : '#9946ed';
        g.beginPath();
        g.ellipse(x, y, z * (.65 + 1.5 * u ** 4), z * .67, 0, 0, pi2);
        g.fill();
      }
      g.globalAlpha = 1;
      for (let j = 0; j < 3; j++) {
        let a = t * 1.45 + j * pi2 / 3,
          x = 414 + 37 * cos(a) - 12 * sin(a),
          y = 76 * sin(a) + 6 * cos(a);
        glow(x, y, 12, 12, '#fffffffa');
        glow(x, y, 3, 3, '#ffffffff');
      }
      // Two phase-shifted ribbons form the outgoing wave.
      for (let layer = 0; layer < 2; layer++) {
        const ink = g.createLinearGradient(408, 0, 898, 0);
        (layer ? ['#4747ff', '#9c58fc', '#4652fa', '#008deb', '#06cfff', '#30abff00'] : ['#17e0ff', '#2698ff', '#36d5ec', '#5b8afe', '#9c75ff', '#9140ef00']).forEach((c, i) => ink.addColorStop(i / 5, c));
        for (let j = 0; j <= 44; j++) {
          const v = j / 44 - .5;
          g.beginPath();
          for (let i = 0; i <= 240; i++) {
            let u = i / 240,
              b = sin(PI * u) ** .81,
              ph = 10 * u - t * 1.86 + v * .99 + layer * 1.46;
            g.lineTo(408 + u * 490, b * ((layer ? 56 : 43) * sin(ph) + v * 20 * cos(6 * u + t) + 7 * sin(16 * u - t * 2.2)));
          }
          g.strokeStyle = j === 39 ? 'white' : ink;
          g.lineWidth = j === 39 ? 1.25 : .87;
          g.globalAlpha = j === 39 ? .85 : j % 11 === 0 ? .8 : layer ? .24 : .14;
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      glow(408, 0, 62, 32, '#3756ffae');
      glow(408, 0, 71, 3, '#fffffffa');
      glow(408, 0, 15, 15, '#ffffffff');
      glow(408, 0, 4, 25, '#ffffffcc');
    }
    function sync() {
      cancelAnimationFrame(raf);
      prev = -Infinity;
      if (visible && !document.hidden) raf = requestAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, []);
  return <canvas width={1800} height={380} ref={ref} aria-hidden style={{
    width: '100%',
    height: 'auto',
    display: 'block'
  }} />;
}
