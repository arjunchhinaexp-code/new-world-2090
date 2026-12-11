// Mission: be the brain. Wraps the junction game in a modal with instructions and results.

import type { App } from '../app';
import { BrainGame } from './beTheBrain';
import { MEDAL_NAMES, onBrainFinished, type Award } from './missions';

export function runBrainGame(app: App, done: (awards: Award[]) => void): void {
  const body = app.ui.openModal(`
    <div class="eyebrow">Be the brain</div>
    <h2>One junction. One minute.</h2>
    <p class="sub">Amber pods are already on the lane. Pods waiting on the three slip lanes need a gap. A pod you release reaches the lane a moment later, at the spot marked by its <b>gate</b>: release when an empty slot is under the gate. Click a slip lane, or press <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>.</p>
    <div class="brain-score"><span>Merged <b id="bg-you">0</b></span><span>Time left <b id="bg-left">60</b></span></div>
    <canvas id="bg-canvas" style="width:100%;aspect-ratio:760/400"></canvas>
    <div id="bg-result"></div>
    <div class="modal-actions"><button id="bg-start" class="primary">Start</button><button id="bg-close">Close</button></div>`);
  const canvas = body.querySelector<HTMLCanvasElement>('#bg-canvas')!;
  const you = body.querySelector<HTMLElement>('#bg-you')!;
  const left = body.querySelector<HTMLElement>('#bg-left')!;
  const result = body.querySelector<HTMLElement>('#bg-result')!;
  const start = body.querySelector<HTMLButtonElement>('#bg-start')!;

  let game = make();
  function make(): BrainGame {
    return new BrainGame(
      canvas,
      (r) => {
        const ratio = r.brain > 0 ? r.you / r.brain : 0;
        const awards = onBrainFinished(app.save, ratio);
        const medal = app.save.medals['be-the-brain'] ?? 0;
        result.innerHTML = `<p class="reveal">You merged <b class="sky-num">${r.you}</b> pods. With the same traffic, the brain merged <b class="sky-num">${r.brain}</b>, and it had to step in <b class="today-num">${r.overrides}</b> time${r.overrides === 1 ? '' : 's'} to stop you putting two pods in one slot.</p>
          <p class="sub">That is ${Math.round(ratio * 100)}% of its throughput at one junction. It runs every junction on Earth at once.${medal ? ` Best medal: ${MEDAL_NAMES[medal]}.` : ''}</p>`;
        start.hidden = false;
        start.textContent = 'Play again';
        done(awards);
      },
      (score, remaining) => {
        you.textContent = String(score);
        left.textContent = String(Math.ceil(remaining));
      },
    );
  }
  start.addEventListener('click', () => {
    game.stop();
    game = make();
    result.innerHTML = '';
    start.hidden = true;
    game.start();
  });
  body.querySelector('#bg-close')!.addEventListener('click', () => app.ui.closeModal());
  app.ui.onModalClosed = () => game.stop();
}
