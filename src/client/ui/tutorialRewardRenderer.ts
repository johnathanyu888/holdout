import { session } from '../core/session';
import { PRACTICE_SCORE_TIME } from '../core/practice';
import { TILE, tileToWorld } from '@shared/grid';
import { worldToScreen } from '../core/viewMath';
import { sfx } from '../core/audio';

type Point = { x: number; y: number };
type Piece = Point & { art: string };

/** Reuses the real build sprites and UI symbols, then delivers the stars to Won's measured positions. */
export function startTutorialReward(canvas: HTMLCanvasElement, symbols: HTMLElement): () => void {
  const score = session.practiceScore.value;
  if (!score) return () => {};
  const initial = score;
  const g = canvas.getContext('2d')!;
  const C = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const E = (x: number) => { x = C(x); return x * x * (3 - 2 * x); };
  const O = (x: number) => 1 - (1 - C(x)) ** 3;
  const L = (a: number, b: number, p: number) => a + (b - a) * p;
  const hash = (i: number) => { const x = Math.sin(i * 97.3 + 87.9) * 43758.5; return x - Math.floor(x); };
  const TAU = Math.PI * 2;
  const tune = { trails: .8, growth: 1.3 };
  const pieces: Piece[] = initial.pieces.map((p, i) => ({ x: p.x, y: p.y, art: String(i) }));
  const order = [0,9,13,5,17,1,21,10,6,25,2,11,18,7,22,3,14,26,4,15,23,8,19,27,12,16,24,20,28,29];
  const pickups = pieces.length === 30 ? order.map(i => pieces[i]!) : pieces;
  const rotations: Record<string, number> = {};
  const scales: Record<string, number> = {};
  const opacity: Record<string, number> = {};
  const flips: Record<string, [number, number]> = {};
  const art: Record<string, string> = {};
  initial.pieces.forEach((p, i) => { art[i] = p.src; rotations[i] = p.rotation; scales[i] = p.scale; opacity[i] = p.alpha; flips[i] = [p.flipX ? -1 : 1, p.flipY ? -1 : 1]; });
  const svg = [...symbols.querySelectorAll('svg')];
  const symbol = (index: number, color: string) => {
    const clone = svg[index]!.cloneNode(true) as SVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (index === 2) { const path = clone.querySelector('path')!; path.setAttribute('stroke', '#0d1116'); path.setAttribute('stroke-width', '1.3'); path.setAttribute('stroke-linejoin', 'round'); }
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(clone.outerHTML.replaceAll('currentColor', color));
  };
  art.star = symbol(0, '#ffd34d'); art.empty = symbol(0, '#344047');
  art.clock = symbol(1, '#fff2d7'); art.flame = symbol(2, '#ff9a2e');
  const images: Record<string, HTMLImageElement> = {};
  let W = 0, H = 0, frame = 0, stopped = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loaded = Promise.all(Object.entries(art).map(([name, src]) => new Promise<void>(resolve => {
    const im = new Image(); images[name] = im;
    im.onload = () => {
      const piece = initial.pieces[Number(name)];
      if (!piece || piece.tint === 0xffffff) return resolve();
      const copy = document.createElement('canvas'); copy.width = im.naturalWidth; copy.height = im.naturalHeight;
      const ctx = copy.getContext('2d')!;
      ctx.drawImage(im, 0, 0); ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = '#' + piece.tint.toString(16).padStart(6, '0'); ctx.fillRect(0, 0, copy.width, copy.height);
      ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(im, 0, 0);
      const tinted = new Image(); images[name] = tinted; tinted.onload = () => resolve(); tinted.onerror = () => resolve(); tinted.src = copy.toDataURL();
    };
    im.onerror = () => resolve(); im.src = src;
  })));

  function image(name: string,x: number,y: number,size: number,alpha=1,rotation=0,sx=1,sy=1) {
    const im=images[name];if(!im?.naturalWidth||size<=0||alpha<=0)return;
    g.save();g.globalAlpha*=C(alpha)*(opacity[name] ?? 1);g.translate(x,y);g.rotate(rotation + (rotations[name] ?? 0));g.scale(sx*(flips[name]?.[0] ?? 1),sy*(flips[name]?.[1] ?? 1));
    const scaled = size * (scales[name] ?? 1); g.drawImage(im,-scaled/2,-scaled/2,scaled,scaled);g.restore();
  }
  function text(value: string,x: number,y: number,size=32,alpha=1,color: string | CanvasGradient='#fff2d7',outline=0) {
    if(alpha<=0)return;g.save();g.globalAlpha*=C(alpha);g.textAlign='center';g.textBaseline='middle';
    g.font=`900 ${size}px ui-rounded,system-ui,sans-serif`;g.lineJoin='round';
    if(outline){g.strokeStyle='#0d1116';g.lineWidth=outline;g.strokeText(value,x,y);}
    g.fillStyle=color;g.fillText(value,x,y);g.restore();
  }
  function light(x: number,y: number,r: number,color: string,alpha=1) {
    if(alpha<=0||r<=0)return;g.save();g.globalAlpha*=C(alpha);
    const q=g.createRadialGradient(x,y,0,x,y,r);q.addColorStop(0,color);q.addColorStop(1,'transparent');
    g.fillStyle=q;g.fillRect(x-r,y-r,r*2,r*2);g.restore();
  }
  function dot(x: number,y: number,r: number,color: string,alpha=1) {if(r<=0||alpha<=0)return;g.save();g.globalAlpha*=C(alpha);g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();g.restore();}
  let handoffTargets: { x: number; y: number; size: number }[] = [];
  function slot(i: number,handoff=0) {
    const size = Math.min(96, W * .2, H * .16);
    const from = {x:W/2+(i-1)*size*1.18,y:H*.24,size};
    if (!handoff) return from;
    if (!handoffTargets.length) {
      const box = canvas.getBoundingClientRect();
      handoffTargets = [...document.querySelectorAll('.tutorial-win .star-row i')].map(target => {
        const rect = target.getBoundingClientRect();
        return { x: rect.left + rect.width / 2 - box.left, y: rect.top + rect.height / 2 - box.top, size: rect.width };
      });
    }
    const target = handoffTargets[i];
    const k = E(handoff);
    return target ? { x: L(from.x, target.x, k), y: L(from.y, target.y, k) - Math.sin(k * Math.PI) * from.size * .35, size: L(from.size, target.size, k) * (1 + Math.sin(k * Math.PI) * .18) } : from;
  }
  function source(p: Point) {
    const view = session.practiceScore.value?.view ?? initial.view;
    const point = tileToWorld(p.x, p.y);
    const at = worldToScreen(view, view, point.x, point.y);
    return { x: at.x * W / view.w, y: at.y * H / view.h, size: TILE * view.zoom * W / view.w };
  }
  function pickup(i: number,t: number) {
    const from=source(pickups[i]!),to=slot(0),p=C((t-.65-i*.11)/.75),e=p**2;
    return {x:L(from.x,to.x,e)+Math.sin(p*Math.PI)*Math.min(27,W*.055),y:L(from.y,to.y,e)-Math.sin(p*Math.PI)*25,p,size:from.size*(1+.14*Math.sin(p*Math.PI))*(1-E((p-.82)/.18)*.72)};
  }
  function awardPose(t: number,phase: number) {
    const to=slot(phase),from={x:W*.5,y:H*.83};
    const at=phase===1?.9:1.75,duration=phase===1?1.45:1.25,p=C((t-at)/duration),e=p**2.8;
    return {x:L(from.x,to.x,e),y:L(from.y,to.y,e),p,scale:1-E((p-.65)/.35)*.85,rotation:-Math.sin(p*Math.PI)*.14};
  }
  function fillAt(t: number,phase: number) {
    if (phase === 0) {
      let collected = 0;
      for (let i = 0; i < pickups.length; i++) collected += E(((t - .65 - i * .11) / .75 - .84) / .16);
      return collected / Math.max(1, pickups.length);
    }
    return E((awardPose(t,phase).p-.75)/.25);
  }
  function star(i: number,t: number,phase: number,handoff: number) {
    const at=slot(i,handoff),fill=i<phase||handoff>0?1:i>phase?0:fillAt(t,i),active=i===phase&&handoff===0;
    const firstPart = .65 + .75;
    const end = phase === 0 ? firstPart + Math.max(0, pickups.length - 1) * .11 : phase === 1 ? 2.35 : 3;
    const age = t - end;
    const settle = E(age / .6);
    const pop = C(age / .62);
    // Every part makes the first star hop. The final pickup gives each star a larger, springy landing.
    const partAge = t - firstPart;
    const hop = active && !reduced && phase === 0 && partAge >= 0 && age < 0
      ? Math.sin((partAge % .11) / .11 * Math.PI) : 0;
    const spring = active && !reduced && age >= 0
      ? Math.sin(age * 24) * Math.exp(-age * 6) * (1 - settle) : 0;
    const grow = active ? 1 + (tune.growth - 1) * fill * (1 - settle) + hop * .065 + spring * .22 : 1;
    const size = at.size * grow;
    const incoming = active && !reduced && phase !== 0 ? E((age + .26) / .16) * (1 - E((age + .1) / .14)) : 0;
    const impact = active && !reduced && age >= 0 ? Math.exp(-age * 9) * Math.sin(age * 30) : 0;
    const y = at.y - at.size * (hop * .15 + Math.max(0, spring) * .24) + incoming * 6;
    const sx = 1 + incoming * .15 - impact * .17;
    const sy = 1 - incoming * .15 + impact * .2;
    light(at.x,y,size*.9,'#ffc442',fill*.18+(grow-1)*.3);
    image('empty',at.x,y,size,1,0,sx,sy);
    if(fill>0){
      const height = size * sy;
      g.save();g.beginPath();g.rect(at.x-size*sx,y+height*.5-height*fill,size*sx*2,height*fill+2);g.clip();
      image('star',at.x,y,size,1,0,sx,sy);g.restore();
    }
    if (hop > .3) {
      dot(at.x - size * .43, y + size * .18, 2.5 * hop, '#ffe398', hop);
      dot(at.x + size * .43, y + size * .18, 2.5 * hop, '#ffe398', hop);
    }
    if(active&&pop>0&&pop<1){
      for(let j=0;j<22;j++){const angle=j*TAU/22,r=(25+hash(j)*40)*O(pop);dot(at.x+Math.cos(angle)*r,y+Math.sin(angle)*r,2.2*(1-pop),'#ffe398',1-pop);}
      g.save();g.globalAlpha=(1-pop)*.3;g.strokeStyle='#ffe7a1';g.lineWidth=2;g.beginPath();g.arc(at.x,y,size*(.5+pop*.65),0,TAU);g.stroke();g.restore();
    }
  }
  function parts(t: number) {
    const label=O(t/.3)*(1-E((t-4.45)/.5));
    let got=0;for(let i=0;i<pickups.length;i++){const q=pickup(i,t).p;if(q>=.84){got++;cue('p'+i,(q-.84)*.75,()=>sfx.play('collect',{pitch:1+i*.025}));}}
    const bump=got&&got<pickups.length?Math.max(0,1-((t-.65-(got-1)*.11-.63)/.12))*.12:0;
    text(Math.max(1,got) + (got===1?' part':' parts'),W/2,H*.91,Math.min(43,W*.112,H*.095)*(1+bump),label,'#fff2d7',3);
    for(let i=0;i<pickups.length;i++) {
      const p=pickup(i,t);if(p.p<=0||p.p>=1)continue;
      const alpha=1-E((p.p-.94)/.06),launch=O(p.p/.1);
      for(let j=3;j>0;j--){const q=pickup(i,t-j*.027);if(q.p>0)image(pickups[i]!.art,q.x,q.y,q.size,tune.trails*.035*(4-j)*launch);}
      light(p.x,p.y,p.size*.8,'#ffd34d',.35*launch*alpha);
      image(pickups[i]!.art,p.x,p.y,p.size,alpha*launch);
    }
  }
  function flame(x: number,y: number,size: number,t: number,alpha=1) {
    image('flame',x,y,size,alpha,Math.sin(t*8)*.035,1+Math.sin(t*11)*.035,1+Math.cos(t*9)*.04);
  }
  let letterSpots: Point[]=[];
  function sampleLetters() {
    const c=document.createElement('canvas');c.width=Math.ceil(W);c.height=100;
    const q=c.getContext('2d',{willReadFrequently:true})!;const px=Math.min(55,W*.14,H*.115);
    q.font=`900 ${px}px ui-rounded,system-ui,sans-serif`;q.textAlign='center';q.textBaseline='middle';q.fillStyle='#fff';q.fillText('BEATEN',W/2,50);
    const d=q.getImageData(0,0,c.width,100).data;letterSpots=[];
    for(let x=0;x<c.width;x+=5)for(let y=0;y<100;y+=5)if((d[(y*c.width+x)*4+3] ?? 0)>180)letterSpots.push({x:x-W/2,y:y-50});
  }
  function burningText(t: number) {
    const size=Math.min(55,W*.14,H*.115),x=W*.5,y=H*.83;
    const rise=O((t-.1)/.65),leave=E((t-1.55)/.38),alpha=rise*(1-leave);
    if(alpha<=0)return;
    const lift=(1-rise)*22-leave*12;
    text('Veteran',x,y-size*.95+lift,Math.min(21,W*.055),alpha,'#ffd793',3);
    light(x,y,Math.min(200,W*.46),'#e87923',alpha*.16);
    for(let i=0;i<24;i++){
      if(!letterSpots.length)break;
      const p=letterSpots[Math.floor(hash(i)*letterSpots.length)]!,age=(t*(1+hash(i+4)) +hash(i+9))%1;
      flame(x+p.x+Math.sin(age*5+i)*4,y+p.y+lift-age*size*.7,size*(.35+hash(i+1)*.2)*(1-age*.6),t+i,alpha*(1-age)*.8);
    }
    g.save();g.globalAlpha*=alpha;g.beginPath();g.rect(0,y+size*.6-size*1.3*rise+lift,W,size*2);g.clip();
    const paint=g.createLinearGradient(0,y-size*.5,0,y+size*.5);paint.addColorStop(0,'#ff9a2e');paint.addColorStop(1,'#fff3b0');
    text('BEATEN',x,y+lift,size,1,'#d8321a',9);text('BEATEN',x,y+lift+size*.012,size*.965,1,paint);
    g.restore();
  }
  function award(t: number,phase: number) {
    const p=awardPose(t,phase),alpha=1-E((p.p-.94)/.06),scale=p.scale;
    if(phase===1) {
      text(initial.seconds.toFixed(1) + 's',W/2,H*.93,Math.min(44,W*.12,H*.09),O(t/.25)*(1-E((t-.85)/.4)),'#fff2d7',3);
      const appear=O((t-.3)/.35),pop=1+Math.sin(C((t-.3)/.55)*Math.PI)*.13;
      if(appear<=0||alpha<=0)return;
      const size = Math.min(98, W * .27, H * .13);
      for(let j=5;j>0 && p.p>0;j--){const q=awardPose(t-j*.05,phase);image('clock',q.x,q.y,size*q.scale,tune.trails*.063*(6-j)*appear,q.rotation);}
      image('clock',p.x,p.y,size*scale*pop,appear*alpha,p.rotation);
    } else {
      burningText(t);
      const appear=O((t-1.2)/.35);if(appear<=0||alpha<=0)return;
      const size = Math.min(108, W * .30, H * .16);
      for(let j=5;j>0 && p.p>0;j--){const q=awardPose(t-j*.05,phase);flame(q.x,q.y,size*q.scale,t-j*.03,tune.trails*.06*(6-j)*appear);}
      flame(p.x,p.y,size*scale,t,appear*alpha);
    }
  }


  const fired = new Set<string>();
  function cue(key: string, late: number, play: () => void) {
    if (fired.has(key) || late < 0) return;
    fired.add(key);
    if (late < .5) play();
  }

  let lastEntrance = -1;
  let lastFrame = -1;
  function render(elapsed: number): void {
    if (!W || !H) return;
    g.clearRect(0, 0, W, H);
    const entrance = E((elapsed - .2) / .75);
    const t = Math.max(0, elapsed - PRACTICE_SCORE_TIME.lead / 1000);
    const phase = t < 5.3 ? 0 : t < 8.6 ? 1 : 2;
    const local = t - [0, 5.3, 8.6][phase]!;
    const handoff = O((elapsed - PRACTICE_SCORE_TIME.handoff / 1000) / 1.35);
    if (entrance !== lastEntrance) {
      canvas.parentElement?.style.setProperty('--reward-shade', String(entrance));
      lastEntrance = entrance;
    }
    g.save(); g.globalAlpha = entrance;
    if (t < 5.3) parts(local);
    else if (t < 12.9) award(local, phase);
    const filled = phase === 0 ? 1.4 + Math.max(0, pickups.length - 1) * .11 : phase === 1 ? 2.35 : 3;
    cue('star'+phase, local - filled, () => sfx.play('starFill', { pitch: 1 + phase * .12 }));
    if (phase === 1) cue('clock', local - .3, () => sfx.play('whoosh'));
    if (phase === 2) { cue('burn', local - .1, () => sfx.play('ignite')); cue('flame', local - 1.2, () => sfx.play('whoosh')); }
    for (let i = 0; i < 3; i++) star(i, local, phase, handoff);
    g.restore();
  }
  function fit(): void {
    const box = canvas.getBoundingClientRect(); W = box.width; H = box.height;
    handoffTargets = [];
    lastFrame = -1;
    if (!W || !H) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1_800_000 / (W * H)));
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); sampleLetters();
    render((session.practiceScore.value?.elapsed ?? 0) / 1000);
  }
  function tick(): void {
    if (stopped) return;
    const score = session.practiceScore.value;
    if (score) {
      const elapsed = reduced && score.elapsed < PRACTICE_SCORE_TIME.handoff ? 13.7 : score.elapsed / 1000;
      if (elapsed !== lastFrame) {
        lastFrame = elapsed;
        render(elapsed);
      }
    }
    frame = requestAnimationFrame(tick);
  }
  const observer = new ResizeObserver(fit); observer.observe(canvas);
  fit(); void loaded.then(() => { if (!stopped) fit(); });
  frame = requestAnimationFrame(tick);
  return () => { stopped = true; cancelAnimationFrame(frame); observer.disconnect(); };
}
