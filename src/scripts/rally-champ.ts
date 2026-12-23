// The championship: every stage in the order it happened, damage carried
// between rounds, and 45 minutes in service to do something about it.
// Progress lives in this browser. No three.js until the service bay opens.
import {
  condition, damageColor, freshDamage, PARTS, repair, repairMinutes, SERVICE_MINUTES, type Damage,
} from './rally-stage/damage';
import { PLAYER, POINTS, RIVALS } from './rally-stage/rivals';
import type { StageResult } from './rally-stage';
import type { ServiceCar } from './rally-car';

export interface Round { index: number; code: string; short: string; snow?: boolean }

interface Finish { code: string; order: string[]; times: Record<string, number> }

interface State {
  season: number;
  results: Finish[];
  damage: Damage;
  dirt: number;
  minutes: number; // left in the current service
  service: boolean; // between a finish and the next start
}

const KEY = 'rally-champ-v1';
const TITLES = 'rally-champ-titles';
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const show = (name: string) => document.dispatchEvent(new CustomEvent('rally:show', { detail: name }));

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: the season lasts as long as the tab */
    }
  },
};

function newSeason(season: number): State {
  return { season, results: [], damage: freshDamage(), dirt: 0, minutes: SERVICE_MINUTES, service: false };
}

export function setupChampionship(rounds: Round[]) {
  let st: State = newSeason(1);
  try {
    const saved = JSON.parse(store.get(KEY) ?? 'null') as State | null;
    if (saved?.damage?.parts && saved.results.every((r, i) => r.code === rounds[i]?.code)) st = saved;
  } catch {
    /* start over */
  }
  const save = () => store.set(KEY, JSON.stringify(st));
  const done = () => st.results.length >= rounds.length;
  let visible: 'champ' | 'repair' | null = null;

  /* ---------- lists of actions, driven by arrows or taps ---------- */
  type Item = { label: string; note?: string; color?: string; go: () => void; pick?: () => void };
  let items: Item[] = [];
  let buttons: HTMLButtonElement[] = [];
  let at = 0;

  function chevron() {
    const c = document.createElement('canvas');
    c.width = c.height = 10;
    c.className = 'chev';
    const g = c.getContext('2d')!;
    g.fillStyle = '#c9cfcf';
    g.fillRect(0, 0, 10, 10);
    g.strokeStyle = '#2a2e2f';
    g.strokeRect(0.5, 0.5, 9, 9);
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(3.5, 2.5);
    g.lineTo(6.5, 5);
    g.lineTo(3.5, 7.5);
    g.stroke();
    return c;
  }

  function row(label: string, note?: string, color?: string) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const s = document.createElement('span');
    s.textContent = label;
    b.append(chevron(), s);
    if (note !== undefined) {
      const n = document.createElement('em');
      n.textContent = note;
      if (color) n.style.color = color;
      b.append(n);
    }
    li.append(b);
    return { li, b };
  }

  function pick(i: number) {
    at = (i + items.length) % items.length;
    buttons.forEach((b, j) => b.classList.toggle('on', j === at));
    items[at].pick?.();
  }

  function fill(list: HTMLElement, next: Item[], start: number) {
    list.innerHTML = '';
    items = next;
    buttons = next.map((it, i) => {
      const { li, b } = row(it.label, it.note, it.color);
      b.addEventListener('click', () => {
        // First tap on a part shows it; the second spends the time
        const again = at === i;
        pick(i);
        if (!it.pick || again) it.go();
      });
      list.append(li);
      return b;
    });
    pick(Math.min(start, next.length - 1));
  }

  /* ---------- standings ---------- */

  function standings() {
    const cars = new Map<string, string>([[PLAYER.name, PLAYER.car], ...RIVALS.map((r) => [r.name, r.car] as [string, string])]);
    const rows = [...cars].map(([name, car]) => {
      let points = 0, time = 0;
      for (const r of st.results) {
        points += POINTS[r.order.indexOf(name)] ?? 0;
        time += r.times[name] ?? 0;
      }
      return { name, car, points, time };
    });
    // Total time settles a tie
    if (st.results.length) rows.sort((a, b) => b.points - a.points || a.time - b.time);
    return rows;
  }

  function verdict(rows: ReturnType<typeof standings>) {
    const n = st.results.length;
    const me = rows.findIndex((r) => r.name === PLAYER.name);
    if (done()) {
      if (me === 0) return 'Champion. It does not go on the CV.';
      return `${ordinal(me + 1)} overall. ${rows[0].name} takes the title and will be insufferable about it.`;
    }
    if (n === 0) return 'Every stage on the CV in the order it happened, then one that isn\'t on it at all. Points go 10, 6, 4, 3, 2, 1. The damage comes with you.';
    const gap = me === 0 ? rows[0].points - rows[1].points : rows[0].points - rows[me].points;
    const lead = me === 0
      ? gap ? `Leading by ${gap}.` : `Level on points with ${rows[1].name}, ahead on time.`
      : gap ? `${gap} behind ${rows[0].name}.` : `Level on points with ${rows[0].name}, behind on time.`;
    const worst = PARTS.map((p) => ({ p, v: st.damage.parts[p.key] })).sort((a, b) => b.v - a.v)[0];
    return `${lead} ${worst.v < 0.02 ? 'The car is in good shape.' : `Worst of the car: ${worst.p.name.toLowerCase()}, ${condition(worst.v).toLowerCase()}.`}`;
  }

  function ordinal(n: number) {
    return `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
  }

  function openStandings() {
    visible = 'champ';
    const rows = standings();
    const last = st.results.at(-1);
    const body = $('#champ-body');
    body.innerHTML = '';
    rows.forEach((r, i) => {
      const tr = document.createElement('tr');
      if (r.name === PLAYER.name) tr.className = 'me';
      const gained = last ? `+${POINTS[last.order.indexOf(r.name)] ?? 0}` : '';
      for (const v of [st.results.length ? String(i + 1) : '–', r.name, r.car, gained, String(r.points)]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.append(td);
      }
      body.append(tr);
    });
    $('#champ-verdict').textContent = verdict(rows);
    $('#champ-round').textContent = done() ? 'Season complete' : `Round ${st.results.length + 1} of ${rounds.length}`;
    const titles = Number(store.get(TITLES) ?? 0);
    $('#champ-season').textContent = `Season ${st.season}${titles ? ` · ${titles} ${titles === 1 ? 'title' : 'titles'}` : ''}`;

    const cal = $('#champ-calendar');
    cal.innerHTML = '';
    rounds.forEach((r, i) => {
      const li = document.createElement('li');
      const res = st.results[i];
      const pos = res ? res.order.indexOf(PLAYER.name) + 1 : 0;
      const name = document.createElement('span');
      name.textContent = `${r.code}  ${r.short}`;
      const p = document.createElement('em');
      p.textContent = pos ? `P${pos}` : i === st.results.length ? 'Next' : '';
      if (pos === 1) p.style.color = '#f3efa0';
      li.classList.toggle('on', i === st.results.length);
      li.classList.toggle('past', !!res);
      li.append(name, p);
      cal.append(li);
    });

    const next = rounds[st.results.length];
    const list: Item[] = [];
    if (done()) list.push({ label: 'New season', go: () => restart(true) });
    else {
      if (st.service) list.push({ label: 'Go to service', go: openService });
      else list.push({ label: `Start ${next.code}`, go: start });
      if (st.results.length) {
        let sure = false;
        list.push({
          label: 'Start season over',
          go: () => {
            if (sure) return restart(false);
            sure = true;
            buttons[1].querySelector('span')!.textContent = 'Sure? Once more';
          },
        });
      }
    }
    list.push({ label: 'Main menu', go: leave });
    fill($('#champ-actions'), list, 0);
    show('champ');
  }

  function restart(next: boolean) {
    st = newSeason(st.season + (next ? 1 : 0));
    save();
    openStandings();
  }

  function leave() {
    visible = null;
    show('menu');
  }

  function start() {
    const r = rounds[st.results.length];
    visible = null;
    st.service = false;
    st.dirt *= 0.4; // somebody hosed it down on the way out
    save();
    document.dispatchEvent(new CustomEvent('rally:race-stage', {
      detail: { index: r.index, champ: { round: st.results.length, rounds: rounds.length, season: st.season, damage: st.damage, dirt: st.dirt } },
    }));
  }

  /* ---------- service ---------- */

  let car: Promise<ServiceCar | null> | null = null;
  const meter = $('#repair-meter');
  for (let i = 0; i < 20; i++) meter.append(document.createElement('div'));

  function openService() {
    visible = 'repair';
    show('repair');
    drawService(0);
    car ??= import('./rally-car').then((m) => m.mountServiceCar($('#repair-car') as HTMLCanvasElement)).catch((err) => {
      console.warn('Service bay has no car in it:', err);
      return null;
    });
    refreshCar();
  }

  function refreshCar() {
    car?.then((c) => c?.set(st.damage.dents, st.dirt));
  }

  function drawService(start: number) {
    const next = rounds[st.results.length];
    $('#repair-time').textContent = `${String(st.minutes).padStart(2, '0')}:00`;
    $('#repair-next').textContent = `Next: ${next.code}  ${next.short}`;
    const list: Item[] = PARTS.map((p, i) => {
      const v = st.damage.parts[p.key], need = repairMinutes(st.damage, p);
      return {
        label: p.name,
        note: need ? `${need} min` : 'OK',
        color: need ? damageColor(v) : undefined,
        pick: () => describe(i),
        go: () => {
          const used = repair(st.damage, p, st.minutes);
          if (!used) return;
          st.minutes -= used;
          save();
          if (p.key === 'body') refreshCar();
          drawService(i);
        },
      };
    });
    list.push({ label: `Leave for ${next.code}`, go: start_, pick: () => describe(-1) });
    fill($('#repair-list'), list, start);
  }
  const start_ = () => start();

  function describe(i: number) {
    const p = PARTS[i];
    const cells = Array.from(meter.children) as HTMLElement[];
    if (!p) {
      const left = PARTS.filter((x) => repairMinutes(st.damage, x) > 0);
      $('#repair-name').textContent = 'Ready to go';
      $('#repair-state').textContent = '';
      $('#repair-effect').textContent = left.length
        ? `Still to fix: ${left.map((x) => x.name.toLowerCase()).join(', ')}. ${st.minutes ? `${st.minutes} minutes left.` : 'No time left.'}`
        : 'Nothing left to fix.';
      cells.forEach((c) => (c.style.background = ''));
      return;
    }
    const v = st.damage.parts[p.key], need = repairMinutes(st.damage, p);
    $('#repair-name').textContent = p.name;
    $('#repair-state').textContent = condition(v);
    const cost = !need ? ''
      : st.minutes === 0 ? ' Out of time.'
      : need > st.minutes ? ` ${need} minutes to fix; you have ${st.minutes}, so it would be a partial job.`
      : ` ${need} ${need === 1 ? 'minute' : 'minutes'} to fix.`;
    $('#repair-effect').textContent = p.effect + cost;
    const lit = Math.ceil(v * cells.length - 0.001);
    cells.forEach((c, j) => (c.style.background = j < lit && v >= 0.02 ? damageColor(v) : ''));
  }

  /* ---------- wiring ---------- */

  document.addEventListener('rally:champ', openStandings);

  document.addEventListener('rally:champ-result', (e) => {
    const d = (e as CustomEvent<StageResult>).detail;
    if (!d.champ || d.champ.round !== st.results.length) return;
    st.results.push({
      code: d.code,
      order: d.rows.map((r) => r.name),
      times: Object.fromEntries(d.rows.map((r) => [r.name, r.time])),
    });
    st.damage = d.damage;
    // Dent times only matter to the replay of the stage they happened on
    st.damage.dents.forEach((x) => (x.t = -1));
    st.dirt = d.dirt;
    st.minutes = SERVICE_MINUTES;
    st.service = !done();
    if (done() && standings()[0].name === PLAYER.name) store.set(TITLES, String(Number(store.get(TITLES) ?? 0) + 1));
    save();
  });

  $('#champ-quit').addEventListener('click', leave);
  $('#repair-back').addEventListener('click', openStandings);

  document.addEventListener('keydown', (e) => {
    // The main menu's own handler may have opened this screen with the same press
    if (!visible || e.defaultPrevented) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      pick(at + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault();
      // Keeps this same press from starting the stage off the loading card
      e.stopImmediatePropagation();
      items[at].go();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (visible === 'repair') openStandings();
      else leave();
      e.stopImmediatePropagation();
    }
  });
}
