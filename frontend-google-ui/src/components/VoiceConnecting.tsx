import { useRef, useEffect } from 'react';
export default function VoiceConnecting() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const {
        sin,
        cos,
        PI,
        abs,
        pow
      } = Math,
      turn = 2 * PI;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false,
      raf = 0,
      prev = -Infinity;
    function glow(x: number, y: number, a: number, b: number, col: string) {
      g.save();
      g.translate(x, y);
      g.scale(a, b);
      const f = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      f.addColorStop(0, col);
      f.addColorStop(1, col.slice(0, 7) + '00');
      g.fillStyle = f;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    const grad = g.createLinearGradient(-245, 0, 245, 0);
    ['#f54284', '#fe4d9d', '#bf39cf', '#8544eb', '#5d47f1', '#8334e9'].forEach((c, i) => grad.addColorStop(i / 5, c));
    function render(ms: number) {
      if (!reduced.matches) raf = requestAnimationFrame(render);
      if (ms - prev < 32) return;
      prev = ms;
      const t = ms * .001;
      g.setTransform(2, 0, 0, 2, 660, 190);
      g.clearRect(-330, -95, 660, 190);
      glow(-149, 0, 248, 94, '#ff76bc29');
      glow(148, 0, 244, 94, '#9655ff30');
      for (let side of [-1, 1]) {
        glow(145 * side, 83, 114, 9, side < 0 ? '#df289721' : '#5d34e525');
        g.save();
        g.scale(side, 1);
        const edge = g.createLinearGradient(165, 0, 330, 0);
        edge.addColorStop(0, '#ffffff00');
        edge.addColorStop(.34, side > 0 ? '#8056fb28' : '#e7429228');
        edge.addColorStop(1, '#ffffff00');
        g.strokeStyle = edge;
        g.lineWidth = .85;
        for (let j = 0; j < 9; j++) {
          g.beginPath();
          for (let i = 0; i < 260; i += 2) {
            let u = i / 260;
            g.lineTo(165 + i, ((j - 4) * 9 + 15 * sin(6 * u - t + j * .43)) * (1 - u));
          }
          g.stroke();
        }
        for (let j = 0; j < 39; j++) {
          let u = (j * .618 + t * .06) % 1,
            x = 230 + u * 92,
            y = sin(j * 78 + .47 * t) * 48 * (1 - u * .74);
          g.fillStyle = side === 1 ? '#8a61ee' : '#fa5eaa';
          g.globalAlpha = .54 * sin(PI * u) ** 2;
          g.beginPath();
          g.arc(x, y, .5 + j % 5 * .23, 0, turn);
          g.fill();
        }
        g.restore();
      }
      const spin = t * 1.55,
        amp = 61 + 3 * sin(.95 * t);
      function pt(a: number, v = 0): [number, number] {
        const s = sin(a),
          c = cos(a),
          r = sin(2 * a),
          z = cos(2 * a);
        const twist = 2 * a - .86 * t;
        return [(211 + v * (21 + 13 * cos(twist))) * s + v * 6 * c, amp * r + v * (16 * r + 9 * cos(twist) * z + 4 * c) + 2 * sin(.89 * t) * s];
      }
      // Layer the two passes separately at the crossing.
      for (let pass = 0; pass < 2; pass++) {
        const start = pass ? -.5 * PI : .5 * PI;
        // Each cross-section is linear in v. Sample the two edges once per frame.
        const edges = Array.from({
          length: 231
        }, (_, k) => {
          const a = start + PI * k / 230;
          const [x, y] = pt(a, -1),
            [endX, endY] = pt(a, 1);
          return {
            x,
            y,
            dx: endX - x,
            dy: endY - y
          };
        });
        function trace(v: number) {
          g.beginPath();
          const f = (v + 1) * .5;
          for (const {
            x,
            y,
            dx,
            dy
          } of edges) g.lineTo(x + f * dx, y + f * dy);
        }
        for (let j = 0; j <= 66; j++) {
          const v = j / 33 - 1;
          trace(v);
          g.strokeStyle = grad;
          g.globalAlpha = j === 0 || j === 66 ? .84 : .105 + .25 * pow(abs(v), 4) + .16 * pow((1 + cos(v * 8 + 1.4 * t)) * .5, 4);
          g.lineWidth = j === 0 || j === 66 ? 1.8 : 1.12;
          g.stroke();
        }
        g.globalAlpha = 1;
        for (const v of [-.95, -.81, .55, .9]) {
          trace(v);
          g.lineWidth = v === .9 ? 1.55 : .72;
          g.strokeStyle = '#ffffffb5';
          g.stroke();
        }
      }
      glow(0, 0, 41, 19, '#ffeaffab');
      for (let j = 0; j < 2; j++) {
        let a = spin + PI * j,
          v = .78 * cos(t * 1.2 + j * PI);
        const [x, y] = pt(a, v),
          col = x < 0 ? '#ff1480' : '#7724ff';
        g.lineCap = 'round';
        for (let i = 0; i < 72; i++) {
          let u = i / 72;
          g.beginPath();
          g.moveTo(...pt(a - i * .009, v));
          g.lineTo(...pt(a - (i + 1) * .009, v));
          g.strokeStyle = '#fff';
          g.globalAlpha = (1 - u) ** 2;
          g.lineWidth = 4 * (1 - u) + .8;
          g.stroke();
        }
        g.globalAlpha = 1;
        glow(x, y, 41, 32, col + 'b8');
        glow(x, y, 23, 19, '#fffffffa');
        glow(x, y, 34, 2, '#fffffffa');
        glow(x, y, 2, 16, '#ffffffee');
        g.beginPath();
        g.arc(x, y, 4.3, 0, turn);
        g.fillStyle = 'white';
        g.fill();
      }
    }
    function sync() {
      cancelAnimationFrame(raf);
      prev = -Infinity;
      if (visible && !document.hidden) raf = requestAnimationFrame(render);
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
  return <canvas width={1320} height={380} ref={ref} aria-hidden className="voice-connecting" />;
}
