// Mission: guess the future. Five real rush-hour commutes; you guess the 2090 time.

import type { App } from '../app';
import { greatCircle } from '../geo';
import { formatDistance, formatDuration } from '../trip/timeModel';
import { esc } from '../ui/ui';
import { COMMUTES, MEDAL_NAMES, guessScore, onGuessFinished, type Award } from './missions';

function exact(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} sec`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) return formatDuration(s);
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** Slider position 0..100 to seconds, 20 s to 40 min on a log scale. */
function sliderSeconds(v: number): number {
  return 20 * 120 ** (v / 100);
}

export function runGuessGame(app: App, done: (awards: Award[]) => void): void {
  const pool = [...COMMUTES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const rounds = pool.slice(0, 5);
  const scores: number[] = [];
  let cancelled = false;
  app.ui.onModalClosed = () => (cancelled = true);

  const play = async (n: number): Promise<void> => {
    if (cancelled) return;
    if (n >= rounds.length) return finish();
    const c = rounds[n];
    const body = app.ui.openModal(
      `<div class="eyebrow">Guess the future · round ${n + 1} of ${rounds.length}</div>
       <h2>${esc(c.city)}</h2><p class="sub">${esc(c.from)} → ${esc(c.to)}</p>
       <div class="loading"><i></i>Asking the 2026 road network…</div>`,
    );
    app.ui.onModalClosed = () => (cancelled = true);
    app.map.flyTo({ center: greatCircle(c.a, c.b, 0.5), zoom: 10.6, pitch: 35, duration: 2400, essential: true });
    const trip = await app.quote(
      { label: c.from, detail: c.city, lngLat: c.a },
      { label: c.to, detail: c.city, lngLat: c.b },
      'rush',
    );
    if (cancelled) return;
    const today = trip.today.estimate;
    const actual = trip.sky.duration;
    body.innerHTML = `
      <div class="eyebrow">Guess the future · round ${n + 1} of ${rounds.length}</div>
      <h2>${esc(c.city)}</h2><p class="sub">${esc(c.from)} → ${esc(c.to)} · ${formatDistance(trip.distM)} in a straight line</p>
      <p>Today, at rush hour, this takes about <b class="today-num">${formatDuration(today.seconds)}</b> by car${today.estimated ? ' (estimated)' : ''}.</p>
      <p>Door to door in 2090?</p>
      <div class="guess"><input id="guess" type="range" min="0" max="100" step="0.5" value="50" aria-label="Your guess" /><b id="guess-val"></b></div>
      <div id="reveal"></div>
      <div class="modal-actions"><button id="lock" class="primary">Lock it in</button></div>`;
    const input = body.querySelector<HTMLInputElement>('#guess')!;
    const val = body.querySelector<HTMLElement>('#guess-val')!;
    const sync = () => (val.textContent = exact(sliderSeconds(Number(input.value))));
    input.addEventListener('input', sync);
    sync();
    const lock = body.querySelector<HTMLButtonElement>('#lock')!;
    lock.addEventListener('click', () => {
      if (lock.dataset.next) return void play(n + 1);
      const guess = sliderSeconds(Number(input.value));
      const score = guessScore(guess, actual);
      scores.push(score);
      input.disabled = true;
      body.querySelector('#reveal')!.innerHTML =
        `<p class="reveal">2090: <b class="sky-num">${exact(actual)}</b> on the ${esc(trip.sky.tier.name.toLowerCase())}. ` +
        `That is ${(today.seconds / actual).toFixed(0)}× faster than today. <span class="score">+${score}</span></p>`;
      lock.dataset.next = '1';
      lock.textContent = n + 1 < rounds.length ? 'Next city' : 'See result';
    });
  };

  const finish = () => {
    const avg = scores.reduce((s, v) => s + v, 0) / scores.length;
    const awards = onGuessFinished(app.save, avg);
    const medal = app.save.medals['guess-the-future'] ?? 0;
    const body = app.ui.openModal(`
      <div class="eyebrow">Guess the future</div>
      <h2>Average score ${Math.round(avg)}</h2>
      <p>${
        avg >= 85
          ? 'You already think like someone who lives here.'
          : avg >= 50
            ? 'Close. Most people guess far too slow: the habit of traffic is hard to shake.'
            : 'The usual mistake is guessing too slow. Nothing queues in 2090, so distance is almost all that matters.'
      }</p>
      <p class="sub">${medal ? `Best medal: ${MEDAL_NAMES[medal]}` : 'No medal yet: an average of 50 earns bronze.'}</p>
      <div class="modal-actions"><button id="again" class="primary">Play again</button><button id="close">Done</button></div>`);
    app.ui.onModalClosed = null;
    body.querySelector('#again')!.addEventListener('click', () => runGuessGame(app, done));
    body.querySelector('#close')!.addEventListener('click', () => app.ui.closeModal());
    done(awards);
  };

  void play(0);
}
